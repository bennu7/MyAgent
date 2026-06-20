import db from '../db'
import { providerGateway } from '../providers/provider-gateway'
import type { Message } from '../providers/types'
import { logAgentError } from '../logger'

// Import history and message helpers
import { loadAvailableModels } from './message-helpers'

// Refactored sub-modules
import { agentSessionManager } from './agent-session'
import { ElectronAgentEventEmitter, type AgentEventEmitter } from './agent-executor-context'

// Modularized helper sub-modules
import { executeSingleAgentStep } from './agent-step-executor'
import { resolveExecutionModel, triggerCompletionNotification } from './agent-runtime-helpers'
import { runMultiAgentPipelineIfEnabled } from './multi-agent-executor'
import { generateWithFallback as generateWithFallbackLLM } from './agent-llm-generator'
import { prepareAgentExecutionContext } from './agent-runtime-preparer'
import { finalizeAgentExecution } from './agent-runtime-finalizer'
import { evaluateCapabilityPreflight } from './tool-capability'

// Helpers moved to './agent-runtime-helpers'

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

      // ── 0. Load models ─────────
      const availableModels = await loadAvailableModels()

      // ── 0.0 Phase 2A Orchestrator-Worker Sequential Pipeline ──
      const multiAgentResult = await runMultiAgentPipelineIfEnabled({
        prompt,
        projectId,
        sessionId,
        messageId,
        selectedModel,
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

      // ── 0.1 Prepare context, tools, and configurations ────────
      const { context, tools, agentRow } = await prepareAgentExecutionContext({
        agentId,
        prompt,
        model: selectedModel,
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
