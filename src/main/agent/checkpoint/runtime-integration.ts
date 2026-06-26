import { checkpointManager } from './checkpoint-manager'
import { intentDetector } from './intent-detector'
import { resultInjector } from './result-injector'
import type { ToolExecutionCheckpoint, ExecutedTool, PendingTool } from './types'

export interface CheckpointIntegrationContext {
  conversationId: string
  messageId: string
  userPrompt: string
  currentModel: string
  projectRoot?: string
}

export interface ExecutionState {
  stepIndex: number
  executedTools: ExecutedTool[]
  pendingTools: PendingTool[]
  failedTool?: ExecutedTool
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
}

/**
 * Check if user wants to continue from checkpoint
 * Call this at the START of agent execution
 */
export async function detectAndLoadCheckpoint(
  userPrompt: string,
  conversationId: string
): Promise<{
  shouldContinue: boolean
  checkpoint?: ToolExecutionCheckpoint
  injectedPrompt?: string
}> {
  // Detect intent
  const intent = await intentDetector.detectIntent(userPrompt, conversationId)

  if (!intent.detected || intent.action === 'none') {
    return { shouldContinue: false }
  }

  // Handle discard
  if (intent.action === 'discard' && intent.checkpointId) {
    await checkpointManager.updateCheckpointStatus(intent.checkpointId, 'discarded')
    return { shouldContinue: false }
  }

  // Load checkpoint for continue/retry
  if (intent.checkpointId) {
    const checkpoint = await checkpointManager.loadCheckpoint(intent.checkpointId)

    if (!checkpoint) {
      console.warn(`Checkpoint ${intent.checkpointId} not found`)
      return { shouldContinue: false }
    }

    // Check if stale
    if (checkpoint.status !== 'active') {
      console.warn(`Checkpoint ${intent.checkpointId} is not active (status: ${checkpoint.status})`)
      return { shouldContinue: false }
    }

    // Generate injection context
    const context = resultInjector.generateContext(checkpoint)

    return {
      shouldContinue: true,
      checkpoint,
      injectedPrompt: context.summaryText
    }
  }

  return { shouldContinue: false }
}

/**
 * Inject checkpoint context into system prompt
 * Call this BEFORE sending to LLM
 */
export function injectCheckpointContext(
  systemPrompt: string,
  checkpoint: ToolExecutionCheckpoint
): string {
  const context = resultInjector.generateContext(checkpoint)
  return resultInjector.injectIntoSystemPrompt(systemPrompt, context)
}

/**
 * Save checkpoint when execution fails due to budget/quota
 * Call this in the CATCH block or when quota exceeded
 */
export async function saveExecutionCheckpoint(
  context: CheckpointIntegrationContext,
  state: ExecutionState,
  failureReason: string
): Promise<string> {
  const checkpointId = await checkpointManager.saveCheckpoint({
    conversationId: context.conversationId,
    messageId: context.messageId,
    stepIndex: state.stepIndex,
    createdAt: new Date().toISOString(),
    status: 'active',
    userPrompt: context.userPrompt,
    currentModel: context.currentModel,
    projectRoot: context.projectRoot,
    executedTools: state.executedTools,
    pendingTools: state.pendingTools,
    failedTool: state.failedTool,
    budgetUsed: state.budgetUsed,
    budgetMax: state.budgetMax,
    totalTools: state.executedTools.length + state.pendingTools.length,
    successCount: state.executedTools.filter((t) => t.status === 'success').length,
    failureReason
  })

  console.log(`[Checkpoint] Saved execution state: ${checkpointId}`)
  return checkpointId
}

/**
 * Mark checkpoint as completed when execution succeeds
 */
export async function markCheckpointCompleted(checkpointId: string): Promise<void> {
  await checkpointManager.updateCheckpointStatus(checkpointId, 'completed')
  console.log(`[Checkpoint] Marked as completed: ${checkpointId}`)
}

/**
 * Get remaining budget from checkpoint
 */
export function getRemainingBudget(checkpoint: ToolExecutionCheckpoint) {
  return {
    toolCalls: checkpoint.budgetMax.toolCalls - checkpoint.budgetUsed.toolCalls,
    tokens: checkpoint.budgetMax.tokens - checkpoint.budgetUsed.tokens,
    reads: checkpoint.budgetMax.reads - checkpoint.budgetUsed.reads,
    writes: checkpoint.budgetMax.writes - checkpoint.budgetUsed.writes,
    searches: checkpoint.budgetMax.searches - checkpoint.budgetUsed.searches
  }
}

/**
 * Check if checkpoint has active state
 */
export async function hasActiveCheckpoint(conversationId: string): Promise<boolean> {
  const checkpoint = await checkpointManager.getLatestActiveCheckpoint(conversationId)
  return checkpoint !== null
}

/**
 * Background task: Mark stale checkpoints
 * Run this periodically (e.g., every hour)
 */
export async function cleanupStaleCheckpoints(): Promise<void> {
  const staleCount = await checkpointManager.markStaleCheckpoints()
  if (staleCount > 0) {
    console.log(`[Checkpoint] Marked ${staleCount} checkpoints as stale`)
  }

  const deletedCount = await checkpointManager.cleanupOldCheckpoints(7)
  if (deletedCount > 0) {
    console.log(`[Checkpoint] Cleaned up ${deletedCount} old checkpoints`)
  }
}
