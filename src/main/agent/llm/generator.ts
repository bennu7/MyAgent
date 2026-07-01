import db from '../../db'
import { hostHealthTracker } from '../model'
import { providerGateway } from '../../providers/provider-gateway'
import { isRateLimitError } from '../../providers/rate-limit-utils'
import type { Message } from '../../providers/types'
import { logProviderAPICall, logProviderAPIResponse } from '../../logger'
import { createStreamChunkHandler } from './response-handler'
import { capReasoningText, MAX_REASONING_TOTAL_CHARS } from '../../providers/reasoning-utils'
import { buildSystemPrompt } from '../../services/system-prompt-service'
import { isModelVisionCapable } from '../model'
import type { AgentExecutionContext } from '../runtime'
import { tokenManager } from '../../services/token-manager'
import { trimMessagesToBudget } from '../budget/message-budget'

export interface GenerateWithFallbackOptions {
  context: AgentExecutionContext
  requestMessages: Message[]
  requestTools?: any[]
  abortSignal: AbortSignal
  availableModels: any[]
  agentSystemPromptRaw?: string | null
}

/**
 * Executes an LLM generation call with detailed lifecycle logging and streaming chunk assembly.
 */
async function generateWithLogging(
  context: AgentExecutionContext,
  requestMessages: Message[],
  requestTools: any[] | undefined,
  abortSignal: AbortSignal
): Promise<any> {
  let provider = context.providerId ? providerGateway.getProvider(context.providerId) : null
  if (!provider) {
    provider = providerGateway.getProviderForModel(context.selectedModel)
  }
  if (!provider) {
    throw new Error(`No provider found for model: ${context.selectedModel}`)
  }

  const toolCount = requestTools?.length || 0
  const contentLength = JSON.stringify(requestMessages).length
  logProviderAPICall(provider.id, context.selectedModel, contentLength, toolCount, {
    verbose: process.env.MYAGENT_VERBOSE_API === '1'
  })

  const providerStartedAt = Date.now()
  try {
    const stepIndex = context.steps + 1
    const streamHandler = createStreamChunkHandler(context, context.messageId, stepIndex)

    const providerResponse = await provider.generate({
      model: context.selectedModel,
      system: context.systemPrompt,
      messages: requestMessages,
      tools: requestTools && requestTools.length > 0 ? requestTools : undefined,
      signal: abortSignal,
      onChunk: streamHandler.onChunk
    })

    const hasStreamed = streamHandler.getHasStreamed()
    const finalReasoning = streamHandler.getAccumulatedReasoning()

    if (finalReasoning && hasStreamed) {
      const remaining = MAX_REASONING_TOTAL_CHARS - context.reasoningChars
      const capped = capReasoningText(finalReasoning, remaining)
      context.reasoningParts.push({
        id: streamHandler.getReasoningPartId(),
        step: stepIndex,
        kind: 'provider_reasoning',
        content: capped.content,
        truncated: capped.truncated || undefined
      })
      context.reasoningChars += capped.content.length
    }

    logProviderAPIResponse(
      provider.id,
      context.selectedModel,
      Date.now() - providerStartedAt,
      providerResponse.finishReason,
      {
        verbose: process.env.MYAGENT_VERBOSE_API === '1',
        usage: providerResponse.usage
      }
    )

    if (hasStreamed) {
      ;(providerResponse as any).wasStreamed = true
    }

    hostHealthTracker.recordCall(provider.id, Date.now() - providerStartedAt, true)

    return providerResponse
  } catch (error) {
    logProviderAPIResponse(
      provider.id,
      context.selectedModel,
      Date.now() - providerStartedAt,
      error instanceof Error ? error.message : 'provider_error',
      { verbose: process.env.MYAGENT_VERBOSE_API === '1', isError: true }
    )
    hostHealthTracker.recordCall(provider.id, Date.now() - providerStartedAt, false)
    throw error
  }
}

/**
 * Wraps generateWithLogging with automatic fallback to a secondary model if the primary provider fails/degrades.
 */
export async function generateWithFallback({
  context,
  requestMessages,
  requestTools,
  abortSignal,
  availableModels,
  agentSystemPromptRaw
}: GenerateWithFallbackOptions): Promise<any> {
  try {
    return await generateWithLogging(context, requestMessages, requestTools, abortSignal)
  } catch (error: any) {
    const provider = providerGateway.getProviderForModel(context.selectedModel)
    const providerId = provider?.id || context.providerId

    console.warn(`[AgentRuntime] Provider "${providerId}" call failed:`, error.message || error)

    const isHealthy = hostHealthTracker.isHostHealthy(providerId)
    const isRateLimit = isRateLimitError(error)
    if (!isHealthy || isRateLimit) {
      const fallbackRow = db
        .prepare("SELECT value FROM app_settings WHERE key = 'general-fallback-model'")
        .get() as { value: string } | undefined

      const fallbackModel = fallbackRow?.value || ''
      if (fallbackModel && fallbackModel !== context.selectedModel) {
        const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
        if (fallbackProvider && fallbackProvider.id !== providerId) {
          console.log(
            `[AgentRuntime] Provider "${providerId}" is unhealthy. Triggering fallback to model "${fallbackModel}"...`
          )

          context.selectedModel = fallbackModel
          context.providerId = fallbackProvider.id
          context.useEnglishPrompt = fallbackProvider.id === 'agentrouter'

          const rebuilt = buildSystemPrompt(
            context.projectId,
            fallbackProvider.id,
            context.sessionId,
            agentSystemPromptRaw || undefined
          )
          context.systemPrompt = rebuilt.systemPrompt

          const isFallbackVisionCapable = isModelVisionCapable(fallbackModel, availableModels)
          if (!isFallbackVisionCapable) {
            requestMessages.forEach((msg) => {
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

          // ── ISSUE-041 B: Re-size context to fallback model's limit ──
          const fallbackContextLimit = tokenManager.getModelContextLimit(
            fallbackModel,
            availableModels
          )
          const fallbackBudget = tokenManager.getTokenBudget(fallbackContextLimit)
          const estimatedTokens = tokenManager.estimateRequestTokens({
            system: context.systemPrompt,
            messages: requestMessages,
            tools: requestTools
          })

          if (estimatedTokens > fallbackBudget) {
            console.log(
              `[AgentRuntime] Fallback context re-size: ${estimatedTokens} → ${fallbackBudget} tokens (model: ${fallbackModel})`
            )
            requestMessages = trimMessagesToBudget(
              requestMessages,
              context.systemPrompt,
              requestTools || [],
              fallbackBudget
            )
          }

          context.event.emit('agent:stream', {
            chunk: `\n\n*[System: Connection degraded. Switching to fallback model "${fallbackModel}"...]*\n\n`,
            messageId: context.messageId,
            sessionId: context.sessionId
          })

          return await generateWithLogging(context, requestMessages, requestTools, abortSignal)
        }
      }
    }
    throw error
  }
}
