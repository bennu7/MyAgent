import db from '../db'
import { conversationService } from '../services/conversation-service'
import { tokenManager } from '../services/token-manager'
import { toolRegistry } from '../tools/tool-registry'
import { providerGateway } from '../providers/provider-gateway'
import type { Message } from '../providers/types'
import {
  logAgentRequest,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logProviderAPICall,
  logProviderAPIResponse
} from '../logger'
import { buildSystemPrompt } from '../services/system-prompt-service'
import { resolveSearchReadQuota } from './search-read-quota'
import { trimMessagesToBudget } from './message-budget'

// Import modular web budget helpers
import { isWebToolName, dedupeToolCallsInResponse } from './web-budget'

// Import agent helpers
import {
  resolveMaxAgentSteps,
  buildMaxStepsWrapUpMessage,
  buildWebLimitWrapUpMessage,
  buildWebSynthesisWrapUpMessage,
  buildDuplicateLoopWrapUpMessage,
  buildEmptyResponseFallback
} from './agent-helpers'

// Import history and message helpers
import { loadAvailableModels, prepareMessagesWithinBudget } from './message-helpers'

// Import summarizer helpers
import { buildWebResearchFallbackAnswer } from './summarizer'

// Refactored sub-modules
import { agentSessionManager } from './agent-session'
import type { AgentExecutionContext } from './agent-executor-context'
import { dispatchToolCalls } from './agent-tool-dispatch'
import {
  emitReasoningPart,
  streamFinalResponse,
  saveAssistantRunAndEmitEnd
} from './agent-response-handler'

const WEB_RESEARCH_ROUND_LIMIT = 2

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

    const abortController = new AbortController()
    agentSessionManager.register(messageId, abortController)

    try {
      const selectedModel = model
      const provider = providerGateway.getProviderForModel(selectedModel)
      if (!provider) {
        throw new Error(`No provider found for model: ${selectedModel}`)
      }

      // ── 1. Build project-aware system prompt ─────────────────
      const { systemPrompt, projectPath } = buildSystemPrompt(projectId, provider.id, sessionId)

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
      const messages: Message[] = await prepareMessagesWithinBudget({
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
        conversationService.saveMessage({
          sessionId,
          projectId,
          agentId,
          role: 'user',
          content: prompt,
          messageId
        })
      }

      // ── 5. Agentic loop ──────────────────────────────────────
      const maxSteps = resolveMaxAgentSteps(maxStepsInput)
      const useEnglishPrompt = provider.id === 'agentrouter'
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps,
        model: selectedModel
      })

      // Construct shared execution context (Parameter Object Pattern)
      const context: AgentExecutionContext = {
        event,
        agentId,
        prompt,
        selectedModel,
        projectId,
        messageId,
        sessionId,
        maxSteps,
        systemPrompt,
        projectPath: projectPath || '',
        useEnglishPrompt,
        providerId: provider.id,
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
        totalUsage: { inputTokens: 0, outputTokens: 0 },
        messages
      }

      console.log(
        `[AgentRuntime] Quota Resolved: taskType=${quotaResolution.taskType}, quota=${quotaResolution.quota}, hardCap=${quotaResolution.hardCap}, maxSteps=${maxSteps}, reason="${quotaResolution.reason}"`
      )

      logAgentRequest(agentId, selectedModel, prompt, systemPrompt, toolRegistry.list().length)
      if (agentSessionManager.isCancelled(messageId)) {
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
            tools: requestTools && requestTools.length > 0 ? requestTools : undefined,
            signal: abortController.signal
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

      let response = await generateWithLogging(context.messages, tools)
      let responseAddedToMessages = false
      let forcedFinalSynthesis = false
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      context.totalUsage.inputTokens = response.usage?.inputTokens || 0
      context.totalUsage.outputTokens = response.usage?.outputTokens || 0

      const toolCallsToSave: any[] = []

      while (response.toolCalls && response.toolCalls.length > 0) {
        // Check if execution was cancelled
        if (agentSessionManager.isCancelled(messageId)) {
          console.log(`Agent execution cancelled at step ${context.steps}`)
          throw new Error('Agent execution cancelled by user')
        }

        if (context.steps >= maxSteps) {
          context.stoppedReason = 'max_steps'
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

        const currentToolCalls = response.toolCalls ?? executableToolCalls
        const hasWebToolCall = currentToolCalls.some((tc) => isWebToolName(tc.name))
        if (hasWebToolCall) {
          if (context.webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
            context.stoppedReason = 'web_limit'
            break
          }
          context.webBudget.rounds += 1
        }

        // Preserve provider continuation metadata only when the corresponding
        // tool calls will actually execute and receive tool results.
        context.messages.push({
          role: 'assistant',
          content: response.text,
          toolCalls: response.toolCalls,
          providerReasoning: response.providerReasoning
        })
        responseAddedToMessages = true

        emitReasoningPart(
          context,
          response.reasoning,
          response.reasoningKind ?? 'provider_reasoning',
          context.steps + 1
        )
        emitReasoningPart(context, response.text, 'assistant_narration', context.steps + 1)

        // Execute tools via delegated dispatch module
        const {
          toolResults,
          toolCallsToSave: stepToolCalls,
          forceWebSynthesis,
          forcedSynthesisByWebResearch,
          forceFinalSynthesis
        } = await dispatchToolCalls(context, currentToolCalls)

        toolCallsToSave.push(...stepToolCalls)

        // Add tool results to history
        context.messages.push({
          role: 'tool',
          content: JSON.stringify(toolResults),
          toolResults
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        context.messages = trimMessagesToBudget(
          context.messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (forceFinalSynthesis) {
          context.steps++
          forcedFinalSynthesis = true
          context.stoppedReason = 'duplicate_loop'
          break
        }

        if (forceWebSynthesis) {
          context.steps++
          forcedFinalSynthesis = true
          if (!forcedSynthesisByWebResearch) {
            context.stoppedReason = 'web_limit'
          }
          break
        }

        // Continue conversation
        if (agentSessionManager.isCancelled(messageId)) {
          console.log(`Agent execution cancelled before model generate`)
          throw new Error('Agent execution cancelled by user')
        }
        response = await generateWithLogging(context.messages, tools)
        responseAddedToMessages = false
        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        context.totalUsage.inputTokens += response.usage?.inputTokens || 0
        context.totalUsage.outputTokens += response.usage?.outputTokens || 0

        const textLength = response.text.length
        const callCount = response.toolCalls?.length || 0
        logAIResponse(
          agentId,
          context.steps + 1,
          callCount > 0 ? 'mixed' : 'text',
          textLength,
          callCount
        )

        context.steps++
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const needsFinalSynthesis =
        forcedFinalSynthesis ||
        context.stoppedReason === 'max_steps' ||
        context.stoppedReason === 'web_limit' ||
        context.stoppedReason === 'duplicate_loop' ||
        (Boolean(response.toolCalls?.length) && !response.text?.trim())

      if (needsFinalSynthesis) {
        if (response.toolCalls?.length && !responseAddedToMessages) {
          context.messages.push({
            role: 'assistant',
            content: response.text
          })
        }

        context.messages.push({
          role: 'user',
          content:
            context.stoppedReason === 'duplicate_loop'
              ? buildDuplicateLoopWrapUpMessage({ useEnglish: useEnglishPrompt })
              : context.stoppedReason === 'web_limit'
                ? buildWebLimitWrapUpMessage({ useEnglish: useEnglishPrompt })
                : Boolean(
                      context.lastToolResultsForFallback.find(
                        (entry) => entry.name === 'webResearch'
                      )
                    )
                  ? buildWebSynthesisWrapUpMessage({ useEnglish: useEnglishPrompt })
                  : buildMaxStepsWrapUpMessage({ useEnglish: useEnglishPrompt, maxSteps })
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        context.messages = trimMessagesToBudget(
          context.messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        const finalResponse = await generateWithLogging(context.messages, undefined)
        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        context.totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
        context.totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
        response = finalResponse
        responseAddedToMessages = false
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      context.fullResponse =
        response.text?.trim() ||
        buildEmptyResponseFallback({
          stoppedReason: context.stoppedReason,
          steps: context.steps,
          maxSteps
        })
      if (!response.text?.trim()) {
        const fallbackFromResearch = buildWebResearchFallbackAnswer({
          toolResults: context.lastToolResultsForFallback,
          useEnglish: useEnglishPrompt
        })
        if (fallbackFromResearch) {
          context.fullResponse = fallbackFromResearch
        }
      }
      if (context.stoppedReason === 'max_steps') {
        context.fullResponse += `\n\n---\n*Reached maximum tool steps (${context.steps}/${maxSteps}).*`
      }

      emitReasoningPart(
        context,
        response.reasoning,
        response.reasoningKind ?? 'provider_reasoning',
        context.steps + 1
      )
      const executionDuration = Date.now() - executionStartTime

      // ── 6. Stream response via delegated helper ──────────────
      await streamFinalResponse(context)

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      // ── 7. Atomically save assistant response and tool calls ──
      saveAssistantRunAndEmitEnd(context, executionDuration, toolCallsToSave)

      logAgentCompletion(agentId, context.steps, context.fullResponse.length, executionDuration)

      return { success: true, response: context.fullResponse, usage: context.totalUsage }
    } catch (error: unknown) {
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
      throw error
    } finally {
      agentSessionManager.remove(messageId)
    }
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
