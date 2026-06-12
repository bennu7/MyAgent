import { useCallback } from 'react'
import { Message } from '../../types/chat'

interface UseAgentAbortProps {
  activeSessionId: string | null
  currentExecutionMessageIdsRef: React.MutableRefObject<Record<string, string>>
  activeAssistantMsgIdsRef: React.MutableRefObject<Record<string, string>>
  setSessionRunning: (sessionId: string, running: boolean) => void
  setCompressingSessions: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  updateSessionMessages: (sessionId: string, updater: (prev: Message[]) => Message[]) => void
}

export function useAgentAbort({
  activeSessionId,
  currentExecutionMessageIdsRef,
  activeAssistantMsgIdsRef,
  setSessionRunning,
  setCompressingSessions,
  updateSessionMessages
}: UseAgentAbortProps) {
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
        setCompressingSessions((prev) => ({ ...prev, [targetSessionId]: false }))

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
      setCompressingSessions,
      updateSessionMessages
    ]
  )

  return {
    handleCancel
  }
}
