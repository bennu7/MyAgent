import { useCallback } from 'react'
import { useChatSessionStore } from '../../stores/chat-session-store'

interface UseAgentAbortOptions {
  /** Mutable refs from useAgentExecution — shared across hooks */
  currentExecutionMessageIdsRef: React.MutableRefObject<Record<string, string>>
  activeAssistantMsgIdsRef: React.MutableRefObject<Record<string, string>>
}

/**
 * Provides the abort handler for cancelling in-flight agent executions.
 *
 * Reads activeSessionId, setSessionRunning, setCompressingSession, and
 * updateSessionMessages directly from the chat session store.
 */
export function useAgentAbort({
  currentExecutionMessageIdsRef,
  activeAssistantMsgIdsRef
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
          throw new Error(result.error || 'Execution could not be cancelled')
        }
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
      } catch (err) {
        console.error('Failed to cancel execution:', err)
      }
    },
    [
      activeSessionId,
      currentExecutionMessageIdsRef,
      activeAssistantMsgIdsRef,
      setSessionRunning,
      setCompressingSession,
      updateSessionMessages
    ]
  )

  return {
    handleCancel
  }
}
