import db from '../db'
import { tokenManager } from '../services/token-manager'
import { trimMessagesToBudget } from './message-budget'
import {
  buildDuplicateLoopWrapUpMessage,
  buildWebLimitWrapUpMessage,
  buildWebSynthesisWrapUpMessage,
  buildMaxStepsWrapUpMessage,
  buildEmptyResponseFallback
} from './agent-helpers'
import { buildWebResearchFallbackAnswer } from './summarizer'
import {
  emitReasoningPart,
  streamFinalResponse,
  saveAssistantRunAndEmitEnd
} from './agent-response-handler'
import { logAgentCompletion } from '../logger'
import { triggerCompletionNotification } from './agent-runtime-helpers'
import { agentSessionManager } from './agent-session'
import type { AgentExecutionContext } from './agent-executor-context'

export interface FinalizeExecutionInput {
  context: AgentExecutionContext
  response: any
  tools: any[]
  availableModels: any[]
  generateWithFallback: (requestMessages: any[], requestTools?: any[]) => Promise<any>
  toolCallsToSave: any[]
  forcedFinalSynthesis: boolean
  responseAddedToMessages: boolean
  executionStartTime: number
  runId: string
  projectId?: string
  sessionId?: string
  agentId: string
  isWorker?: boolean
}

/**
 * Handles the final synthesis, formatting, streaming response completion,
 * database updates, and completion notifications for the agent run.
 */
export async function finalizeAgentExecution({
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
  isWorker = false
}: FinalizeExecutionInput): Promise<{ success: boolean; response: string; usage: any }> {
  const messageId = context.messageId

  const needsFinalSynthesis =
    forcedFinalSynthesis ||
    context.stoppedReason === 'max_steps' ||
    context.stoppedReason === 'web_limit' ||
    context.stoppedReason === 'duplicate_loop' ||
    (Boolean(response.toolCalls?.length) && !response.text?.trim())

  let finalResponseObj = response
  let addedToMessages = responseAddedToMessages

  if (needsFinalSynthesis) {
    if (finalResponseObj.toolCalls?.length && !addedToMessages) {
      context.messages.push({
        role: 'assistant',
        content: finalResponseObj.text
      })
    }

    context.messages.push({
      role: 'user',
      content:
        context.stoppedReason === 'duplicate_loop'
          ? buildDuplicateLoopWrapUpMessage({ useEnglish: context.useEnglishPrompt })
          : context.stoppedReason === 'web_limit'
            ? buildWebLimitWrapUpMessage({ useEnglish: context.useEnglishPrompt })
            : Boolean(
                  context.lastToolResultsForFallback.find((entry) => entry.name === 'webResearch')
                )
              ? buildWebSynthesisWrapUpMessage({ useEnglish: context.useEnglishPrompt })
              : buildMaxStepsWrapUpMessage({
                  useEnglish: context.useEnglishPrompt,
                  maxSteps: context.maxSteps
                })
    })

    const contextLimit = tokenManager.getModelContextLimit(context.selectedModel, availableModels)
    context.messages = trimMessagesToBudget(
      context.messages,
      context.systemPrompt,
      tools,
      tokenManager.getTokenBudget(contextLimit)
    )

    if (agentSessionManager.isCancelled(messageId)) {
      throw new Error('Agent execution cancelled by user')
    }
    const finalResponse = await generateWithFallback(context.messages, undefined)
    if (agentSessionManager.isCancelled(messageId)) {
      throw new Error('Agent execution cancelled by user')
    }
    context.totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
    context.totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
    finalResponseObj = finalResponse
    addedToMessages = false
  }

  if (agentSessionManager.isCancelled(messageId)) {
    throw new Error('Agent execution cancelled by user')
  }

  context.fullResponse =
    finalResponseObj.text?.trim() ||
    buildEmptyResponseFallback({
      stoppedReason: context.stoppedReason,
      steps: context.steps,
      maxSteps: context.maxSteps
    })

  if (!finalResponseObj.text?.trim()) {
    const fallbackFromResearch = buildWebResearchFallbackAnswer({
      toolResults: context.lastToolResultsForFallback,
      useEnglish: context.useEnglishPrompt
    })
    if (fallbackFromResearch) {
      context.fullResponse = fallbackFromResearch
    }
  }

  if (context.stoppedReason === 'max_steps') {
    context.fullResponse += `\n\n---\n*Reached maximum tool steps (${context.steps}/${context.maxSteps}).*`
  }

  if (!(finalResponseObj as any).wasStreamed) {
    emitReasoningPart(
      context,
      finalResponseObj.reasoning,
      finalResponseObj.reasoningKind ?? 'provider_reasoning',
      context.steps + 1
    )
  }
  const executionDuration = Date.now() - executionStartTime

  // ── 6. Stream response via delegated helper ──────────────
  if (!(finalResponseObj as any).wasStreamed) {
    await streamFinalResponse(context)
  }

  if (agentSessionManager.isCancelled(messageId)) {
    throw new Error('Agent execution cancelled by user')
  }

  // ── 7. Atomically save assistant response and tool calls ──
  saveAssistantRunAndEmitEnd(context, executionDuration, toolCallsToSave)

  if (projectId && sessionId) {
    try {
      db.prepare('UPDATE execution_runs SET status = ? WHERE id = ?').run('completed', runId)
    } catch (e) {
      console.error('Failed to update execution run status to completed:', e)
    }
  }

  logAgentCompletion(agentId, context.steps, context.fullResponse.length, executionDuration)

  triggerCompletionNotification(sessionId, true, isWorker)

  return { success: true, response: context.fullResponse, usage: context.totalUsage }
}
