import type { AgentEventEmitter } from '../runtime'
import db from '../../db'
import { conversationService, type ConversationRow } from '../../services/conversation-service'
import { modelService } from '../../services/model-service'
import { OUTPUT_TOKEN_RESERVE, tokenManager } from '../../services/token-manager'
import {
  buildCompactSummaryContent,
  extractProjectRootFromSystemPrompt
} from '../../../../packages/shared/src/compact-summary'
import type { Message } from '../../providers/types'
import { trimMessagesToBudget, pruneOlderToolResults } from '../budget'
import { summarizeRows } from './summarizer'
import { selectAutoCompactCandidates } from './compaction-selection'
import * as fs from 'fs'
import { join } from 'path'
import * as os from 'os'

/**
 * Safely parses tool arguments from various types (JSON string or object).
 */
export function parseToolArgs(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return value as Record<string, unknown>
}

/**
 * Safely parses tool results from various types (JSON string or object).
 */
export function parseToolResult(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return { result: value }
    }
  }
  return value as Record<string, unknown>
}

/**
 * Loads all active/completed tool calls associated with a conversation.
 */
export function loadToolCallsForConversation(conversationId: string): any[] {
  return db
    .prepare(
      `SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, created_at
       FROM tool_calls WHERE conversation_id = ? AND status != ? ORDER BY step ASC, created_at ASC`
    )
    .all(conversationId, 'archived') as any[]
}

/**
 * Rehydrates raw database conversation history into provider-ready structured message list.
 */
export function rehydrateHistory(history: ConversationRow[]): Message[] {
  const messages: Message[] = []

  for (const row of history) {
    if (row.role === 'assistant') {
      const toolCalls = loadToolCallsForConversation(row.id)
      const steps = new Map<number, any[]>()
      for (const toolCall of toolCalls) {
        const step = Number(toolCall.step || 0)
        steps.set(step, [...(steps.get(step) || []), toolCall])
      }

      for (const groupedCalls of steps.values()) {
        messages.push({
          role: 'assistant',
          content: '',
          toolCalls: groupedCalls.map((tc) => ({
            id: String(tc.id),
            name: String(tc.tool_name),
            args: parseToolArgs(tc.tool_args)
          }))
        })
        const toolResults = groupedCalls.map((tc) => ({
          callId: String(tc.id),
          name: String(tc.tool_name),
          result: parseToolResult(tc.tool_result)
        }))
        messages.push({
          role: 'tool',
          content: JSON.stringify(toolResults),
          toolResults
        })
      }
    }

    if (row.role === 'user' || row.role === 'assistant') {
      const msgObj: Message = {
        role: row.role as 'user' | 'assistant',
        content: row.content || ''
      }
      if (row.role === 'user' && row.attachments) {
        try {
          const parsed =
            typeof row.attachments === 'string' ? JSON.parse(row.attachments) : row.attachments
          if (Array.isArray(parsed) && parsed.length > 0) {
            msgObj.contentParts = [
              { type: 'text', text: row.content || '' },
              ...parsed.map((att: any) => {
                let rawBase64 = ''
                if (att.dataUrl && att.dataUrl.startsWith('myagent-attachment://')) {
                  try {
                    const hash = att.dataUrl.replace('myagent-attachment://', '')
                    const filePath = join(os.homedir(), '.myagent', 'attachments', `${hash}.webp`)
                    if (fs.existsSync(filePath)) {
                      const buffer = fs.readFileSync(filePath)
                      rawBase64 = buffer.toString('base64')
                    } else {
                      console.warn(`Attachment file not found during rehydrateHistory: ${filePath}`)
                    }
                  } catch (err) {
                    console.error('Error rehydrating attachment from disk:', err)
                  }
                } else {
                  rawBase64 = att.dataUrl?.split(',')[1] || att.dataUrl || ''
                }
                return {
                  type: 'image' as const,
                  mimeType: att.mimeType || 'image/png',
                  data: rawBase64
                }
              })
            ]
          }
        } catch (e) {
          console.error('Failed to parse attachments during rehydrateHistory:', e)
        }
      }
      messages.push(msgObj)
    }
  }

  return messages
}

/**
 * Loads the list of available models for sizing/token allocations.
 */
export function loadAvailableModels(): Promise<any[]> {
  return modelService
    .listModels()
    .then((result) => {
      return result.success && Array.isArray(result.models) ? result.models : []
    })
    .catch((error) => {
      console.warn('Failed to load models for token sizing:', error)
      return []
    })
}

interface PrepareMessagesWithinBudgetOptions {
  event: AgentEventEmitter
  messageId: string
  projectId?: string
  agentId: string
  sessionId?: string
  selectedModel: string
  systemPrompt: string
  history: ConversationRow[]
  prompt: string
  tools: any[]
  availableModels: any[]
  images?: Array<{ mimeType: string; data: string; fileName?: string }>
  providerId?: string
}

/**
 * Prepares and trims message history to fit within context/token budgets.
 */
export async function prepareMessagesWithinBudget({
  event,
  messageId,
  projectId,
  agentId,
  sessionId,
  selectedModel,
  systemPrompt,
  history,
  prompt,
  tools,
  availableModels,
  images,
  providerId
}: PrepareMessagesWithinBudgetOptions): Promise<Message[]> {
  const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
  const budget = tokenManager.getTokenBudget(contextLimit)
  const autoCompactTriggerBudget = tokenManager.getAutoCompactTriggerBudget(contextLimit)
  const autoCompactTargetBudget = tokenManager.getAutoCompactTargetBudget(contextLimit)

  const userMessage: Message = {
    role: 'user' as const,
    content: prompt
  }

  if (images && images.length > 0) {
    userMessage.contentParts = [
      { type: 'text', text: prompt },
      ...images.map((img) => ({
        type: 'image' as const,
        mimeType: img.mimeType,
        data: img.data
      }))
    ]
  }

  let messages = [...rehydrateHistory(history), userMessage]
  messages = pruneOlderToolResults(messages)

  if (
    tokenManager.estimateRequestTokens({ system: systemPrompt, messages, tools }) <=
    autoCompactTriggerBudget
  ) {
    return messages
  }

  event.emit('agent:compressing', {
    messageId,
    status: 'started',
    contextLimit,
    reserve: OUTPUT_TOKEN_RESERVE,
    targetBudget: autoCompactTargetBudget,
    sessionId
  })

  if (projectId && sessionId) {
    const compressible = history.filter((row) => row.is_summary !== 1 && row.role !== 'tool')
    const selection = selectAutoCompactCandidates({
      history,
      compressible,
      targetBudget: autoCompactTargetBudget,
      estimateAfterCompaction: (remainingHistory) =>
        tokenManager.estimateRequestTokens({
          system: systemPrompt,
          messages: [...rehydrateHistory(remainingHistory), userMessage],
          tools
        })
    })
    const candidates = selection?.candidates ?? []

    if (candidates.length > 0) {
      const { summary } = await summarizeRows({
        rows: candidates,
        selectedModel,
        projectRoot: extractProjectRootFromSystemPrompt(systemPrompt),
        providerId
      })
      if (summary) {
        const newestCreatedAt = candidates[candidates.length - 1].created_at
        const allCompactedRows = selection?.allCompactedRows ?? candidates

        const summaryId = conversationService.saveMessage({
          sessionId,
          projectId,
          agentId,
          role: 'assistant',
          content: buildCompactSummaryContent(summary, allCompactedRows.length),
          isSummary: true
        })
        db.prepare('UPDATE conversations SET created_at = ? WHERE id = ?').run(
          newestCreatedAt,
          summaryId
        )
        conversationService.compactMessages(allCompactedRows.map((row) => row.id))

        const refreshedHistory = conversationService.loadHistory(sessionId, 100)
        messages = [
          ...rehydrateHistory(refreshedHistory),
          { role: 'user' as const, content: prompt }
        ]
      }
    }
  }

  const finalMessages = trimMessagesToBudget(messages, systemPrompt, tools, budget)
  event.emit('agent:compressed', {
    messageId,
    status: 'completed',
    estimatedTokens: tokenManager.estimateRequestTokens({
      system: systemPrompt,
      messages: finalMessages,
      tools
    }),
    contextLimit,
    targetBudget: autoCompactTargetBudget,
    sessionId
  })

  return finalMessages
}
