import { useEffect, useCallback, useRef } from 'react'
import type { ToolCall, ReasoningPart, Message } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useProjectStore } from '../../stores/project-store'

interface UseAgentStreamingOptions {
  /** Mutable refs from useAgentExecution — not suitable for Zustand (high-frequency updates) */
  currentExecutionMessageIdsRef: React.MutableRefObject<Record<string, string>>
  activeAssistantMsgIdsRef: React.MutableRefObject<Record<string, string>>
  responseStartedTimesRef: React.MutableRefObject<Record<string, number>>
  toolCallsRef: React.MutableRefObject<Record<string, Record<string, ToolCall>>>
  /** Callbacks from sibling hooks that are not in the store */
  setLiveToolCalls: (sessionId: string, assistantMsgId: string, toolCalls: ToolCall[]) => void
  replacePersistedToolCalls: (
    sessionId: string,
    tempId: string,
    persistedId: string,
    toolCalls: ToolCall[]
  ) => void
  refreshTokenBase?: () => void
}

function updateMessageReasoning(
  msg: Message,
  data: { reasoningPart?: ReasoningPart; chunk: string }
): Message {
  if (data.reasoningPart) {
    const part = data.reasoningPart
    const exists = msg.reasoningParts?.some((p) => p.id === part.id)
    const newParts = exists
      ? msg.reasoningParts!.map((p) => (p.id === part.id ? part : p))
      : [...(msg.reasoningParts || []), part]

    const newReasoning = newParts
      .map((p) => p.content)
      .filter(Boolean)
      .join('\n\n')

    return {
      ...msg,
      reasoningParts: newParts,
      reasoning: newReasoning
    }
  } else {
    return {
      ...msg,
      reasoning: (msg.reasoning || '') + data.chunk
    }
  }
}

/**
 * Subscribes to agent IPC stream events and updates the chat session store.
 *
 * Reads activeSessionId, selectedModel, and store actions directly via Zustand
 * selectors. Only refs and cross-hook callbacks remain as explicit parameters.
 */
export function useAgentStreaming({
  currentExecutionMessageIdsRef,
  activeAssistantMsgIdsRef,
  responseStartedTimesRef,
  toolCallsRef,
  setLiveToolCalls,
  replacePersistedToolCalls,
  refreshTokenBase
}: UseAgentStreamingOptions): void {
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const selectedModel = useSettingsStore((s) => s.selectedModel)
  const activeProject = useProjectStore((s) => s.activeProject)
  const updateSessionMessages = useChatSessionStore((s) => s.updateSessionMessages)
  const setSessionRunning = useChatSessionStore((s) => s.setSessionRunning)
  const setCompressingSession = useChatSessionStore((s) => s.setCompressingSession)
  const setLastTokenUsage = useChatSessionStore((s) => s.setLastTokenUsage)
  const clearModelCongestion = useSettingsStore((s) => s.clearModelCongestion)

  const pendingUpdatersRef = useRef<Record<string, Array<(prev: Message[]) => Message[]>>>({})
  const flushTimersRef = useRef<Record<string, NodeJS.Timeout | null>>({})

  const flushUpdates = useCallback(
    (sid: string) => {
      if (flushTimersRef.current[sid]) {
        clearTimeout(flushTimersRef.current[sid]!)
        flushTimersRef.current[sid] = null
      }

      const updaters = pendingUpdatersRef.current[sid]
      if (!updaters || updaters.length === 0) return

      pendingUpdatersRef.current[sid] = []

      updateSessionMessages(sid, (prev) => {
        let next = prev
        for (const fn of updaters) {
          next = fn(next)
        }
        return next
      })
    },
    [updateSessionMessages]
  )

  const scheduleUpdate = useCallback(
    (sid: string, updater: (prev: Message[]) => Message[]) => {
      if (!pendingUpdatersRef.current[sid]) {
        pendingUpdatersRef.current[sid] = []
      }
      pendingUpdatersRef.current[sid].push(updater)

      if (!flushTimersRef.current[sid]) {
        flushTimersRef.current[sid] = setTimeout(() => {
          flushUpdates(sid)
        }, 100)
      }
    },
    [flushUpdates]
  )

  useEffect(() => {
    const isCurrentExecution = (sessionId: string, messageId: string): boolean =>
      currentExecutionMessageIdsRef.current[sessionId] === messageId

    const unsubscribeStream = window.api.agent.onStream(
      (data: {
        chunk: string
        messageId: string
        sessionId?: string
        isReasoning?: boolean
        isReplace?: boolean
        reasoningPart?: ReasoningPart
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (assistantMsgId) {
          scheduleUpdate(sid, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg

              if (data.isReasoning) {
                return updateMessageReasoning(msg, data)
              } else {
                return {
                  ...msg,
                  content: data.isReplace ? data.chunk : msg.content + data.chunk
                }
              }
            })
          )
        }
      }
    )

    const unsubscribeToolCall = window.api.agent.onToolCall(
      (data: {
        toolCallId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'executing'
        sessionId?: string
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (!assistantMsgId) return

        const sessionToolCalls = toolCallsRef.current[sid] || {}
        const toolCallId = data.toolCallId
        sessionToolCalls[toolCallId] = {
          id: toolCallId,
          step: data.step,
          toolName: data.toolName,
          toolArgs: data.toolArgs,
          status: 'executing'
        }
        toolCallsRef.current[sid] = sessionToolCalls
        setLiveToolCalls(sid, assistantMsgId, Object.values(sessionToolCalls))
      }
    )

    const unsubscribeToolCallComplete = window.api.agent.onToolCallComplete(
      (data: {
        toolCallId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'completed' | 'skipped' | 'failed'
        result: unknown
        durationMs: number
        resultSizeBytes: number
        sessionId?: string
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (!assistantMsgId) return

        const sessionToolCalls = toolCallsRef.current[sid] || {}
        const toolCallId = data.toolCallId
        if (sessionToolCalls[toolCallId]) {
          sessionToolCalls[toolCallId].status = data.status
          sessionToolCalls[toolCallId].toolResult = data.result
          sessionToolCalls[toolCallId].durationMs = data.durationMs
          sessionToolCalls[toolCallId].resultSizeBytes = data.resultSizeBytes
          setLiveToolCalls(sid, assistantMsgId, Object.values(sessionToolCalls))
        }
      }
    )

    const unsubscribeCompressing = window.api.agent.onCompressing(
      (data: { messageId: string; status: 'started'; sessionId?: string }) => {
        const sid = data.sessionId || activeSessionId
        if (sid && isCurrentExecution(sid, data.messageId)) {
          setCompressingSession(sid, true)
        }
      }
    )

    const unsubscribeCompressed = window.api.agent.onCompressed(
      (data: { messageId: string; status: 'completed'; sessionId?: string }) => {
        const sid = data.sessionId || activeSessionId
        if (sid && isCurrentExecution(sid, data.messageId)) {
          setCompressingSession(sid, false)
          refreshTokenBase?.()
        }
      }
    )

    const unsubscribeStreamEnd = window.api.agent.onStreamEnd(
      async (data: {
        messageId: string
        assistantId?: string
        usage?: {
          inputTokens: number
          outputTokens: number
          cachedReadTokens?: number
          cacheCreationTokens?: number
        }
        durationMs?: number
        stoppedReason?:
          | 'completed'
          | 'max_steps'
          | 'web_limit'
          | 'duplicate_loop'
          | 'total_tool_limit'
          | 'bounded_scope_complete'
        steps?: number
        maxSteps?: number
        sessionId?: string
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return

        // Flush any pending updates immediately
        flushUpdates(sid)

        const responseStartedAt = responseStartedTimesRef.current[sid] || Date.now()
        const responseDurationMs = data.durationMs ?? Date.now() - responseStartedAt
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]

        // Sync clean up references immediately to prevent race conditions during trigger effects
        delete currentExecutionMessageIdsRef.current[sid]
        delete activeAssistantMsgIdsRef.current[sid]
        delete responseStartedTimesRef.current[sid]
        delete toolCallsRef.current[sid]

        setSessionRunning(sid, false)
        setCompressingSession(sid, false)
        useChatSessionStore.getState().setRateLimitState(sid, null)

        if (assistantMsgId) {
          clearModelCongestion(selectedModel)

          if (data.usage) {
            setLastTokenUsage(sid, {
              inputTokens: data.usage.inputTokens,
              outputTokens: data.usage.outputTokens,
              cachedReadTokens: data.usage.cachedReadTokens
            })
          }

          const newAssistantId = data.assistantId
          updateSessionMessages(sid, (prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId
                ? {
                    ...msg,
                    id: newAssistantId || msg.id,
                    timestamp: new Date(),
                    responseDurationMs
                  }
                : msg
            )
          )

          if (data.assistantId && activeProject?.id) {
            const persistedAssistantId = data.assistantId
            try {
              const toolCalls = (await window.electron.ipcRenderer.invoke('tool-call:list', {
                conversationId: persistedAssistantId,
                projectId: activeProject.id
              })) as any[]

              const formattedToolCalls = Array.isArray(toolCalls)
                ? toolCalls.map((tc: any) => ({
                    id: tc.id,
                    step: tc.step,
                    toolName: tc.tool_name,
                    toolArgs:
                      typeof tc.tool_args === 'string' ? JSON.parse(tc.tool_args) : tc.tool_args,
                    toolResult: tc.tool_result
                      ? typeof tc.tool_result === 'string'
                        ? JSON.parse(tc.tool_result)
                        : tc.tool_result
                      : undefined,
                    status: tc.status,
                    durationMs: tc.duration_ms ?? undefined,
                    resultSizeBytes: tc.result_size_bytes ?? undefined
                  }))
                : []

              replacePersistedToolCalls(
                sid,
                assistantMsgId,
                persistedAssistantId,
                formattedToolCalls
              )
            } catch (error) {
              console.error('Failed to load tool calls:', error)
            }
          }
        }

        refreshTokenBase?.()
      }
    )

    const unsubscribeSubtasksDecomposed = window.api.agent.onSubtasksDecomposed(
      (data: {
        messageId: string
        sessionId?: string
        subtasks: Array<{
          id: string
          title: string
          description: string
          workerType: 'coder' | 'research'
          status: 'pending' | 'executing' | 'completed' | 'failed'
        }>
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (assistantMsgId) {
          updateSessionMessages(sid, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg
              return {
                ...msg,
                subtasks: data.subtasks.map((st) => ({
                  ...st,
                  streamChunks: ''
                }))
              }
            })
          )
        }
      }
    )

    const unsubscribeSubtaskStatus = window.api.agent.onSubtaskStatus(
      (data: {
        messageId: string
        sessionId?: string
        subtaskId: string
        status: 'executing' | 'completed' | 'failed'
        result?: string
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (assistantMsgId) {
          scheduleUpdate(sid, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg
              const updatedSubtasks = msg.subtasks?.map((st) => {
                if (st.id !== data.subtaskId) return st
                return {
                  ...st,
                  status: data.status,
                  result: data.result ?? st.result
                }
              })
              return {
                ...msg,
                subtasks: updatedSubtasks
              }
            })
          )
        }
      }
    )

    const unsubscribeSubtaskStream = window.api.agent.onSubtaskStream(
      (data: { messageId: string; sessionId?: string; subtaskId: string; chunk: string }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (assistantMsgId) {
          scheduleUpdate(sid, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantMsgId) return msg
              const updatedSubtasks = msg.subtasks?.map((st) => {
                if (st.id !== data.subtaskId) return st
                return {
                  ...st,
                  streamChunks: (st.streamChunks || '') + data.chunk
                }
              })
              return {
                ...msg,
                subtasks: updatedSubtasks
              }
            })
          )
        }
      }
    )

    const unsubscribeRateLimited = window.api.agent.onRateLimited((data) => {
      const sid = data.sessionId || activeSessionId
      if (!sid) return
      useChatSessionStore.getState().setRateLimitState(sid, {
        model: data.model,
        provider: data.provider,
        retryAfterMs: data.retryAfterMs,
        timestamp: Date.now(),
        checkpointId: data.checkpointId,
        toolsCompleted: data.toolsCompleted,
        toolsPending: data.toolsPending
      })
    })

    return () => {
      // Clear any pending timers on unmount
      Object.keys(flushTimersRef.current).forEach((sid) => {
        if (flushTimersRef.current[sid]) {
          clearTimeout(flushTimersRef.current[sid]!)
        }
      })
      unsubscribeStream()
      unsubscribeToolCall()
      unsubscribeToolCallComplete()
      unsubscribeCompressing()
      unsubscribeCompressed()
      unsubscribeStreamEnd()
      unsubscribeSubtasksDecomposed()
      unsubscribeSubtaskStatus()
      unsubscribeSubtaskStream()
      unsubscribeRateLimited()
    }
  }, [
    activeSessionId,
    activeProject?.id,
    selectedModel,
    setLastTokenUsage,
    setLiveToolCalls,
    replacePersistedToolCalls,
    clearModelCongestion,
    refreshTokenBase,
    currentExecutionMessageIdsRef,
    activeAssistantMsgIdsRef,
    responseStartedTimesRef,
    toolCallsRef,
    updateSessionMessages,
    setSessionRunning,
    setCompressingSession,
    scheduleUpdate,
    flushUpdates
  ])
}
