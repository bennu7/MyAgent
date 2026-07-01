import db from '../db'
import { providerGateway } from '../providers/provider-gateway'
import type { Message } from '../providers/types'
import { logAgentError } from '../logger'

// Sub-modules imported from reorganized subfolders
import {
  agentSessionManager,
  ElectronAgentEventEmitter,
  type AgentEventEmitter,
  resolveExecutionModel,
  triggerCompletionNotification,
  prepareAgentExecutionContext,
  finalizeAgentExecution
} from './runtime'
import { executeSingleAgentStep } from './execution'
import { runMultiAgentPipelineIfEnabled } from './multi-agent'
import { generateWithFallback as generateWithFallbackLLM, loadAvailableModels } from './llm'
import { evaluateCapabilityPreflight } from './governor'
import { detectContinueIntent } from './checkpoint'

/**
 * Orchestrator class managing the agentic loop execution run.
 * Delegates session tracking, tool execution dispatching, and streaming responses
 * to smaller, specialized sub-modules.
 */
class AgentRuntime {
  /**
   * Main orchestrator loop to execute the agent run.
   *
   * @param event Electron IPC event to communicate with the frontend.
   * @param params Execution parameters.
   * @returns Success status, final text response, and token usage summary.
   */
  async execute(
    event: AgentEventEmitter | any,
    {
      agentId,
      prompt,
      model,
      projectId,
      messageId,
      sessionId,
      maxSteps: maxStepsInput,
      parentRunId,
      agentTier,
      isWorker = false,
      images
    }: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      messageId: string
      sessionId?: string
      maxSteps?: number
      parentRunId?: string
      agentTier?: string
      isWorker?: boolean
      images?: Array<{ mimeType: string; data: string; fileName?: string }>
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const executionStartTime = Date.now()
    console.log(
      `Executing agent ${agentId} with model: ${model || 'default'} for session: ${sessionId}`
    )

    const eventEmitter =
      event && typeof event.emit === 'function' ? event : new ElectronAgentEventEmitter(event)

    const abortController = new AbortController()
    agentSessionManager.register(messageId, abortController, parentRunId)

    const runId = messageId
    let context: any = null

    try {
      const selectedModel = resolveExecutionModel({
        model,
        prompt,
        maxStepsInput,
        dbInstance: db,
        isWorker
      })

      const provider = providerGateway.getProviderForModel(selectedModel)
      if (!provider) {
        throw new Error(`No provider found for model: ${selectedModel}`)
      }

      const cleanModel =
        typeof providerGateway.cleanModelId === 'function'
          ? providerGateway.cleanModelId(selectedModel)
          : selectedModel

      // ── 0. Load models ─────────
      const availableModels = await loadAvailableModels()

      // ── 0.0 Phase 2A Orchestrator-Worker Sequential Pipeline ──
      const multiAgentResult = await runMultiAgentPipelineIfEnabled({
        prompt,
        projectId,
        sessionId,
        messageId,
        selectedModel: cleanModel,
        agentId,
        agentTier,
        images,
        availableModels,
        eventEmitter,
        providerId: provider.id,
        parentRunId,
        maxStepsInput,
        isWorker
      })
      if (multiAgentResult) {
        return multiAgentResult
      }

      // ── 0.05 Phase 6A: Checkpoint Continuation Detection ──
      console.log('[AgentRuntime] continue intent lookup', {
        prompt,
        sessionId,
        messageId,
        effectiveConversationId: sessionId || messageId,
        projectId
      })
      const continueIntent = await detectContinueIntent(
        prompt,
        sessionId || messageId,
        projectId,
        messageId
      )

      if (continueIntent.detected && continueIntent.checkpointId) {
        eventEmitter.emit('agent:checkpoint', {
          type: 'detected',
          checkpointId: continueIntent.checkpointId,
          action: continueIntent.action
        })
      }

      // ── 0.1 Prepare context, tools, and configurations ────────
      const prepResult = await prepareAgentExecutionContext({
        agentId,
        prompt,
        model: cleanModel,
        projectId,
        messageId,
        sessionId,
        maxStepsInput,
        parentRunId,
        agentTier,
        isWorker,
        images,
        eventEmitter,
        abortSignal: abortController.signal,
        availableModels,
        providerId: provider.id
      })
      context = prepResult.context
      const tools = prepResult.tools
      const agentRow = prepResult.agentRow

      // ── 0.15 Phase 6A: Inject Checkpoint Context if resuming ──
      if (
        continueIntent.detected &&
        continueIntent.checkpointId &&
        continueIntent.action === 'continue'
      ) {
        try {
          const { checkpointManager, injectCheckpointIntoContext } = await import('./checkpoint')
          const checkpoint = await checkpointManager.loadCheckpoint(continueIntent.checkpointId)
          if (checkpoint && checkpoint.status === 'active') {
            injectCheckpointIntoContext(context, checkpoint)
            // Mark checkpoint as completed/consumed
            await checkpointManager.updateCheckpointStatus(checkpoint.id, 'completed')
          }
        } catch (checkpointErr) {
          console.error('Failed to load or inject checkpoint:', checkpointErr)
        }
      }

      const capabilityPreflight = evaluateCapabilityPreflight({
        taskType: context.toolGovernor.taskType,
        tools
      })
      if (!capabilityPreflight.allowed) {
        throw new Error(`Agent capability preflight failed: ${capabilityPreflight.reason}`)
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const generateWithFallback = async (
        requestMessages: Message[],
        requestTools?: typeof tools
      ) => {
        return generateWithFallbackLLM({
          context,
          requestMessages,
          requestTools,
          abortSignal: abortController.signal,
          availableModels,
          agentSystemPromptRaw: agentRow?.system_prompt
        })
      }

      let response = await generateWithFallback(context.messages, tools)
      let responseAddedToMessages = false
      let forcedFinalSynthesis = false
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      context.totalUsage.inputTokens = response.usage?.inputTokens || 0
      context.totalUsage.outputTokens = response.usage?.outputTokens || 0
      context.totalUsage.cachedReadTokens = response.usage?.cachedReadTokens || 0
      context.totalUsage.cacheCreationTokens = response.usage?.cacheCreationTokens || 0

      const toolCallsToSave: any[] = []

      while (response.toolCalls && response.toolCalls.length > 0) {
        const stepResult = await executeSingleAgentStep({
          context,
          response,
          tools,
          availableModels,
          maxSteps: context.maxSteps,
          generateWithFallback
        })

        toolCallsToSave.push(...stepResult.toolCallsToSave)
        response = stepResult.response
        forcedFinalSynthesis = stepResult.forcedFinalSynthesis || forcedFinalSynthesis
        responseAddedToMessages = stepResult.responseAddedToMessages || responseAddedToMessages

        if (stepResult.shouldBreak) {
          break
        }
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      return await finalizeAgentExecution({
        context,
        response,
        tools,
        availableModels,
        generateWithFallback,
        toolCallsToSave,
        forcedFinalSynthesis,
        responseAddedToMessages,
        executionStartTime,
        runId,
        projectId,
        sessionId,
        agentId,
        isWorker
      })
    } catch (error: unknown) {
      if (projectId && sessionId) {
        try {
          db.prepare('UPDATE execution_runs SET status = ? WHERE id = ?').run('failed', runId)
        } catch (e) {
          console.error('Failed to update execution run status to failed:', e)
        }
      }

      // Check if it is a rate limit error
      let isRateLimit = false
      let retryAfterMs = 30000 // 30s default
      try {
        const { isRateLimitError } = await import('../providers/rate-limit-utils')
        if (isRateLimitError(error)) {
          isRateLimit = true
          if (error && typeof error === 'object' && 'retryAfterMs' in error) {
            // Preserve the provider-hinted retry interval when it is a
            // non-negative finite number — including `0` (retry immediately)
            // — and fall back to the 30s default otherwise. The previous
            // `Number(x) || 30000` form collapsed any falsy value (notably
            // `0` and `NaN` from `undefined`) onto the default, which a
            // genuine `??` would not catch because `Number(undefined)` is
            // `NaN`, not `undefined`.
            const parsed = Number((error as any).retryAfterMs)
            if (Number.isFinite(parsed) && parsed >= 0) {
              retryAfterMs = parsed
            }
          }
        }
      } catch (checkErr) {
        console.error('Failed to check rate limit error status:', checkErr)
      }

      // Phase 6A: Save execution state as active checkpoint on cancellation or failure
      let savedCheckpointId: string | null = null
      if (context) {
        try {
          const { saveCheckpointFromContext } = await import('./checkpoint')
          const reason = isRateLimit
            ? 'rate_limited'
            : error instanceof Error
              ? error.message
              : String(error)
          savedCheckpointId = await saveCheckpointFromContext(context, reason)
        } catch (checkpointErr) {
          console.error('Failed to save checkpoint on execution error:', checkpointErr)
        }
      }

      if (isRateLimit && context) {
        try {
          const lastMsg = context.messages[context.messages.length - 1]
          const pendingCount = lastMsg && lastMsg.toolCalls ? lastMsg.toolCalls.length : 0
          eventEmitter.emit('agent:rate-limited', {
            messageId,
            sessionId,
            model: context.selectedModel,
            provider: context.providerId,
            retryAfterMs,
            checkpointId: savedCheckpointId || undefined,
            toolsCompleted: context.executedToolCalls.length,
            toolsPending: pendingCount
          })
        } catch (emitErr) {
          console.error('Failed to emit agent:rate-limited event:', emitErr)
        }
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      console.error('Agent execution error:', error)
      const executionDuration = Date.now() - executionStartTime
      logAgentError(agentId, error as Error, {
        prompt: prompt.substring(0, 100),
        model,
        projectId,
        durationMs: executionDuration
      })
      triggerCompletionNotification(sessionId, false, isWorker)
      throw error
    } finally {
      agentSessionManager.remove(messageId)
    }
  }

  /**
   * Spawns an isolated background worker execution run.
   */
  async executeWorker(
    event: AgentEventEmitter,
    params: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      sessionId?: string
      parentRunId?: string
      maxSteps?: number
      agentTier?: string
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const { randomUUID } = await import('crypto')
    return this.execute(event, {
      ...params,
      messageId: randomUUID(),
      isWorker: true
    })
  }

  /**
   * Stop/cancel an active execution by messageId.
   */
  stop(messageId: string): boolean {
    return agentSessionManager.cancel(messageId)
  }
}

export const agentRuntime = new AgentRuntime()
export default agentRuntime
