import { randomUUID } from 'crypto'
import db from '../db'
import { conversationService, type ConversationRow } from '../services/conversation-service'
import { modelService } from '../services/model-service'
import { OUTPUT_TOKEN_RESERVE, tokenManager } from '../services/token-manager'
import { toolRegistry } from '../tools/tool-registry'
import { providerGateway } from '../providers/provider-gateway'
import {
  AGENTROUTER_SUMMARIZE_INSTRUCTION,
  prepareSourceForAgentRouterSummarize,
  sanitizeForAgentRouter,
  trimToolResultForAgentRouter
} from '../providers/agentrouter-sanitize'
import { buildCompactSummaryContent } from '../../../packages/shared/src/compact-summary'
import type { Message } from '../providers/types'
import {
  logAgentRequest,
  logToolCall,
  logToolResult,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logProviderAPICall,
  logProviderAPIResponse
} from '../logger'
import { classifyCommand } from '../terminal/terminal-safety'
import { approvalManager } from './approval-manager'
import { buildSystemPrompt } from '../services/system-prompt-service'
import { resolveSearchReadQuota, stableStringify } from './search-read-quota'

const DEFAULT_MAX_AGENT_STEPS = 50
const MIN_MAX_AGENT_STEPS = 1
const MAX_MAX_AGENT_STEPS = 100
const WEB_RESEARCH_ROUND_LIMIT = 2
const WEB_TOOL_NAMES = new Set(['webResearch', 'webFetch'])

type AgentStoppedReason = 'completed' | 'max_steps' | 'web_limit'

interface WebExecutionBudget {
  rounds: number
  seenQueries: Set<string>
  seenUrls: Set<string>
}

interface WebSourceEvidence {
  title?: string
  finalUrl?: string
  url?: string
  excerpt?: string
  snippet?: string
  facts?: Record<string, string>
}

function resolveMaxAgentSteps(value: unknown): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_AGENT_STEPS
  return Math.min(MAX_MAX_AGENT_STEPS, Math.max(MIN_MAX_AGENT_STEPS, Math.floor(parsed)))
}

function buildMaxStepsWrapUpMessage(useEnglish: boolean, maxSteps: number): string {
  if (useEnglish) {
    return (
      `Maximum tool steps reached (${maxSteps}). ` +
      'Summarize what you found so far and answer the user. Do not request or use any more tools.'
    )
  }
  return (
    `Batas maksimum tool steps tercapai (${maxSteps}). ` +
    'Ringkas temuan sejauh ini dan jawab user. Jangan minta atau gunakan tool lagi.'
  )
}

function buildWebLimitWrapUpMessage(useEnglish: boolean): string {
  if (useEnglish) {
    return (
      'The web research budget has been exhausted for this turn. ' +
      'Answer the user with the evidence you already collected. Do not request any more web tools.'
    )
  }
  return (
    'Budget riset web untuk turn ini sudah habis. ' +
    'Jawab user memakai bukti yang sudah terkumpul. Jangan minta tool web lagi.'
  )
}

function buildWebSynthesisWrapUpMessage(useEnglish: boolean): string {
  if (useEnglish) {
    return (
      'Use the web evidence you already collected and answer the user directly. ' +
      'Do not request any more tools.'
    )
  }
  return (
    'Gunakan bukti web yang sudah terkumpul lalu jawab user secara langsung. ' +
    'Jangan minta tool lagi.'
  )
}

function buildWebResearchFallbackAnswer(
  toolResults: Array<{ name: string; result: Record<string, unknown> }>,
  useEnglish: boolean
): string | null {
  const evidence: WebSourceEvidence[] = []

  for (const toolResult of toolResults) {
    if (toolResult.name === 'webResearch') {
      const sources = Array.isArray(toolResult.result.sources)
        ? (toolResult.result.sources as WebSourceEvidence[])
        : []
      evidence.push(...sources)
    } else if (toolResult.name === 'webFetch') {
      evidence.push(toolResult.result as WebSourceEvidence)
    }
  }

  if (evidence.length === 0) return null

  const lines: string[] = []
  const header = useEnglish
    ? 'Based on the web sources gathered:'
    : 'Berdasarkan sumber web yang dikumpulkan:'
  lines.push(header)
  lines.push('')

  for (const item of evidence) {
    const title = item.title || (useEnglish ? 'Unknown source' : 'Sumber tidak dikenal')
    const url = item.finalUrl || item.url || ''
    const excerpt = item.excerpt || item.snippet || ''

    const factLines: string[] = []
    if (item.facts) {
      for (const [key, value] of Object.entries(item.facts)) {
        if (value) factLines.push(`- **${key}**: ${value}`)
      }
    }

    lines.push(`### ${title}`)
    if (url) lines.push(useEnglish ? `Source: ${url}` : `Sumber: ${url}`)
    if (factLines.length > 0) {
      lines.push('')
      lines.push(...factLines)
    }
    if (excerpt && factLines.length === 0) {
      lines.push('')
      lines.push(excerpt.slice(0, 600))
    }
    lines.push('')
  }

  return lines.join('\n')
}

function buildEmptyResponseFallback(
  stoppedReason: AgentStoppedReason,
  steps: number,
  maxSteps: number
): string {
  if (stoppedReason === 'max_steps') {
    return `Reached maximum tool steps (${steps}/${maxSteps}). The agent was interrupted before finishing.`
  }
  if (stoppedReason === 'web_limit') {
    return 'The web research budget was exhausted before the agent produced a final answer.'
  }
  return 'The agent finished without a text response.'
}

function isWebToolName(name: string): boolean {
  return WEB_TOOL_NAMES.has(name)
}

/**
 * Split reasoning text into modest chunks so the final pre-answer reasoning can
 * "type out" in the UI before the answer streams. Preserves newlines.
 */
function chunkReasoningForStream(reasoning: string, maxChunkChars = 90): string[] {
  const chunks: string[] = []
  for (const line of reasoning.split(/(\n+)/)) {
    if (line === '') continue
    if (line.length <= maxChunkChars) {
      chunks.push(line)
      continue
    }
    const words = line.split(/(\s+)/)
    let buffer = ''
    for (const word of words) {
      if (buffer.length + word.length > maxChunkChars && buffer) {
        chunks.push(buffer)
        buffer = ''
      }
      buffer += word
    }
    if (buffer) chunks.push(buffer)
  }
  return chunks
}

function normalizeWebBudgetQuery(value: unknown): string | null {
  const query = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  return query || null
}

function normalizeWebBudgetUrl(value: unknown): string | null {
  const rawUrl = String(value ?? '').trim()
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return null
  }
}

function buildWebBudgetResult(
  useEnglish: boolean,
  detail: 'duplicate_query' | 'duplicate_url' | 'round_limit'
) {
  if (useEnglish) {
    if (detail === 'duplicate_query') {
      return {
        error: 'Duplicate web research query skipped. Synthesize the answer from existing sources.'
      }
    }
    if (detail === 'duplicate_url') {
      return { error: 'Duplicate web source skipped. Synthesize the answer from existing sources.' }
    }
    return {
      error: 'Web research round limit reached. Synthesize the answer from existing sources.'
    }
  }

  if (detail === 'duplicate_query') {
    return { error: 'Query web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  if (detail === 'duplicate_url') {
    return { error: 'URL web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  return { error: 'Batas ronde riset web tercapai. Susun jawaban dari sumber yang sudah ada.' }
}

function dedupeToolCallsInResponse<T extends { name: string; args: Record<string, unknown> }>(
  toolCalls: T[]
): T[] {
  const accepted: T[] = []
  let handledWebResearch = false
  const seenWebFetchUrls = new Set<string>()

  for (const toolCall of toolCalls) {
    if (toolCall.name === 'webResearch') {
      if (handledWebResearch) continue
      handledWebResearch = true
      accepted.push(toolCall)
      continue
    }

    if (toolCall.name === 'webFetch') {
      const normalizedUrl = normalizeWebBudgetUrl(toolCall.args?.url)
      if (normalizedUrl && seenWebFetchUrls.has(normalizedUrl)) continue
      if (normalizedUrl) {
        seenWebFetchUrls.add(normalizedUrl)
      }
    }

    accepted.push(toolCall)
  }

  return accepted
}

function parseToolArgs(value: unknown): Record<string, unknown> {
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

function parseToolResult(value: unknown): Record<string, unknown> {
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

function loadToolCallsForConversation(conversationId: string): any[] {
  return db
    .prepare(
      `SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, created_at
       FROM tool_calls WHERE conversation_id = ? AND status != ? ORDER BY step ASC, created_at ASC`
    )
    .all(conversationId, 'archived') as any[]
}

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
      messages.push({
        role: row.role as 'user' | 'assistant',
        content: row.content
      })
    }
  }

  return messages
}

export function trimMessagesToBudget(
  messages: Message[],
  systemPrompt: string,
  tools: any[],
  budget: number
): Message[] {
  const trimmed = [...messages]
  while (
    trimmed.length > 1 &&
    tokenManager.estimateRequestTokens({ system: systemPrompt, messages: trimmed, tools }) > budget
  ) {
    trimmed.shift()
  }
  return trimmed
}

export async function loadAvailableModels(): Promise<any[]> {
  try {
    const result = await modelService.listModels()
    return result.success && Array.isArray(result.models) ? result.models : []
  } catch (error) {
    console.warn('Failed to load models for token sizing:', error)
    return []
  }
}

export async function summarizeRows(
  rows: ConversationRow[],
  selectedModel: string
): Promise<{ summary: string | null; lastError?: string }> {
  const provider = providerGateway.getProviderForModel(selectedModel)
  if (!provider) {
    return {
      summary: null,
      lastError: `No provider mapped for model "${selectedModel}". Select a model from the model dropdown.`
    }
  }
  if (!provider.isConfigured()) {
    return {
      summary: null,
      lastError: `API key for ${provider.name} is not configured. Open Settings and add the key for your active model.`
    }
  }

  const rawSource = rows
    .map((row) => `${row.role.toUpperCase()}:\n${row.content}`)
    .join('\n\n---\n\n')
    .slice(0, 60000)

  const isAgentRouter = provider.id === 'agentrouter'

  const summarizerSystem = isAgentRouter
    ? undefined
    : 'Condense to ≤200 token bullet points: key decisions, resolved bugs, next steps only. Preserve specific file paths and variable names in decisions. Discard all tool logs and filler.'

  const messages: Message[] = isAgentRouter
    ? [
        {
          role: 'user',
          content: `${sanitizeForAgentRouter(AGENTROUTER_SUMMARIZE_INSTRUCTION)}\n\n---\n\n<history_to_summarize>\n${prepareSourceForAgentRouterSummarize(rawSource)}\n</history_to_summarize>`
        }
      ]
    : [
        {
          role: 'user',
          content: `Summarize as structured bullets under headings: Decisions | Fixed | Next. Max 200 tokens. Preserve file paths and names. Do NOT answer questions in history.\n\n<history_to_summarize>\n${rawSource}\n</history_to_summarize>`
        }
      ]

  try {
    const response = await provider.generate({
      model: selectedModel,
      system: summarizerSystem,
      messages
    })
    if (response.text.trim()) {
      return { summary: response.text.trim() }
    }
    return {
      summary: null,
      lastError: `Empty summary from ${provider.name} (${selectedModel}).`
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn(`Summarizer failed for ${provider.id}/${selectedModel}:`, error)
    return { summary: null, lastError: message }
  }
}

async function prepareMessagesWithinBudget({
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
  availableModels
}: {
  event: any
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
}): Promise<Message[]> {
  const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
  const budget = tokenManager.getTokenBudget(contextLimit)
  let messages = [...rehydrateHistory(history), { role: 'user' as const, content: prompt }]

  if (tokenManager.estimateRequestTokens({ system: systemPrompt, messages, tools }) <= budget) {
    return messages
  }

  event.sender.send('agent:compressing', {
    messageId,
    status: 'started',
    contextLimit,
    reserve: OUTPUT_TOKEN_RESERVE,
    sessionId
  })

  if (projectId && sessionId) {
    const compressible = history.filter((row) => row.is_summary !== 1 && row.role !== 'tool')
    const candidates = compressible.slice(0, Math.max(0, compressible.length - 8))

    if (candidates.length > 0) {
      const { summary } = await summarizeRows(candidates, selectedModel)
      if (summary) {
        const newestCreatedAt = candidates[candidates.length - 1].created_at
        const lastCompactedMsg = candidates[candidates.length - 1]
        const lastIdx = history.findIndex((row) => row.id === lastCompactedMsg.id)
        const allCompactedRows = lastIdx !== -1 ? history.slice(0, lastIdx + 1) : candidates

        const summaryId = conversationService.saveMessage(
          sessionId,
          projectId,
          agentId,
          'assistant',
          buildCompactSummaryContent(summary, allCompactedRows.length),
          undefined,
          undefined,
          true
        )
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
  event.sender.send('agent:compressed', {
    messageId,
    status: 'completed',
    estimatedTokens: tokenManager.estimateRequestTokens({
      system: systemPrompt,
      messages: finalMessages,
      tools
    }),
    contextLimit,
    sessionId
  })

  return finalMessages
}

class AgentRuntime {
  private activeExecutions = new Map<string, { cancelled: boolean }>()

  async execute(
    event: any,
    {
      agentId,
      prompt,
      model,
      projectId,
      messageId,
      sessionId,
      maxSteps: maxStepsInput
    }: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      messageId: string
      sessionId?: string
      maxSteps?: number
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const executionStartTime = Date.now()
    console.log(
      `Executing agent ${agentId} with model: ${model || 'default'} for session: ${sessionId}`
    )

    this.activeExecutions.set(messageId, { cancelled: false })

    try {
      const selectedModel = model
      const provider = providerGateway.getProviderForModel(selectedModel)
      if (!provider) {
        throw new Error(`No provider found for model: ${selectedModel}`)
      }

      // ── 1. Build project-aware system prompt ─────────────────
      const { systemPrompt, projectPath } = buildSystemPrompt(projectId, provider.id)

      // ── 2. Load history before saving current prompt ─────────
      let tools = toolRegistry.list()
      // Read MCP enabled state fresh from DB on every agent run (real-time)
      const mcpDisabledPrefixes: string[] = []
      try {
        const mcpKeys = ['context7', 'exa'] as const
        for (const mcpId of mcpKeys) {
          const row = db
            .prepare(`SELECT value FROM app_settings WHERE key = 'mcp-enabled-${mcpId}'`)
            .get() as { value: string } | undefined
          // Default enabled=true when no row exists
          const isEnabled = !row || row.value === 'true'
          if (!isEnabled) {
            mcpDisabledPrefixes.push(`${mcpId}_`)
            // Exa tools use names like webSearch, webFetch, webResearch — tag differently
            if (mcpId === 'exa') mcpDisabledPrefixes.push('__exa_disabled__')
          }
        }
        if (mcpDisabledPrefixes.length > 0) {
          tools = tools.filter(
            (t) => !mcpDisabledPrefixes.some((prefix) => t.name.startsWith(prefix))
          )
        }
      } catch (e) {
        console.error('Failed to read MCP enabled settings from DB:', e)
      }
      const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
      const availableModels = await loadAvailableModels()
      let messages: Message[] = await prepareMessagesWithinBudget({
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
        availableModels
      })

      // ── 3. Save user message after payload is built ──────────
      if (projectId && messageId && sessionId) {
        conversationService.saveMessage(
          sessionId,
          projectId,
          agentId,
          'user',
          prompt,
          undefined,
          undefined,
          false,
          undefined,
          messageId
        )
      }

      // ── 5. Agentic loop ──────────────────────────────────────
      const maxSteps = resolveMaxAgentSteps(maxStepsInput)
      const useEnglishPrompt = provider.id === 'agentrouter'
      let steps = 0
      let stoppedReason: AgentStoppedReason = 'completed'
      let fullResponse = ''
      const toolCallsToSave: any[] = []
      const webBudget: WebExecutionBudget = {
        rounds: 0,
        seenQueries: new Set<string>(),
        seenUrls: new Set<string>()
      }
      let lastToolResultsForFallback: Array<{ name: string; result: Record<string, unknown> }> = []

      // Track duplicate tool calls across steps & search limits
      const executedToolCalls: Array<{ name: string; args: string }> = []
      let searchToolCount = 0
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps,
        model: selectedModel
      })
      const MAX_SEARCH_QUOTA = quotaResolution.quota
      console.log(
        `[AgentRuntime] Quota Resolved: taskType=${quotaResolution.taskType}, quota=${quotaResolution.quota}, hardCap=${quotaResolution.hardCap}, maxSteps=${maxSteps}, reason="${quotaResolution.reason}"`
      )

      logAgentRequest(agentId, selectedModel, prompt, systemPrompt, toolRegistry.list().length)
      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      const generateWithLogging = async (
        requestMessages: Message[],
        requestTools?: typeof tools
      ) => {
        const toolCount = requestTools?.length || 0
        const contentLength = JSON.stringify(requestMessages).length
        logProviderAPICall(provider.id, selectedModel, contentLength, toolCount, {
          verbose: process.env.MYAGENT_VERBOSE_API === '1'
        })
        const providerStartedAt = Date.now()
        try {
          const providerResponse = await provider.generate({
            model: selectedModel,
            system: systemPrompt,
            messages: requestMessages,
            tools: requestTools && requestTools.length > 0 ? requestTools : undefined
          })
          logProviderAPIResponse(
            provider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            providerResponse.finishReason,
            { verbose: process.env.MYAGENT_VERBOSE_API === '1' }
          )
          return providerResponse
        } catch (error) {
          logProviderAPIResponse(
            provider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            error instanceof Error ? error.message : 'provider_error',
            { verbose: process.env.MYAGENT_VERBOSE_API === '1', isError: true }
          )
          throw error
        }
      }

      const reasoningParts: string[] = []
      /**
       * Surface the model's "process" (chain-of-thought + intermediate narration)
       * to the renderer in real time via the existing isReasoning stream channel.
       * Sent as whole blocks (no artificial delay) so the agentic loop is not
       * slowed down; each block accumulates into the persisted reasoning.
       */
      const emitThinking = (text?: string): void => {
        const trimmed = text?.trim()
        if (!trimmed) return
        const isFirst = reasoningParts.length === 0
        reasoningParts.push(trimmed)
        if (this.isCancelled(messageId)) return
        event.sender.send('agent:stream', {
          chunk: isFirst ? trimmed : `\n\n${trimmed}`,
          isReasoning: true,
          messageId,
          sessionId
        })
      }

      /**
       * Like emitThinking but "types out" the text in small chunks. Used only for
       * the final pre-answer reasoning so the Thinking block visibly fills before
       * the answer arrives (the provider is non-streaming, so without this the
       * reasoning would otherwise pop in at the same instant as the answer).
       */
      const streamThinking = async (text?: string): Promise<void> => {
        const trimmed = text?.trim()
        if (!trimmed) return
        const isFirst = reasoningParts.length === 0
        reasoningParts.push(trimmed)
        const chunks = chunkReasoningForStream(`${isFirst ? '' : '\n\n'}${trimmed}`)
        for (const chunk of chunks) {
          if (this.isCancelled(messageId)) {
            throw new Error('Agent execution cancelled by user')
          }
          event.sender.send('agent:stream', {
            chunk,
            isReasoning: true,
            messageId,
            sessionId
          })
          await new Promise((resolve) => setTimeout(resolve, 14))
        }
      }

      let response = await generateWithLogging(messages, tools)
      let forcedFinalSynthesis = false
      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      const totalUsage = {
        inputTokens: response.usage?.inputTokens || 0,
        outputTokens: response.usage?.outputTokens || 0
      }

      while (response.toolCalls && response.toolCalls.length > 0) {
        // Check if execution was cancelled
        if (this.isCancelled(messageId)) {
          console.log(`Agent execution cancelled at step ${steps}`)
          throw new Error('Agent execution cancelled by user')
        }

        if (steps >= maxSteps) {
          stoppedReason = 'max_steps'
          console.warn(`Agent reached maximum steps (${maxSteps})`)
          break
        }

        const responseToolCalls = response.toolCalls ?? []
        const executableToolCalls = dedupeToolCallsInResponse(responseToolCalls)
        if (executableToolCalls.length !== responseToolCalls.length) {
          response = {
            ...response,
            toolCalls: executableToolCalls
          }
        }

        // Surface this step's reasoning and intermediate narration (the text the
        // model emits alongside its tool calls, e.g. "Let me search the code…")
        // so the user sees what the agent is doing before each tool executes.
        emitThinking(response.reasoning)
        emitThinking(response.text)

        // Add model response to history
        messages.push({
          role: 'assistant',
          content: response.text,
          toolCalls: response.toolCalls
        })

        const currentToolCalls = response.toolCalls ?? executableToolCalls
        const hasWebToolCall = currentToolCalls.some((tc) => isWebToolName(tc.name))
        if (hasWebToolCall) {
          if (webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
            stoppedReason = 'web_limit'
            break
          }
          webBudget.rounds += 1
        }

        // Execute tools
        const toolResults: any[] = []
        let forceWebSynthesis = false
        let forcedSynthesisByWebResearch = false
        let handledWebResearchInRound = false
        for (const tc of currentToolCalls) {
          if (this.isCancelled(messageId)) {
            console.log(`Agent execution cancelled before tool call ${tc.name}`)
            throw new Error('Agent execution cancelled by user')
          }
          console.log(`Tool call [step ${steps + 1}]: ${tc.name}`)
          logToolCall(agentId, steps + 1, tc.name, tc.args)

          event.sender.send('agent:tool-call', {
            step: steps + 1,
            toolName: tc.name,
            toolArgs: tc.args,
            messageId,
            status: 'executing',
            sessionId
          })

          let result: any
          let isBlockedOrDenied = false

          // A. Deteksi Duplikat Lintas Langkah (Cross-step Loop Detector)
          const argsString = stableStringify(tc.args)
          const isDuplicate = executedToolCalls.some(
            (past) => past.name === tc.name && past.args === argsString
          )

          if (isDuplicate) {
            console.warn(`Duplicate tool call skipped for ${tc.name}`)
            result = {
              error: `Duplicate tool call skipped. You have already executed the tool "${tc.name}" with the exact same arguments in a previous step. Do not repeat the same query. Proceed to synthesize your answer from existing findings.`
            }
            isBlockedOrDenied = true
          } else {
            executedToolCalls.push({ name: tc.name, args: argsString })
          }

          // B. Deteksi Batas Kuota Pencarian/Pembacaan Berkas
          if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
            searchToolCount++
            if (searchToolCount > MAX_SEARCH_QUOTA) {
              console.warn(`Search quota exceeded for tool ${tc.name}`)
              result = {
                error: `Search/read quota exceeded (maximum ${MAX_SEARCH_QUOTA} operations allowed per request). Do not call any more search/read tools. Summarize your current findings and answer the user directly.`
              }
              isBlockedOrDenied = true
            }
          }

          const isTerminalTool = tc.name.startsWith('terminal_')
          const isWebTool = isWebToolName(tc.name)

          // 1. Get agent configuration
          const agentRow = db
            .prepare('SELECT safety_mode, permissions FROM agents WHERE id = ?')
            .get(agentId) as { safety_mode: string; permissions: string } | undefined

          let safetyMode = 'approval'
          let permissions = { terminal: false, write: false, delete: false }
          if (agentRow) {
            safetyMode = agentRow.safety_mode || 'approval'
            if (agentRow.permissions) {
              try {
                permissions = JSON.parse(agentRow.permissions)
              } catch (e) {
                console.error('Failed to parse agent permissions:', e)
              }
            }
          }

          // 2. Perform permission check
          if (isTerminalTool && !permissions.terminal) {
            console.warn(`Denied tool call ${tc.name}: Agent does not have terminal permission`)
            result = {
              error: 'Access Denied: Agent does not have permission to execute terminal commands.'
            }
            isBlockedOrDenied = true
          }

          // 3. Perform safety / approval checks for terminal_exec
          if (!isBlockedOrDenied && tc.name === 'terminal_exec') {
            const command = String(tc.args.command || '')
            const riskLevel = classifyCommand(command)

            if (safetyMode === 'safe') {
              console.warn(`Denied tool call ${tc.name}: Safety mode is safe`)
              result = {
                error:
                  'Access Denied: Terminal command execution is blocked when Agent safety mode is Safe.'
              }
              isBlockedOrDenied = true
            } else {
              const requiresApproval =
                safetyMode === 'approval' ||
                (safetyMode === 'autonomous' && riskLevel === 'destructive')

              if (requiresApproval) {
                try {
                  const approvalId = randomUUID()
                  const response = await new Promise<{
                    approved: boolean
                    alwaysAllow?: boolean
                  }>((resolvePromise, rejectPromise) => {
                    const checkInterval = setInterval(() => {
                      if (this.isCancelled(messageId)) {
                        clearInterval(checkInterval)
                        approvalManager.remove(approvalId)
                        rejectPromise(new Error('Agent execution cancelled by user'))
                      }
                    }, 200)

                    approvalManager.register(approvalId, (val) => {
                      clearInterval(checkInterval)
                      resolvePromise(val)
                    })

                    event.sender.send('approval:requested', {
                      id: approvalId,
                      agentId,
                      command,
                      cwd: projectPath || '',
                      riskLevel
                    })
                  })

                  const approved = response.approved
                  const alwaysAllow = response.alwaysAllow

                  if (approved && alwaysAllow) {
                    db.prepare('UPDATE agents SET safety_mode = ? WHERE id = ?').run(
                      'autonomous',
                      agentId
                    )
                    console.log(`Updated agent ${agentId} safety_mode to autonomous (Always Allow)`)
                  }

                  if (!approved) {
                    console.log(`Command execution denied by user: ${command}`)
                    result = {
                      error: 'Execution Denied: User did not approve executing this command.'
                    }
                    isBlockedOrDenied = true
                  }
                } catch (err) {
                  if (err instanceof Error && err.message === 'Agent execution cancelled by user') {
                    throw err
                  }
                  console.error('Approval flow error:', err)
                  result = {
                    error: `Internal error in approval flow: ${err instanceof Error ? err.message : String(err)}`
                  }
                  isBlockedOrDenied = true
                }
              }
            }
          }

          if (!isBlockedOrDenied && isWebTool) {
            if (tc.name === 'webResearch' && handledWebResearchInRound) {
              result = buildWebBudgetResult(useEnglishPrompt, 'round_limit')
              isBlockedOrDenied = true
              forceWebSynthesis = true
            }

            if (tc.name === 'webResearch') {
              const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
              if (normalizedQuery && webBudget.seenQueries.has(normalizedQuery)) {
                result = buildWebBudgetResult(useEnglishPrompt, 'duplicate_query')
                isBlockedOrDenied = true
                forceWebSynthesis = true
              } else if (normalizedQuery) {
                webBudget.seenQueries.add(normalizedQuery)
              }
            }

            if (!isBlockedOrDenied && tc.name === 'webFetch') {
              const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
              if (normalizedUrl && webBudget.seenUrls.has(normalizedUrl)) {
                result = buildWebBudgetResult(useEnglishPrompt, 'duplicate_url')
                isBlockedOrDenied = true
                forceWebSynthesis = true
              } else if (normalizedUrl) {
                webBudget.seenUrls.add(normalizedUrl)
              }
            }
          }

          const toolStartTime = Date.now()
          // Guard: re-check MCP enabled state at execution time (real-time enforcement)
          if (!isBlockedOrDenied && tc.name.startsWith('context7_')) {
            try {
              const row = db
                .prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'")
                .get() as { value: string } | undefined
              const isEnabled = !row || row.value === 'true'
              if (!isEnabled) {
                isBlockedOrDenied = true
                result = {
                  error: 'Context7 MCP tool is disabled. Enable it in Settings > MCP Tools.'
                }
              }
            } catch {
              /* allow execution if DB read fails */
            }
          }
          if (!isBlockedOrDenied) {
            result = await toolRegistry.execute(tc.name, tc.args, {
              projectRoot: projectPath,
              projectId,
              agentId,
              conversationId: messageId,
              toolCallId: tc.id
            })
          }

          if (isWebTool && !isBlockedOrDenied) {
            if (tc.name === 'webResearch') {
              handledWebResearchInRound = true
            }

            if (tc.name === 'webFetch') {
              const fetchedUrl =
                normalizeWebBudgetUrl(result?.url) || normalizeWebBudgetUrl(result?.finalUrl)
              if (fetchedUrl) {
                webBudget.seenUrls.add(fetchedUrl)
              }
            }

            if (tc.name === 'webResearch' && Array.isArray(result?.sources)) {
              for (const source of result.sources) {
                const sourceUrl =
                  normalizeWebBudgetUrl((source as Record<string, unknown>).url) ||
                  normalizeWebBudgetUrl((source as Record<string, unknown>).finalUrl)
                if (sourceUrl) {
                  webBudget.seenUrls.add(sourceUrl)
                }
              }
            }

            if (tc.name === 'webResearch') {
              forceWebSynthesis = true
              forcedSynthesisByWebResearch = true
            }
          }

          const resultForContext =
            provider.id === 'agentrouter'
              ? trimToolResultForAgentRouter(result)
              : tokenManager.trimToolResult(result)

          let finalResultForContext = resultForContext
          if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
            const remaining = MAX_SEARCH_QUOTA - searchToolCount
            if (remaining >= 0 && remaining <= 2) {
              const warningMsg = useEnglishPrompt
                ? `[System Budget Warning: You have only ${remaining} search/read operations remaining in your allocated quota of ${MAX_SEARCH_QUOTA}. Optimize your search/read strategy or proceed to synthesize your response from existing findings immediately.]`
                : `[Peringatan Sistem: Anda hanya memiliki sisa ${remaining} operasi pencarian/pembacaan berkas dari kuota ${MAX_SEARCH_QUOTA} yang dialokasikan. Optimalkan strategi Anda atau segera susun jawaban akhir dari temuan yang sudah ada.]`

              if (typeof finalResultForContext === 'object' && finalResultForContext !== null) {
                finalResultForContext = {
                  ...finalResultForContext,
                  _quotaWarning: warningMsg
                }
              } else if (typeof finalResultForContext === 'string') {
                finalResultForContext = `${finalResultForContext}\n\n${warningMsg}`
              } else {
                finalResultForContext = {
                  result: finalResultForContext,
                  _quotaWarning: warningMsg
                }
              }
            }
          }

          const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
          logToolResult(agentId, steps + 1, tc.name, result, toolDuration)

          event.sender.send('agent:tool-call-complete', {
            step: steps + 1,
            toolName: tc.name,
            toolArgs: tc.args,
            messageId,
            status: 'completed',
            result,
            sessionId
          })

          toolResults.push({
            callId: tc.id,
            name: tc.name,
            result: finalResultForContext
          })
          lastToolResultsForFallback.push({
            name: tc.name,
            result: result as Record<string, unknown>
          })

          if (projectId) {
            toolCallsToSave.push({
              id: tc.id,
              conversationId: messageId,
              projectId,
              agentId,
              step: steps + 1,
              toolName: tc.name,
              toolArgs: tc.args,
              toolResult: resultForContext,
              status: 'completed'
            })
          }
        }

        // Add tool results to history
        messages.push({
          role: 'tool',
          content: JSON.stringify(toolResults),
          toolResults
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        messages = trimMessagesToBudget(
          messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (forceWebSynthesis) {
          steps++
          forcedFinalSynthesis = true
          if (!forcedSynthesisByWebResearch) {
            stoppedReason = 'web_limit'
          }
          break
        }

        // Continue conversation
        if (this.isCancelled(messageId)) {
          console.log(`Agent execution cancelled before model generate`)
          throw new Error('Agent execution cancelled by user')
        }
        response = await generateWithLogging(messages, tools)
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        totalUsage.inputTokens += response.usage?.inputTokens || 0
        totalUsage.outputTokens += response.usage?.outputTokens || 0

        const textLength = response.text.length
        const callCount = response.toolCalls?.length || 0
        logAIResponse(agentId, steps + 1, callCount > 0 ? 'mixed' : 'text', textLength, callCount)

        steps++
      }

      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const needsFinalSynthesis =
        forcedFinalSynthesis ||
        stoppedReason === 'max_steps' ||
        stoppedReason === 'web_limit' ||
        (Boolean(response.toolCalls?.length) && !response.text?.trim())

      if (needsFinalSynthesis) {
        if (response.toolCalls?.length) {
          messages.push({
            role: 'assistant',
            content: response.text,
            toolCalls: response.toolCalls
          })
        }

        messages.push({
          role: 'user',
          content:
            stoppedReason === 'web_limit'
              ? buildWebLimitWrapUpMessage(useEnglishPrompt)
              : Boolean(lastToolResultsForFallback.find((entry) => entry.name === 'webResearch'))
                ? buildWebSynthesisWrapUpMessage(useEnglishPrompt)
                : buildMaxStepsWrapUpMessage(useEnglishPrompt, maxSteps)
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        messages = trimMessagesToBudget(
          messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        const finalResponse = await generateWithLogging(messages, undefined)
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
        totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
        response = finalResponse
      }

      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      fullResponse =
        response.text?.trim() || buildEmptyResponseFallback(stoppedReason, steps, maxSteps)
      if (!response.text?.trim()) {
        const fallbackFromResearch = buildWebResearchFallbackAnswer(
          lastToolResultsForFallback,
          useEnglishPrompt
        )
        if (fallbackFromResearch) {
          fullResponse = fallbackFromResearch
        }
      }
      if (stoppedReason === 'max_steps') {
        fullResponse += `\n\n---\n*Reached maximum tool steps (${steps}/${maxSteps}).*`
      }

      // Emit the final pre-answer reasoning (the thinking that produced the
      // answer) before the answer streams, typed out so the Thinking block
      // visibly fills first. Intermediate steps were emitted instantly above.
      await streamThinking(response.reasoning)
      const fullReasoning = reasoningParts.join('\n\n')
      const executionDuration = Date.now() - executionStartTime

      // ── 6. Stream response ───────────────────────────────────
      const parts = fullResponse.split(/(?<!\b\d+)(?<!\b[a-zA-Z])(?<=[.!?])(\s+)/)
      for (const part of parts) {
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        if (part) {
          event.sender.send('agent:stream', { chunk: part, messageId, sessionId })
          await new Promise((resolve) => setTimeout(resolve, part.trim() ? 50 : 5))
        }
      }

      // ── 7. Save assistant response ───────────────────────────
      let assistantId = ''
      if (projectId && sessionId) {
        assistantId = conversationService.saveMessage(
          sessionId,
          projectId,
          agentId,
          'assistant',
          fullResponse,
          totalUsage.inputTokens,
          totalUsage.outputTokens,
          false,
          executionDuration,
          undefined,
          fullReasoning || undefined
        )
      }

      // ── 8. Save tool calls ───────────────────────────────────
      if (projectId && assistantId && toolCallsToSave.length > 0) {
        const insertToolCall = db.prepare(`
        INSERT INTO tool_calls (id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
        for (const tc of toolCallsToSave) {
          insertToolCall.run(
            tc.id,
            assistantId,
            tc.projectId,
            tc.agentId,
            tc.step,
            tc.toolName,
            JSON.stringify(tc.toolArgs),
            tc.toolResult ? JSON.stringify(tc.toolResult) : null,
            tc.status
          )
        }
      }

      // ── 9. Send completion signal ────────────────────────────
      event.sender.send('agent:stream-end', {
        messageId,
        assistantId,
        usage: totalUsage,
        durationMs: executionDuration,
        stoppedReason,
        steps,
        maxSteps,
        sessionId
      })

      logAgentCompletion(agentId, steps, fullResponse.length, executionDuration)

      return { success: true, response: fullResponse, usage: totalUsage }
    } catch (error: unknown) {
      console.error('Agent execution error:', error)
      const executionDuration = Date.now() - executionStartTime
      logAgentError(agentId, error as Error, {
        prompt: prompt.substring(0, 100),
        model,
        projectId,
        durationMs: executionDuration
      })
      throw error
    } finally {
      this.activeExecutions.delete(messageId)
    }
  }

  stop(messageId: string): boolean {
    const execution = this.activeExecutions.get(messageId)
    if (execution) {
      execution.cancelled = true
      console.log(`Marked execution ${messageId} for cancellation`)
      return true
    }
    return false
  }

  private isCancelled(messageId: string): boolean {
    return this.activeExecutions.get(messageId)?.cancelled === true
  }
}

export const agentRuntime = new AgentRuntime()
export default agentRuntime
