import { agentSessionManager } from '../runtime'
import {
  capReasoningText,
  MAX_REASONING_TOTAL_CHARS,
  type ReasoningDisplayPart
} from '../../providers/reasoning-utils'
import type { ReasoningKind } from '../../providers/types'
import type { AgentExecutionContext } from '../runtime'
import { conversationService } from '../../services/conversation-service'

/**
 * Emits one capped reasoning block or narration block to the renderer.
 *
 * @param context The shared execution context.
 * @param text The text to emit.
 * @param kind The kind of reasoning/narration.
 * @param step The step index.
 */
export function emitReasoningPart(
  context: AgentExecutionContext,
  text: string | undefined,
  kind: ReasoningKind,
  step: number
): void {
  if (agentSessionManager.isCancelled(context.messageId) || !text?.trim()) return
  const remaining = MAX_REASONING_TOTAL_CHARS - context.reasoningChars
  if (remaining <= 0) return
  const capped = capReasoningText(text, remaining)
  const part: ReasoningDisplayPart = {
    id: `reasoning-${step}-${context.reasoningSequence++}`,
    step,
    kind,
    content: capped.content,
    truncated: capped.truncated || undefined
  }
  context.reasoningParts.push(part)
  context.reasoningChars += part.content.length
  context.event.emit('agent:stream', {
    chunk: part.content,
    isReasoning: true,
    reasoningPart: part,
    messageId: context.messageId,
    sessionId: context.sessionId
  })
}

/**
 * Splits and streams the final compiled response text to the renderer with
 * simulated streaming delays for smooth rendering.
 *
 * @param context The shared execution context.
 */
export async function streamFinalResponse(context: AgentExecutionContext): Promise<void> {
  const parts = context.fullResponse.split(/(?<!\b\d+)(?<!\b[a-zA-Z])(?<=[.!?])(\s+)/)
  for (const part of parts) {
    if (agentSessionManager.isCancelled(context.messageId)) {
      throw new Error('Agent execution cancelled by user')
    }
    if (part) {
      context.event.emit('agent:stream', {
        chunk: part,
        messageId: context.messageId,
        sessionId: context.sessionId
      })
      await new Promise((resolve) => setTimeout(resolve, part.trim() ? 50 : 5))
    }
  }
}

/**
 * Atomically saves the assistant execution run to the SQLite database
 * and notifies the renderer that the stream has ended.
 *
 * @param context The shared execution context.
 * @param executionDuration Total duration of the execution run.
 * @param toolCallsToSave Executed tool calls to save in the database.
 * @returns The resolved SQLite database ID of the assistant message.
 */
export function saveAssistantRunAndEmitEnd(
  context: AgentExecutionContext,
  executionDuration: number,
  toolCallsToSave: any[]
): string {
  const fullReasoning = context.reasoningParts.map((part) => part.content).join('\n\n')

  let assistantId = ''
  if (context.projectId && context.sessionId) {
    assistantId = conversationService.saveAssistantRun({
      sessionId: context.sessionId,
      projectId: context.projectId,
      agentId: context.agentId,
      content: context.fullResponse,
      inputTokens: context.totalUsage.inputTokens,
      outputTokens: context.totalUsage.outputTokens,
      cachedReadTokens: context.totalUsage.cachedReadTokens,
      cacheCreationTokens: context.totalUsage.cacheCreationTokens,
      durationMs: executionDuration,
      reasoning: fullReasoning || undefined,
      reasoningParts: context.reasoningParts,
      toolCalls: toolCallsToSave,
      isArchived: context.isWorker,
      modelId: context.selectedModel || undefined,
      providerId: context.providerId || undefined,
      runId: context.messageId
    })
  }

  context.event.emit('agent:stream-end', {
    messageId: context.messageId,
    assistantId,
    usage: context.totalUsage,
    durationMs: executionDuration,
    stoppedReason: context.stoppedReason,
    steps: context.steps,
    maxSteps: context.maxSteps,
    sessionId: context.sessionId
  })

  return assistantId
}

export interface StreamChunk {
  text?: string
  reasoning?: string
}

/**
 * Creates a stream chunk handler that encapsulates real-time streaming state,
 * reducing inline complexity in agent-runtime.ts and optimizing memory usage.
 */
export function createStreamChunkHandler(
  context: AgentExecutionContext,
  messageId: string,
  stepIndex: number
): {
  onChunk: (chunk: StreamChunk) => void
  getHasStreamed: () => boolean
  getReasoningPartId: () => string
  getAccumulatedReasoning: () => string
} {
  let hasStreamed = false
  const reasoningChunks: string[] = []
  const reasoningPartId = `reasoning-${stepIndex}-${context.reasoningSequence++}`

  const onChunk = (chunk: StreamChunk) => {
    if (agentSessionManager.isCancelled(messageId)) {
      return
    }
    hasStreamed = true

    if (chunk.reasoning) {
      reasoningChunks.push(chunk.reasoning)
      const currentReasoning = reasoningChunks.join('')
      const part: ReasoningDisplayPart = {
        id: reasoningPartId,
        step: stepIndex,
        kind: 'provider_reasoning',
        content: currentReasoning
      }
      context.event.emit('agent:stream', {
        chunk: chunk.reasoning,
        isReasoning: true,
        reasoningPart: part,
        messageId: context.messageId,
        sessionId: context.sessionId
      })
    }

    if (chunk.text) {
      context.event.emit('agent:stream', {
        chunk: chunk.text,
        isReasoning: false,
        messageId: context.messageId,
        sessionId: context.sessionId
      })
    }
  }

  return {
    onChunk,
    getHasStreamed: () => hasStreamed,
    getReasoningPartId: () => reasoningPartId,
    getAccumulatedReasoning: () => reasoningChunks.join('')
  }
}
