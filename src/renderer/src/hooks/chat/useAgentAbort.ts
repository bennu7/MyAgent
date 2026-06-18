import { useCallback } from 'react'
import { useChatSessionStore } from '../../stores/chat-session-store'
import type { ToolCall } from '../../types/chat'

interface UseAgentAbortOptions {
  /** Mutable refs from useAgentExecution — shared across hooks */
  currentExecutionMessageIdsRef: React.MutableRefObject<Record<string, string>>
  activeAssistantMsgIdsRef: React.MutableRefObject<Record<string, string>>
  responseStartedTimesRef: React.MutableRefObject<Record<string, number>>
  toolCallsRef: React.MutableRefObject<Record<string, Record<string, ToolCall>>>
}

/**
 * Provides the abort handler for cancelling in-flight agent executions.
 *
 * Reads activeSessionId, setSessionRunning, setCompressingSession, and
 * updateSessionMessages directly from the chat session store.
 */
export function useAgentAbort({
  currentExecutionMessageIdsRef,
  activeAssistantMsgIdsRef,
  responseStartedTimesRef,
  toolCallsRef
}: UseAgentAbortOptions) {
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const setSessionRunning = useChatSessionStore((s) => s.setSessionRunning)
  const setCompressingSession = useChatSessionStore((s) => s.setCompressingSession)
  const updateSessionMessages = useChatSessionStore((s) => s.updateSessionMessages)
  const handleCancel = useCallback(
    async (sessionId?: string | any): Promise<void> => {
      console.log('[DEBUG handleCancel] Called with sessionId argument:', sessionId)
      const targetSessionId =
        typeof sessionId === 'string' && sessionId ? sessionId : activeSessionId
      console.log('[DEBUG handleCancel] targetSessionId resolved to:', targetSessionId)
      if (!targetSessionId) {
        console.warn('[DEBUG handleCancel] targetSessionId is empty/null, returning.')
        return
      }

      const messageId = currentExecutionMessageIdsRef.current[targetSessionId]
      console.log('[DEBUG handleCancel] messageId from ref is:', messageId)
      if (!messageId) {
        console.warn('[DEBUG handleCancel] messageId is empty/null, returning.')
        return
      }

      try {
        console.log('[DEBUG handleCancel] Calling window.api.agent.stop for messageId:', messageId)
        const result = await window.api.agent.stop(messageId)
        if (!result.success) {
          console.warn('[DEBUG handleCancel] window.api.agent.stop returned success: false')
        }
      } catch (err) {
        console.error('Failed to cancel execution on agent:', err)
      } finally {
        setSessionRunning(targetSessionId, false)
        setCompressingSession(targetSessionId, false)

        // Remove placeholder assistant message
        const assistantMsgId = activeAssistantMsgIdsRef.current[targetSessionId]
        console.log('[DEBUG handleCancel] assistantMsgId is:', assistantMsgId)
        if (assistantMsgId) {
          updateSessionMessages(targetSessionId, (prev) =>
            prev.filter((msg) => msg.id !== assistantMsgId)
          )
        }

        // Clean up execution refs immediately to prevent stuck state & ignore late stream events
        delete currentExecutionMessageIdsRef.current[targetSessionId]
        delete activeAssistantMsgIdsRef.current[targetSessionId]
        delete responseStartedTimesRef.current[targetSessionId]
        delete toolCallsRef.current[targetSessionId]
      }
    },
    [
      activeSessionId,
      currentExecutionMessageIdsRef,
      activeAssistantMsgIdsRef,
      responseStartedTimesRef,
      toolCallsRef,
      setSessionRunning,
      setCompressingSession,
      updateSessionMessages
    ]
  )

  return {
    handleCancel
  }
}
