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

        // PHASE 3: AWAIT DB check for running tool calls before deleting message
        // This ensures we preserve progress even if tool calls haven't fully committed to state yet
        const assistantMsgId = activeAssistantMsgIdsRef.current[targetSessionId]
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
        console.log('🟡 [PHASE 3 START] Cancel handler - checking tool calls')
        console.log(`   Assistant Message ID: ${assistantMsgId}`)
        console.log(`   Conversation ID: ${targetSessionId}`)

        if (assistantMsgId) {
          // CRITICAL: AWAIT the DB check to prevent race condition
          try {
            console.log('   📡 Querying DB for tool calls...')
            const toolCallsFromDB = await window.api.conversation.getToolCalls(
              targetSessionId,
              assistantMsgId
            )
            const hasToolActivity = toolCallsFromDB && toolCallsFromDB.length > 0

            console.log(`   📊 DB Response: ${toolCallsFromDB?.length || 0} tool calls found`)
            if (toolCallsFromDB && toolCallsFromDB.length > 0) {
              console.log('   Tool calls from DB:')
              toolCallsFromDB.forEach((tc: any, idx: number) => {
                console.log(
                  `      ${idx + 1}. ${tc.tool_name} (${tc.id.substring(0, 8)}...) - status: ${tc.status}`
                )
              })
            }

            updateSessionMessages(targetSessionId, (prev) => {
              const target = prev.find((m) => m.id === assistantMsgId)
              if (!target) {
                console.log('   ⚠️ Target message not found in state')
                return prev
              }

              if (hasToolActivity && toolCallsFromDB && toolCallsFromDB.length > 0) {
                console.log('   ♻️ Hydrating toolCallsBySession from DB for cancelled message')
                const hydratedToolCalls = toolCallsFromDB.map((tc: any) => ({
                  id: tc.id,
                  step: tc.step,
                  toolName: tc.tool_name ?? tc.toolName,
                  toolArgs:
                    typeof tc.tool_args === 'string' ? JSON.parse(tc.tool_args) : tc.tool_args,
                  toolResult: tc.tool_result
                    ? typeof tc.tool_result === 'string'
                      ? JSON.parse(tc.tool_result)
                      : tc.tool_result
                    : undefined,
                  status: tc.status,
                  durationMs: tc.duration_ms ?? tc.durationMs ?? undefined,
                  resultSizeBytes: tc.result_size_bytes ?? tc.resultSizeBytes ?? undefined,
                  createdAt: tc.created_at ?? tc.createdAt ?? undefined,
                  updatedAt: tc.updated_at ?? tc.updatedAt ?? undefined,
                  error: tc.error_message ?? tc.error ?? undefined
                }))

                useChatSessionStore
                  .getState()
                  .setToolCallsForSession(targetSessionId, assistantMsgId, hydratedToolCalls)
              }

              const toolCalls = (target as any).toolCalls
              const hasLocalProgress =
                Boolean(Array.isArray(toolCalls) && toolCalls.length > 0) ||
                Boolean(target.content && target.content.trim().length > 0)

              const hasProgress = hasLocalProgress || hasToolActivity

              console.log(`   📝 Local progress check:`)
              console.log(
                `      - Tool calls in state: ${Array.isArray(toolCalls) ? toolCalls.length : 0}`
              )
              console.log(`      - Content length: ${target.content?.length || 0}`)
              console.log(`      - Has local progress: ${hasLocalProgress}`)
              console.log(`      - Has DB tool activity: ${hasToolActivity}`)
              console.log(
                `   🎯 DECISION: ${hasProgress ? '✅ KEEP MESSAGE' : '❌ DELETE MESSAGE'}`
              )

              // Only delete if completely empty (no content, no tool calls in state or DB)
              return hasProgress ? [...prev] : prev.filter((m) => m.id !== assistantMsgId)
            })
          } catch (err) {
            console.error('   ❌ Failed to check DB for tool calls:', err)
            // Fallback: ALWAYS keep message on error (safer than deleting)
            console.log('   🛡️ FALLBACK: Keeping message due to DB error')
          }
        } else {
          console.log('   ⚠️ No assistant message ID found')
        }

        console.log('🟡 [PHASE 3 END] Cancel handler complete')
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')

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
