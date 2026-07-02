import { checkpointManager } from './checkpoint-manager'
import { intentDetector } from './intent-detector'
import { resultInjector } from './result-injector'
import type { ToolExecutionCheckpoint, ExecutedTool, PendingTool } from './types'
import type { AgentExecutionContext } from '../runtime/context'
import type { Message } from '../../providers/types'
import { MAX_TOTAL_TOOL_CALLS_BY_TASK } from '../runtime/model-routing'
import { compactToolResult } from '../compaction/compact-tool-result'

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(',')}}`
  }

  return JSON.stringify(value)
}

/**
 * Builds a stable fingerprint for replayed checkpoint tool calls.
 *
 * Resume prompts can cause the model to request an already completed tool with a
 * new call id. Matching by tool name and normalized args prevents duplicate side
 * effects while still allowing genuinely different follow-up calls to run.
 */
export function getToolCallFingerprint(tool: {
  name: string
  args: Record<string, unknown>
}): string {
  return `${tool.name}:${stableStringify(tool.args || {})}`
}

/**
 * Detect if user wants to continue from checkpoint
 * Returns checkpoint ID if detected
 */
export async function detectContinueIntent(
  userMessage: string,
  conversationId: string,
  projectId?: string,
  messageId?: string
): Promise<{
  detected: boolean
  checkpointId?: string
  action: 'continue' | 'retry' | 'discard' | 'none'
}> {
  console.log('[CheckpointIntegration] detectContinueIntent', {
    userMessage,
    conversationId,
    projectId,
    messageId
  })
  const intent = await intentDetector.detectIntent(userMessage, conversationId, messageId)

  if (intent.action === 'discard' && intent.checkpointId) {
    await checkpointManager.updateCheckpointStatus(intent.checkpointId, 'discarded')
  }

  return {
    detected: intent.detected,
    checkpointId: intent.checkpointId,
    action: intent.action
  }
}

/**
 * Load checkpoint and prepare injection context
 * Returns modified system prompt with checkpoint context
 */
export async function loadAndInjectCheckpoint(
  checkpointId: string,
  systemPrompt: string
): Promise<{
  success: boolean
  modifiedPrompt?: string
  checkpoint?: ToolExecutionCheckpoint
  remainingBudget?: {
    toolCalls: number
    tokens: number
    reads: number
    writes: number
  }
}> {
  const checkpoint = await checkpointManager.loadCheckpoint(checkpointId)

  if (!checkpoint) {
    console.warn(`[Checkpoint] Not found: ${checkpointId}`)
    return { success: false }
  }

  if (checkpoint.status !== 'active') {
    console.warn(`[Checkpoint] Not active: ${checkpointId} (status: ${checkpoint.status})`)
    return { success: false }
  }

  // Inject context into system prompt using generateContext
  const injectionContext = resultInjector.generateContext(checkpoint)
  const modifiedPrompt = resultInjector.injectIntoSystemPrompt(systemPrompt, injectionContext)

  // Calculate remaining budget
  const remainingBudget = {
    toolCalls: checkpoint.budgetMax.toolCalls - checkpoint.budgetUsed.toolCalls,
    tokens: checkpoint.budgetMax.tokens - checkpoint.budgetUsed.tokens,
    reads: checkpoint.budgetMax.reads - checkpoint.budgetUsed.reads,
    writes: checkpoint.budgetMax.writes - checkpoint.budgetUsed.writes
  }

  console.log(`[Checkpoint] Loaded: ${checkpointId}`)
  console.log(`[Checkpoint] Remaining budget: ${remainingBudget.toolCalls} tool calls`)

  return {
    success: true,
    modifiedPrompt,
    checkpoint,
    remainingBudget
  }
}

/**
 * Save checkpoint when execution fails
 */
export async function saveCheckpointOnFailure(params: {
  conversationId: string
  messageId: string
  userPrompt: string
  currentModel: string
  projectRoot?: string
  stepIndex: number
  executedTools: Array<{
    id: string
    name: string
    args: Record<string, unknown>
    result: unknown
    status: 'success' | 'failed' | 'skipped'
    duration: number
    timestamp: string
    error?: string
  }>
  pendingTools: Array<{
    id: string
    name: string
    args: Record<string, unknown>
  }>
  failedTool?: {
    id: string
    name: string
    args: Record<string, unknown>
    error: string
  }
  budgetUsed: {
    toolCalls: number
    tokens: number
    reads: number
    writes: number
    searches: number
  }
  budgetMax: {
    toolCalls: number
    tokens: number
    reads: number
    writes: number
    searches: number
  }
  failureReason: string
}): Promise<string> {
  const effectiveConversationId = params.conversationId || params.messageId

  const checkpointId = await checkpointManager.saveCheckpoint({
    conversationId: effectiveConversationId,
    messageId: params.messageId,
    stepIndex: params.stepIndex,
    createdAt: new Date().toISOString(),
    status: 'active',
    userPrompt: params.userPrompt,
    currentModel: params.currentModel,
    projectRoot: params.projectRoot,
    executedTools: params.executedTools,
    pendingTools: params.pendingTools,
    failedTool: params.failedTool
      ? {
          id: params.failedTool.id,
          name: params.failedTool.name,
          args: params.failedTool.args,
          result: null,
          status: 'failed',
          duration: 0,
          timestamp: new Date().toISOString(),
          error: params.failedTool.error
        }
      : undefined,
    budgetUsed: params.budgetUsed,
    budgetMax: params.budgetMax,
    totalTools: params.executedTools.length + params.pendingTools.length,
    successCount: params.executedTools.filter((t) => t.status === 'success').length,
    failureReason: params.failureReason
  })

  console.log(`[Checkpoint] Saved: ${checkpointId}`)
  console.log(
    `[Checkpoint] State: ${params.executedTools.length} executed, ${params.pendingTools.length} pending`
  )

  return checkpointId
}

/**
 * Check if conversation has active checkpoint
 */
export async function hasActiveCheckpoint(conversationId: string): Promise<{
  hasCheckpoint: boolean
  checkpointId?: string
  summary?: string
}> {
  const checkpoint = await checkpointManager.getLatestActiveCheckpoint(conversationId)

  if (!checkpoint) {
    return { hasCheckpoint: false }
  }

  const summary = `${checkpoint.successCount}/${checkpoint.totalTools} tools completed (${Math.round((checkpoint.budgetUsed.toolCalls / checkpoint.budgetMax.toolCalls) * 100)}% budget used)`

  return {
    hasCheckpoint: true,
    checkpointId: checkpoint.id,
    summary
  }
}

/**
 * Inject checkpoint context (messages, system prompt, and budgets) into the execution context
 */
export function injectCheckpointIntoContext(
  context: AgentExecutionContext,
  checkpoint: ToolExecutionCheckpoint
): void {
  // 1. Inject into System Prompt
  const injectionContext = resultInjector.generateContext(checkpoint)
  context.systemPrompt = resultInjector.injectIntoSystemPrompt(
    context.systemPrompt,
    injectionContext
  )

  context.resumedCheckpointId = checkpoint.id
  context.resumedExecutedToolFingerprints = new Set(
    (checkpoint.executedTools || [])
      .filter((tool) => tool.status === 'success')
      .map((tool) => getToolCallFingerprint({ name: tool.name, args: tool.args }))
  )

  // 2. Inject executed tools into messages (Assistant tool calls + Tool results)
  if (checkpoint.executedTools && checkpoint.executedTools.length > 0) {
    const assistantMessage: Message = {
      role: 'assistant',
      content: `[System: Resuming checkpoint ${checkpoint.id}. Replaying successful tools.]`,
      toolCalls: checkpoint.executedTools.map((t) => ({
        id: t.id,
        name: t.name,
        args: t.args
      }))
    }

    const toolMessage: Message = {
      role: 'tool',
      content: JSON.stringify(
        checkpoint.executedTools.map((t) => {
          const compResult = compactToolResult(t.name, t.result, t.args || {})
          return {
            callId: t.id,
            name: t.name,
            result: compResult.compact
          }
        })
      ),
      toolResults: checkpoint.executedTools.map((t) => {
        const compResult = compactToolResult(t.name, t.result, t.args || {})
        return {
          callId: t.id,
          name: t.name,
          result: compResult.compact as any
        }
      })
    }

    // Inject before the last user message
    if (context.messages.length > 0) {
      const lastUserMsg = context.messages[context.messages.length - 1]
      context.messages = [
        ...context.messages.slice(0, -1),
        assistantMessage,
        toolMessage,
        lastUserMsg
      ]
    } else {
      context.messages = [assistantMessage, toolMessage]
    }
  }

  // 3. Adjust Budgets
  context.steps = checkpoint.stepIndex
  context.searchToolCount = checkpoint.budgetUsed.reads

  // Set remaining max steps and search quota
  const remainingBudget = {
    toolCalls: checkpoint.budgetMax.toolCalls - checkpoint.budgetUsed.toolCalls,
    tokens: checkpoint.budgetMax.tokens - checkpoint.budgetUsed.tokens,
    reads: checkpoint.budgetMax.reads - checkpoint.budgetUsed.reads,
    writes: checkpoint.budgetMax.writes - checkpoint.budgetUsed.writes
  }
  context.maxSearchQuota = context.disableQuotaLimits ? 9999 : Math.max(1, remainingBudget.reads)

  console.log(
    `[Checkpoint] Successfully injected checkpoint ${checkpoint.id} into execution context.`
  )
}

/**
 * Automatically saves checkpoint from the active execution context
 */
export async function saveCheckpointFromContext(
  context: AgentExecutionContext,
  failureReason: string
): Promise<string | null> {
  // 1. Get the list of tool calls requested by the assistant in the last turn
  const lastAssistantMsg = [...context.messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0)

  if (!lastAssistantMsg || !lastAssistantMsg.toolCalls || lastAssistantMsg.toolCalls.length === 0) {
    console.log('[Checkpoint] No active tool calls found to save checkpoint.')
    return null
  }

  // 2. Retrieve tool results from the last tool message
  // Verify if the last tool message corresponds to the current assistant message (appears after it)
  const assistantMsgIndex = context.messages.lastIndexOf(lastAssistantMsg)
  const toolMsgIndex = context.messages.findIndex(
    (m, idx) => idx > assistantMsgIndex && m.role === 'tool'
  )

  let toolResults: any[] = []
  if (toolMsgIndex !== -1) {
    const lastToolMsg = context.messages[toolMsgIndex]
    toolResults = lastToolMsg?.toolResults || []
  } else {
    // Interrupt/cancellation path: reconstruct results from rawResults
    for (const tc of lastAssistantMsg.toolCalls) {
      if (
        context.rawResults &&
        typeof context.rawResults.has === 'function' &&
        context.rawResults.has(tc.id)
      ) {
        const rawEntry = context.rawResults.get(tc.id)
        if (rawEntry) {
          const rawResult = rawEntry.raw as any
          const isSkipped =
            rawResult &&
            typeof rawResult === 'object' &&
            'skipped' in rawResult &&
            Boolean(rawResult.skipped)
          const isError =
            rawResult &&
            typeof rawResult === 'object' &&
            (Boolean(rawResult.error) || rawResult.success === false || rawResult.timedOut === true)
          const errorMsg = isError
            ? typeof rawResult.error === 'string'
              ? rawResult.error
              : 'Tool execution failed'
            : undefined

          toolResults.push({
            callId: tc.id,
            name: tc.name,
            result: rawResult,
            error: errorMsg,
            skipped: isSkipped,
            durationMs: 0
          })
        }
      }
    }
  }

  // 3. Map tool calls to executedTools and pendingTools
  const executedTools: ExecutedTool[] = []
  const pendingTools: PendingTool[] = []
  let failedTool: ExecutedTool | undefined

  for (const tc of lastAssistantMsg.toolCalls) {
    const match = toolResults.find((r) => r.callId === tc.id) as any
    if (match) {
      const toolStatus = match.error ? 'failed' : match.skipped ? 'skipped' : 'success'
      const execEntry: ExecutedTool = {
        id: tc.id,
        name: tc.name,
        args: tc.args as Record<string, unknown>,
        result: match.result,
        status: toolStatus,
        duration: match.durationMs || 0,
        timestamp: new Date().toISOString(),
        error: match.error
      }
      executedTools.push(execEntry)
      if (toolStatus === 'failed') {
        failedTool = execEntry
      }
    } else {
      pendingTools.push({
        id: tc.id,
        name: tc.name,
        args: tc.args as Record<string, unknown>
      })
    }
  }

  // We only skip checkpoint if there are absolutely no executed tools AND no pending tools
  if (executedTools.length === 0 && pendingTools.length === 0 && !failedTool) {
    console.log('[Checkpoint] No tools executed or pending. Checkpoint not required.')
    return null
  }

  // 4. Calculate used and maximum budgets
  const budgetUsed = {
    toolCalls: context.executedToolCalls.length,
    tokens: context.totalUsage.inputTokens + context.totalUsage.outputTokens,
    reads: context.searchToolCount,
    writes: context.executedToolCalls.filter((t) =>
      ['patchFile', 'createFile', 'editFile', 'createFolder'].includes(t.name)
    ).length,
    searches: context.searchToolCount
  }

  const budgetMax = {
    toolCalls: MAX_TOTAL_TOOL_CALLS_BY_TASK[context.toolGovernor.taskType] || 20,
    tokens: 200000,
    reads: context.maxSearchQuota,
    writes: MAX_TOTAL_TOOL_CALLS_BY_TASK[context.toolGovernor.taskType] || 20,
    searches: context.maxSearchQuota
  }

  const effectiveConversationId = context.sessionId || context.messageId

  const checkpointId = await checkpointManager.saveCheckpoint({
    conversationId: effectiveConversationId,
    messageId: context.messageId,
    stepIndex: context.steps,
    createdAt: new Date().toISOString(),
    status: 'active',
    userPrompt: context.prompt,
    currentModel: context.selectedModel,
    projectRoot: context.projectPath,
    resumedFromCheckpointId: context.resumedCheckpointId,
    executedTools,
    pendingTools,
    failedTool,
    budgetUsed,
    budgetMax,
    totalTools: lastAssistantMsg.toolCalls.length,
    successCount: executedTools.filter((t) => t.status === 'success').length,
    failureReason
  })

  console.log(
    `[Checkpoint] Saved checkpoint ${checkpointId} on failure/interrupt: ${failureReason}`
  )
  return checkpointId
}
