import db from '../../db'
import { tokenManager } from '../../services/token-manager'
import { trimMessagesToBudget } from '../budget'
import {
  buildDuplicateLoopWrapUpMessage,
  buildTotalToolLimitWrapUpMessage,
  buildWebLimitWrapUpMessage,
  buildWebSynthesisWrapUpMessage,
  buildMaxStepsWrapUpMessage,
  buildBoundedScopeWrapUpMessage,
  buildEmptyResponseFallback
} from './helpers'
import { buildWebResearchFallbackAnswer } from '../llm'
import { emitReasoningPart, streamFinalResponse, saveAssistantRunAndEmitEnd } from '../llm'
import { logAgentCompletion } from '../../logger'
import { triggerCompletionNotification } from './helpers'
import { agentSessionManager } from './session'
import type { AgentExecutionContext } from './context'
import { stripDsml } from '../../providers/agentrouter-sanitize'
import { getCoverageSummary, getUnresolvedTargets, formatCoverageNotice } from '../governor'
import { requiresWorkspaceMutation } from '../governor/tool-capability'
import { sanitizeAssistantOutput } from '../../../../packages/shared/src/assistant-output-sanitizer'
import { checkpointManager } from '../checkpoint'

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
    context.stoppedReason === 'total_tool_limit' ||
    context.stoppedReason === 'bounded_scope_complete' ||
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
          : context.stoppedReason === 'total_tool_limit'
            ? buildTotalToolLimitWrapUpMessage({ useEnglish: context.useEnglishPrompt })
            : context.stoppedReason === 'bounded_scope_complete'
              ? buildBoundedScopeWrapUpMessage({ useEnglish: context.useEnglishPrompt })
              : context.stoppedReason === 'web_limit'
                ? buildWebLimitWrapUpMessage({ useEnglish: context.useEnglishPrompt })
                : Boolean(
                      context.lastToolResultsForFallback.find(
                        (entry) => entry.name === 'webResearch'
                      )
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
    context.totalUsage.cachedReadTokens += finalResponse.usage?.cachedReadTokens || 0
    context.totalUsage.cacheCreationTokens += finalResponse.usage?.cacheCreationTokens || 0
    finalResponseObj = finalResponse
    addedToMessages = false
  }

  if (agentSessionManager.isCancelled(messageId)) {
    throw new Error('Agent execution cancelled by user')
  }

  const cleanedFinalText = sanitizeAssistantOutput(stripDsml(finalResponseObj.text || '')).trim()
  context.fullResponse =
    cleanedFinalText ||
    buildEmptyResponseFallback({
      stoppedReason: context.stoppedReason,
      steps: context.steps,
      maxSteps: context.maxSteps
    })

  if (!cleanedFinalText) {
    const fallbackFromResearch = buildWebResearchFallbackAnswer({
      toolResults: context.lastToolResultsForFallback,
      useEnglish: context.useEnglishPrompt
    })
    if (fallbackFromResearch) {
      context.fullResponse = fallbackFromResearch
    }
  }

  const isActionTask = requiresWorkspaceMutation(context.toolGovernor.taskType)
  if (isActionTask && context.writeHistory.length === 0) {
    const incompleteNotice = context.useEnglishPrompt
      ? 'The requested implementation was not completed because this run ended before any write operation succeeded. If the target file already exists, use editFile to update it. If it does not exist yet, use createFile.'
      : 'Implementasi yang diminta belum selesai karena run berakhir sebelum ada operasi write yang berhasil. Jika file target sudah ada, gunakan editFile untuk mengubahnya. Jika belum ada, gunakan createFile.'
    context.fullResponse = `${incompleteNotice}${
      context.fullResponse ? `\n\n${context.fullResponse}` : ''
    }`
  }

  if (isActionTask && context.stoppedReason === 'max_steps') {
    const maxStepNotice = context.useEnglishPrompt
      ? '⚠️ **Incomplete due to tool-step limit** — this run reached the maximum tool steps before it could fully prove completion. Treat any generated files as partial until the listed build/test checks pass.'
      : '⚠️ **Belum lengkap karena batas tool-step** — run ini mencapai batas maksimum tool steps sebelum bisa membuktikan semua pekerjaan selesai. Anggap file yang dibuat masih parsial sampai build/test yang disebutkan berhasil.'
    context.fullResponse = `${maxStepNotice}\n\n${context.fullResponse}`
  }

  if (isActionTask && context.targetCoverage.length > 0 && context.writeHistory.length > 0) {
    const summary = getCoverageSummary(context.targetCoverage, context.toolGovernor.taskType)
    const unresolved = getUnresolvedTargets(context.targetCoverage, context.toolGovernor.taskType)
    if (unresolved.length > 0) {
      const coverageNotice = formatCoverageNotice(
        summary,
        unresolved,
        context.useEnglishPrompt,
        context.toolGovernor.taskType
      )
      const partialPrefix = context.useEnglishPrompt
        ? '⚠️ **Partial completion** — some targets were not processed:\n'
        : '⚠️ **Penyelesaian parsial** — beberapa target belum diproses:\n'
      context.fullResponse = `${partialPrefix}${coverageNotice}\n\n---\n\n${context.fullResponse}`
    }
  }

  if (context.stoppedReason === 'max_steps') {
    const footer = context.useEnglishPrompt
      ? `Reached maximum tool steps (${context.steps}/${context.maxSteps}); completion is not fully verified.`
      : `Mencapai batas maksimum tool steps (${context.steps}/${context.maxSteps}); penyelesaian belum sepenuhnya terverifikasi.`
    context.fullResponse += `\n\n---\n*${footer}*`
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
  } else {
    context.event.emit('agent:stream', {
      chunk: context.fullResponse,
      isReplace: true,
      messageId: context.messageId,
      sessionId: context.sessionId
    })
  }

  if (agentSessionManager.isCancelled(messageId)) {
    throw new Error('Agent execution cancelled by user')
  }

  // ── 7. Atomically save assistant response and tool calls ──
  saveAssistantRunAndEmitEnd(context, executionDuration, toolCallsToSave)

  if (context.resumedCheckpointId) {
    try {
      await checkpointManager.updateCheckpointStatus(context.resumedCheckpointId, 'completed')
    } catch (error) {
      console.error(
        `[Checkpoint] Failed to mark resumed checkpoint ${context.resumedCheckpointId} as completed:`,
        error
      )
    }
  }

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
