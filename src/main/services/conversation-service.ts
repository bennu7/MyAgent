import db from '../db'
import { randomUUID } from 'crypto'
import { logConversationSave, logConversationHistory } from '../logger'
import { chatSessionService } from './chat-session-service'
import type { ReasoningDisplayPart } from '../providers/reasoning-utils'
import { serializeReasoningParts } from '../providers/reasoning-utils'

export interface ConversationRow {
  id: string
  session_id: string | null
  project_id: string
  agent_id: string
  role: string
  content: string
  tool_calls?: string | null
  created_at: string
  input_tokens?: number | null
  output_tokens?: number | null
  is_summary?: number | null
  is_archived?: number | null
  is_compacted?: number | null
  duration_ms?: number | null
  reasoning?: string | null
  reasoning_parts?: string | null
  attachments?: string | null
}

export interface SaveMessageInput {
  sessionId: string
  projectId: string
  agentId: string
  role: string
  content: string
  inputTokens?: number
  outputTokens?: number
  isSummary?: boolean
  isArchived?: boolean
  durationMs?: number
  messageId?: string
  reasoning?: string
  reasoningParts?: ReasoningDisplayPart[]
  attachments?: any[]
}

export interface SaveToolCallInput {
  id: string
  projectId: string
  agentId: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: string
  durationMs?: number
  resultSizeBytes?: number
  agentTier?: string
  parentRunId?: string
}

export interface SaveAssistantRunInput extends Omit<SaveMessageInput, 'role' | 'messageId'> {
  toolCalls: SaveToolCallInput[]
}

export class ConversationService {
  /**
   * Persists one conversation row and returns its stable ID.
   */
  saveMessage({
    sessionId,
    projectId,
    agentId,
    role,
    content,
    inputTokens,
    outputTokens,
    isSummary = false,
    isArchived = false,
    durationMs,
    messageId,
    reasoning,
    reasoningParts,
    attachments
  }: SaveMessageInput): string {
    const id = messageId ?? randomUUID()
    db.prepare(
      'INSERT INTO conversations (id, session_id, project_id, agent_id, role, content, input_tokens, output_tokens, is_summary, is_archived, duration_ms, reasoning, reasoning_parts, attachments, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
    ).run(
      id,
      sessionId,
      projectId,
      agentId,
      role,
      content,
      inputTokens ?? null,
      outputTokens ?? null,
      isSummary ? 1 : 0,
      isArchived ? 1 : 0,
      durationMs ?? null,
      reasoning ?? null,
      serializeReasoningParts(reasoningParts ?? []) ?? null,
      attachments ? JSON.stringify(attachments) : null
    )
    logConversationSave(projectId, agentId, id, role, content.length)
    chatSessionService.touchSession(sessionId)
    return id
  }

  /**
   * Atomically persists the final assistant message and all tool calls from its run.
   *
   * A failed tool-call insert rolls back the assistant row so reload never exposes
   * a partially persisted agent execution.
   */
  saveAssistantRun({
    sessionId,
    projectId,
    agentId,
    content,
    inputTokens,
    outputTokens,
    durationMs,
    reasoning,
    reasoningParts,
    toolCalls
  }: SaveAssistantRunInput): string {
    const assistantId = randomUUID()
    const transaction = db.transaction(() => {
      this.saveMessage({
        sessionId,
        projectId,
        agentId,
        role: 'assistant',
        content,
        inputTokens,
        outputTokens,
        durationMs,
        messageId: assistantId,
        reasoning,
        reasoningParts
      })

      const insertToolCall = db.prepare(`
        INSERT INTO tool_calls (
          id, conversation_id, project_id, agent_id, step,
          tool_name, tool_args, tool_result, status, duration_ms, result_size_bytes,
          agent_tier, parent_run_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const toolCall of toolCalls) {
        insertToolCall.run(
          toolCall.id,
          assistantId,
          toolCall.projectId,
          toolCall.agentId,
          toolCall.step,
          toolCall.toolName,
          JSON.stringify(toolCall.toolArgs),
          toolCall.toolResult === undefined ? null : JSON.stringify(toolCall.toolResult),
          toolCall.status,
          toolCall.durationMs ?? null,
          toolCall.resultSizeBytes ?? null,
          toolCall.agentTier ?? null,
          toolCall.parentRunId ?? null
        )
      }
    })
    transaction()
    return assistantId
  }

  loadHistory(
    sessionId: string,
    limit: number = 50,
    includeCompacted: boolean = false
  ): ConversationRow[] {
    const query = includeCompacted
      ? `SELECT * FROM conversations 
         WHERE session_id = ? 
           AND COALESCE(is_archived, 0) = 0
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      : `SELECT * FROM conversations 
         WHERE session_id = ? 
           AND COALESCE(is_archived, 0) = 0
           AND COALESCE(is_compacted, 0) = 0
         ORDER BY created_at DESC, id DESC
         LIMIT ?`

    const history = db.prepare(query).all(sessionId, limit) as ConversationRow[]

    logConversationHistory(sessionId, history.length, history.length)
    return history.reverse()
  }

  clearHistory(sessionId: string): void {
    db.transaction(() => {
      // Soft-archive messages
      db.prepare('UPDATE conversations SET is_archived = 1 WHERE session_id = ?').run(sessionId)

      // Soft-archive related tool calls
      const msgIds = db
        .prepare('SELECT id FROM conversations WHERE session_id = ?')
        .all(sessionId) as Array<{ id: string }>

      const archiveToolCall = db.prepare(
        'UPDATE tool_calls SET status = ? WHERE conversation_id = ?'
      )
      for (const msg of msgIds) {
        archiveToolCall.run('archived', msg.id)
      }
    })()
  }

  listConversations(
    sessionId: string,
    limit: number = 100,
    beforeId?: string,
    beforeCreatedAt?: string
  ): any[] {
    let rows: ConversationRow[]
    if (beforeId && beforeCreatedAt) {
      rows = db
        .prepare(
          `SELECT * FROM conversations 
           WHERE session_id = ? 
             AND COALESCE(is_archived, 0) = 0 
             AND (created_at < ? OR (created_at = ? AND id < ?))
           ORDER BY created_at DESC, id DESC 
           LIMIT ?`
        )
        .all(sessionId, beforeCreatedAt, beforeCreatedAt, beforeId, limit) as ConversationRow[]
    } else {
      rows = db
        .prepare(
          `SELECT * FROM conversations 
           WHERE session_id = ? 
             AND COALESCE(is_archived, 0) = 0 
           ORDER BY created_at DESC, id DESC 
           LIMIT ?`
        )
        .all(sessionId, limit) as ConversationRow[]
    }
    return rows.reverse()
  }

  archiveMessages(ids: string[]): void {
    if (ids.length === 0) return
    const archive = db.prepare('UPDATE conversations SET is_archived = 1 WHERE id = ?')
    const archiveToolCalls = db.prepare(
      'UPDATE tool_calls SET status = ? WHERE conversation_id = ?'
    )
    db.transaction((messageIds: string[]) => {
      for (const id of messageIds) {
        archive.run(id)
        archiveToolCalls.run('archived', id)
      }
    })(ids)
  }

  compactMessages(ids: string[]): void {
    if (ids.length === 0) return
    const compact = db.prepare('UPDATE conversations SET is_compacted = 1 WHERE id = ?')
    db.transaction((messageIds: string[]) => {
      for (const id of messageIds) {
        compact.run(id)
      }
    })(ids)
  }

  /**
   * Soft-archive the target user message and every active message after it in the session.
   * Used for "edit & re-send" (undo-send) flows.
   */
  editAndTruncate(sessionId: string, messageId: string): { archivedIds: string[] } {
    const history = db
      .prepare(
        `SELECT id, role FROM conversations
         WHERE session_id = ?
           AND COALESCE(is_archived, 0) = 0
         ORDER BY created_at ASC, id ASC`
      )
      .all(sessionId) as Array<{ id: string; role: string }>

    const targetIndex = history.findIndex((row) => row.id === messageId)
    if (targetIndex === -1) {
      throw new Error('Message not found in active session history')
    }

    if (history[targetIndex].role !== 'user') {
      throw new Error('Only user messages can be edited')
    }

    const idsToArchive = history.slice(targetIndex).map((row) => row.id)
    this.archiveMessages(idsToArchive)
    chatSessionService.touchSession(sessionId)

    return { archivedIds: idsToArchive }
  }
}

export const conversationService = new ConversationService()
