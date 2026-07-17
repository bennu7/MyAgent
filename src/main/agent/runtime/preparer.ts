import db from '../../db'
import { conversationService } from '../../services/conversation-service'
import { chatSessionService } from '../../services/chat-session-service'
import { playbookService } from '../../services/playbook-service'
import { buildResolvedToolGuidance, buildSystemPrompt } from '../../services/system-prompt-service'
import { extractExplicitFileMentions, resolveSearchReadQuota } from './model-routing'
import { resolveMaxAgentSteps } from './helpers'
import { prepareMessagesWithinBudget } from '../llm'
import { isModelVisionCapable } from '../model'
import { decodeLocalAttachments, executeVisionFallbackChain } from '../model'
import { resolveAgentTools } from '../execution'
import { discoverAndCacheMcpTools } from '../../mcp/dynamic-tools'
import type { AgentExecutionContext, AgentEventEmitter } from './context'
import type { Message } from '../../providers/types'
import { logAgentRequest } from '../../logger'
import { createToolGovernorState, discoverTargets } from '../governor'
import { RawResultStore } from '../compaction/raw-result-store'
import { buildFocusedRootGuidance, extractFocusedRoot } from '../governor'

export interface PrepareExecutionContextInput {
  agentId: string
  prompt: string
  model: string
  projectId?: string
  messageId: string
  sessionId?: string
  /**
   * Optional terminal binding from the renderer. When set, overrides the
   * stored chat_sessions.bound_terminal_session_id for this run and persists
   * the binding when a chat sessionId is present.
   */
  terminalSessionId?: string
  maxStepsInput?: number
  parentRunId?: string
  agentTier?: string
  isWorker?: boolean
  images?: Array<{ mimeType: string; data: string; fileName?: string }>
  eventEmitter: AgentEventEmitter
  abortSignal: AbortSignal
  availableModels: any[]
  providerId: string
}

export interface PrepareExecutionContextResult {
  context: AgentExecutionContext
  tools: any[]
  agentRow: { system_prompt: string | null; tools: string | null } | undefined
}

/**
 * Prepares the complete agent execution context, including loading history,
 * resolving tools, applying vision fallback, registering execution state,
 * and formatting the initial system prompt.
 */
export async function prepareAgentExecutionContext({
  agentId,
  prompt,
  model,
  projectId,
  messageId,
  sessionId,
  terminalSessionId,
  maxStepsInput,
  parentRunId,
  agentTier,
  isWorker = false,
  images = [],
  eventEmitter,
  abortSignal,
  availableModels,
  providerId
}: PrepareExecutionContextInput): Promise<PrepareExecutionContextResult> {
  const isVisionCapable = isModelVisionCapable(model, availableModels)

  // Decode any local attachments
  let currentImages = decodeLocalAttachments(images || [])
  let currentPrompt = prompt

  // ── 0.1 Vision Fallback Chain for Text-only Models ──────────
  const fallbackResult = await executeVisionFallbackChain({
    prompt: currentPrompt,
    images: currentImages,
    isVisionCapable,
    abortSignal
  })
  currentPrompt = fallbackResult.prompt
  currentImages = fallbackResult.images

  // ── 0. Register execution run in DB ──────────────────────
  const maxSteps = resolveMaxAgentSteps(maxStepsInput)

  // Read disable-quota-limits setting
  let disableQuotaLimits = false
  try {
    const row = db
      .prepare("SELECT value FROM app_settings WHERE key = 'disable-quota-limits'")
      .get() as { value: string } | undefined
    disableQuotaLimits = row ? row.value === 'true' : false
  } catch (e) {
    console.error('Failed to read disable-quota-limits setting:', e)
  }

  const quotaResolution = resolveSearchReadQuota({
    prompt: currentPrompt,
    maxSteps,
    model
  })

  if (disableQuotaLimits) {
    quotaResolution.quota = 9999
  }

  const explicitFileTargets = extractExplicitFileMentions(currentPrompt)
  const resolvedTier = agentTier || quotaResolution.recommendedTier

  if (projectId && sessionId) {
    try {
      db.prepare(
        'INSERT OR REPLACE INTO execution_runs (id, parent_run_id, session_id, project_id, agent_id, agent_tier, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(messageId, parentRunId || null, sessionId, projectId, agentId, resolvedTier, 'running')
    } catch (e) {
      console.error('Failed to log execution run in DB:', e)
    }
  }

  // ── 1. Fetch Agent Configuration from DB ──────────────────
  const agentRow = db
    .prepare('SELECT system_prompt, tools FROM agents WHERE id = ?')
    .get(agentId) as { system_prompt: string | null; tools: string | null } | undefined

  // Discover MCP tools only when cache is stale/empty or the prompt has MCP
  // intent. Fresh cache is reused to avoid connect overhead on routine chats.
  try {
    await discoverAndCacheMcpTools({ prompt: currentPrompt })
  } catch (e) {
    console.warn('[AgentPreparer] MCP tool discovery failed:', e)
  }

  const tools = resolveAgentTools({
    agentRowTools: agentRow?.tools || null,
    dbInstance: db,
    prompt: currentPrompt,
    taskType: quotaResolution.taskType
  })

  // ── 1. Build project-aware system prompt ─────────────────
  const { systemPrompt: baseSystemPrompt, projectPath } = buildSystemPrompt(
    projectId,
    providerId,
    sessionId,
    isWorker
      ? 'You are a focused Worker agent performing a single specific subtask. Execute the task efficiently and output the results clearly. Focus only on the requested task. Do not plan, summarize, or decompose further.'
      : agentRow?.system_prompt || undefined
  )
  const focusedRoot = extractFocusedRoot(currentPrompt)
  const useEnglishPrompt = providerId === 'agentrouter'
  const resolvedToolGuidance = buildResolvedToolGuidance({
    toolNames: tools.map((tool) => tool.name),
    useEnglish: useEnglishPrompt,
    taskType: quotaResolution.taskType
  })
  // Phase 13 M3: inject interactive playbook guidance when selected on this chat.
  let playbookGuidance = ''
  if (sessionId && projectId && projectPath) {
    try {
      const chatSession = chatSessionService.getSession(sessionId)
      const playbookId = chatSession?.playbook_id
      if (playbookId) {
        const playbook = playbookService.getById(projectPath, playbookId)
        if (playbook) {
          playbookGuidance = playbookService.buildGuidanceBlock(playbook, useEnglishPrompt)
        }
      }
    } catch (e) {
      console.warn('[AgentPreparer] Failed to load playbook guidance:', e)
    }
  }

  const systemPrompt = focusedRoot
    ? `${baseSystemPrompt}${resolvedToolGuidance}${playbookGuidance}${buildFocusedRootGuidance(focusedRoot, useEnglishPrompt)}`
    : `${baseSystemPrompt}${resolvedToolGuidance}${playbookGuidance}`

  // ── 2. Load history and resolve allowed tools ─────────────
  const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
  const messages: Message[] = isWorker
    ? [{ role: 'user' as const, content: currentPrompt }]
    : await prepareMessagesWithinBudget({
        event: eventEmitter,
        messageId,
        projectId,
        agentId,
        sessionId,
        selectedModel: model,
        systemPrompt,
        history,
        prompt: currentPrompt,
        tools,
        availableModels,
        images: currentImages,
        providerId
      })

  // Strip image parts from all messages if the model doesn't support vision
  if (!isVisionCapable) {
    messages.forEach((msg) => {
      if (msg.contentParts) {
        msg.contentParts = msg.contentParts.filter((part) => part.type === 'text')
        if (msg.contentParts.length === 1 && msg.contentParts[0].type === 'text') {
          msg.content = msg.contentParts[0].text
          delete msg.contentParts
        } else if (msg.contentParts.length === 0) {
          delete msg.contentParts
        }
      }
    })
  }

  if (currentImages && currentImages.length > 0) {
    console.log(
      `[MULTIMODAL_FLOW] AgentRuntime preparing ${currentImages.length} image(s) for LLM payload (Selected Model: "${model}")`
    )
  }

  // ── 3. Save user message after payload is built ──────────
  if (!isWorker && projectId && messageId && sessionId) {
    const dbAttachments = currentImages?.map((img) => ({
      id: Math.random().toString(36).substring(2, 9),
      name: img.fileName || 'Image',
      mimeType: img.mimeType,
      size: 0,
      dataUrl: `data:${img.mimeType};base64,${img.data}`
    }))

    conversationService.saveMessage({
      sessionId,
      projectId,
      agentId,
      role: 'user',
      content: currentPrompt,
      messageId,
      attachments: dbAttachments
    })
  }

  // Phase 13: resolve terminal binding for this chat (renderer override → DB).
  let boundTerminalSessionId: string | undefined
  if (terminalSessionId) {
    boundTerminalSessionId = terminalSessionId
    if (sessionId) {
      try {
        chatSessionService.updateBoundTerminal(sessionId, terminalSessionId)
      } catch (e) {
        console.warn('[AgentPreparer] Failed to persist terminal binding:', e)
      }
    }
  } else if (sessionId) {
    try {
      const chatSession = chatSessionService.getSession(sessionId)
      const stored = chatSession?.bound_terminal_session_id
      if (stored) boundTerminalSessionId = stored
    } catch (e) {
      console.warn('[AgentPreparer] Failed to load terminal binding:', e)
    }
  }

  const context: AgentExecutionContext = {
    event: eventEmitter,
    agentId,
    prompt: currentPrompt,
    selectedModel: model,
    projectId,
    messageId,
    sessionId,
    boundTerminalSessionId,
    maxSteps,
    systemPrompt,
    projectPath: projectPath || '',
    focusedRoot: focusedRoot || undefined,
    useEnglishPrompt,
    providerId,
    parentRunId,
    agentTier: resolvedTier,
    isWorker,
    steps: 0,
    stoppedReason: 'completed',
    fullResponse: '',
    webBudget: {
      rounds: 0,
      seenQueries: new Set<string>(),
      seenUrls: new Set<string>()
    },
    executedToolCalls: [],
    duplicateToolCallCount: 0,
    lastToolResultsForFallback: [],
    searchToolCount: 0,
    maxSearchQuota: quotaResolution.quota,
    reasoningParts: [],
    reasoningChars: 0,
    reasoningSequence: 0,
    totalUsage: { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cacheCreationTokens: 0 },
    messages,
    readRangeHistory: [],
    fullReadHistory: new Set(),
    writeHistory: [],
    locatedTargets: new Map(),
    searchHistory: [],
    toolGovernor: createToolGovernorState(tools.length, quotaResolution.taskType),
    targetCoverage: [],
    availableToolNames: new Set(tools.map((tool) => tool.name)),
    rawResults: new RawResultStore(),
    disableQuotaLimits
  }
  if (quotaResolution.taskType === 'bounded_file_analysis') {
    discoverTargets(context.targetCoverage, explicitFileTargets, 0)
  }

  logAgentRequest(agentId, model, currentPrompt, systemPrompt, tools.length)

  return {
    context,
    tools,
    agentRow
  }
}
