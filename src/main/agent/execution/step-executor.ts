import { agentSessionManager } from '../runtime'
import { isWebToolName, dedupeToolCallsInResponse } from '../budget'
import { emitReasoningPart } from '../llm'
import { dispatchToolCalls } from './tool-dispatch'
import { tokenManager } from '../../services/token-manager'
import { trimMessagesToBudget } from '../budget'
import { logAIResponse } from '../../logger'
import type { AgentExecutionContext } from '../runtime'
import { getToolCallFingerprint } from '../checkpoint'

const WEB_RESEARCH_ROUND_LIMIT = 2

interface ExecuteStepOptions {
  context: AgentExecutionContext
  response: any
  tools: any[]
  availableModels: any[]
  maxSteps: number
  generateWithFallback: (messages: any[], tools?: any[]) => Promise<any>
}

interface ExecuteStepResult {
  response: any
  toolCallsToSave: any[]
  forcedFinalSynthesis: boolean
  responseAddedToMessages: boolean
  shouldBreak: boolean
}

/**
 * Executes a single step in the agentic tool-execution loop.
 * Resolves tool calls, manages context memory trim, and fetches the next AI response.
 */
export async function executeSingleAgentStep({
  context,
  response,
  tools,
  availableModels,
  maxSteps,
  generateWithFallback
}: ExecuteStepOptions): Promise<ExecuteStepResult> {
  const messageId = context.messageId
  const agentId = context.agentId
  const systemPrompt = context.systemPrompt
  const selectedModel = context.selectedModel

  // 1. Check if execution was cancelled by user
  if (agentSessionManager.isCancelled(messageId)) {
    console.log(`Agent execution cancelled at step ${context.steps}`)
    throw new Error('Agent execution cancelled by user')
  }

  // 2. Check if maximum steps reached
  if (context.steps >= maxSteps) {
    context.stoppedReason = 'max_steps'
    console.warn(`Agent reached maximum steps (${maxSteps})`)
    return {
      response,
      toolCallsToSave: [],
      forcedFinalSynthesis: false,
      responseAddedToMessages: false,
      shouldBreak: true
    }
  }

  // 3. De-duplicate tool calls
  const responseToolCalls = response.toolCalls ?? []
  const dedupedToolCalls = dedupeToolCallsInResponse(responseToolCalls)
  const resumedFingerprints = context.resumedExecutedToolFingerprints
  const executableToolCalls =
    resumedFingerprints && resumedFingerprints.size > 0
      ? dedupedToolCalls.filter(
          (toolCall: any) =>
            !resumedFingerprints.has(
              getToolCallFingerprint({
                name: toolCall.name,
                args: (toolCall.args || {}) as Record<string, unknown>
              })
            )
        )
      : dedupedToolCalls
  let currentResponse = response
  if (executableToolCalls.length !== responseToolCalls.length) {
    currentResponse = {
      ...response,
      toolCalls: executableToolCalls
    }
  }

  const currentToolCalls = currentResponse.toolCalls ?? executableToolCalls

  if (responseToolCalls.length > 0 && currentToolCalls.length === 0) {
    context.stoppedReason = 'duplicate_loop'
    return {
      response: currentResponse,
      toolCallsToSave: [],
      forcedFinalSynthesis: true,
      responseAddedToMessages: false,
      shouldBreak: true
    }
  }

  // 4. Evaluate web research quota limit
  const hasWebToolCall = currentToolCalls.some((tc: any) => isWebToolName(tc.name))
  if (hasWebToolCall) {
    if (context.webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
      context.stoppedReason = 'web_limit'
      return {
        response: currentResponse,
        toolCallsToSave: [],
        forcedFinalSynthesis: false,
        responseAddedToMessages: false,
        shouldBreak: true
      }
    }
    context.webBudget.rounds += 1
  }

  // 5. Save assistant content to context
  context.messages.push({
    role: 'assistant',
    content: currentResponse.text,
    toolCalls: currentResponse.toolCalls,
    providerReasoning: currentResponse.providerReasoning
  })
  const responseAddedToMessages = true

  // 6. Handle reasoning streams and narration
  if (currentResponse.wasStreamed) {
    context.event.emit('agent:stream', {
      chunk: '',
      isReplace: true,
      messageId: context.messageId,
      sessionId: context.sessionId
    })
  } else {
    emitReasoningPart(
      context,
      currentResponse.reasoning,
      currentResponse.reasoningKind ?? 'provider_reasoning',
      context.steps + 1
    )
  }
  emitReasoningPart(context, currentResponse.text, 'assistant_narration', context.steps + 1)

  // 7. Dispatch tools execution
  const {
    toolResults,
    toolCallsToSave: stepToolCalls,
    forceWebSynthesis,
    forcedSynthesisByWebResearch,
    forceFinalSynthesis,
    forcedFinalSynthesisReason
  } = await dispatchToolCalls(context, currentToolCalls)

  // 8. Add tool results back to message history
  context.messages.push({
    role: 'tool',
    content: JSON.stringify(toolResults),
    toolResults
  })

  // 9. Trim messages to fit within model context budget
  const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
  context.messages = trimMessagesToBudget(
    context.messages,
    systemPrompt,
    tools,
    tokenManager.getTokenBudget(contextLimit)
  )

  // 10. Handle early synthesis breakouts
  if (forceFinalSynthesis) {
    context.steps++
    context.stoppedReason = forcedFinalSynthesisReason ?? 'duplicate_loop'
    return {
      response: currentResponse,
      toolCallsToSave: stepToolCalls,
      forcedFinalSynthesis: true,
      responseAddedToMessages,
      shouldBreak: true
    }
  }

  if (forceWebSynthesis) {
    context.steps++
    if (!forcedSynthesisByWebResearch) {
      context.stoppedReason = 'web_limit'
    }
    return {
      response: currentResponse,
      toolCallsToSave: stepToolCalls,
      forcedFinalSynthesis: true,
      responseAddedToMessages,
      shouldBreak: true
    }
  }

  // 11. Continue generation with fallback support
  if (agentSessionManager.isCancelled(messageId)) {
    console.log(`Agent execution cancelled before model generate`)
    throw new Error('Agent execution cancelled by user')
  }

  const nextResponse = await generateWithFallback(context.messages, tools)
  if (agentSessionManager.isCancelled(messageId)) {
    throw new Error('Agent execution cancelled by user')
  }

  context.totalUsage.inputTokens += nextResponse.usage?.inputTokens || 0
  context.totalUsage.outputTokens += nextResponse.usage?.outputTokens || 0
  context.totalUsage.cachedReadTokens += nextResponse.usage?.cachedReadTokens || 0
  context.totalUsage.cacheCreationTokens += nextResponse.usage?.cacheCreationTokens || 0

  const textLength = nextResponse.text.length
  const callCount = nextResponse.toolCalls?.length || 0
  logAIResponse(agentId, context.steps + 1, callCount > 0 ? 'mixed' : 'text', textLength, callCount)

  context.steps++

  return {
    response: nextResponse,
    toolCallsToSave: stepToolCalls,
    forcedFinalSynthesis: false,
    responseAddedToMessages: false,
    shouldBreak: false
  }
}
