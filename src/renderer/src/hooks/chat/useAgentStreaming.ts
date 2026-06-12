import { useEffect } from 'react'
import { Message, ReasoningPart, ToolCall } from '../../types/chat'

interface UseAgentStreamingProps {
  activeSessionId: string | null
  activeProject: any
  selectedModel: string
  currentExecutionMessageIdsRef: React.MutableRefObject<Record<string, string>>
  activeAssistantMsgIdsRef: React.MutableRefObject<Record<string, string>>
  responseStartedTimesRef: React.MutableRefObject<Record<string, number>>
  toolCallsRef: React.MutableRefObject<Record<string, Record<string, ToolCall>>>
  updateSessionMessages: (sessionId: string, updater: (prev: Message[]) => Message[]) => void
  setSessionRunning: (sessionId: string, running: boolean) => void
  setCompressingSessions: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  setLastTokenUsage: React.Dispatch<
    React.SetStateAction<{ inputTokens: number; outputTokens: number } | null>
  >
  setLiveToolCalls: (assistantMsgId: string, toolCalls: ToolCall[]) => void
  replacePersistedToolCalls: (persistedId: string, toolCalls: ToolCall[]) => void
  clearModelCongestion: (model: string) => void
  refreshTokenBase?: () => void
}

export function useAgentStreaming({
  activeSessionId,
  activeProject,
  selectedModel,
  currentExecutionMessageIdsRef,
  activeAssistantMsgIdsRef,
  responseStartedTimesRef,
  toolCallsRef,
  updateSessionMessages,
  setSessionRunning,
  setCompressingSessions,
  setLastTokenUsage,
  setLiveToolCalls,
  replacePersistedToolCalls,
  clearModelCongestion,
  refreshTokenBase
}: UseAgentStreamingProps): void {
  useEffect(() => {
    const isCurrentExecution = (sessionId: string, messageId: string): boolean =>
      currentExecutionMessageIdsRef.current[sessionId] === messageId

    const unsubscribeStream = window.api.agent.onStream(
      (data: {
        chunk: string
        messageId: string
        sessionId?: string
        isReasoning?: boolean
        reasoningPart?: ReasoningPart
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]
        if (assistantMsgId) {
          updateSessionMessages(sid, (prev) =>
            prev.map((msg) =>
              msg.id === assistantMsgId
                ? data.isReasoning
                  ? data.reasoningPart
                    ? {
                        ...msg,
                        reasoningParts: [...(msg.reasoningParts || []), data.reasoningPart],
                        reasoning: [msg.reasoning, data.reasoningPart.content]
                          .filter(Boolean)
                          .join('\n\n')
                      }
                    : { ...msg, reasoning: (msg.reasoning || '') + data.chunk }
                  : { ...msg, content: msg.content + data.chunk }
                : msg
            )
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
        setLiveToolCalls(assistantMsgId, Object.values(sessionToolCalls))
      }
    )

    const unsubscribeToolCallComplete = window.api.agent.onToolCallComplete(
      (data: {
        toolCallId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'completed' | 'failed'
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
          setLiveToolCalls(assistantMsgId, Object.values(sessionToolCalls))
        }
      }
    )

    const unsubscribeCompressing = window.api.agent.onCompressing(
      (data: { messageId: string; status: 'started'; sessionId?: string }) => {
        const sid = data.sessionId || activeSessionId
        if (sid && isCurrentExecution(sid, data.messageId)) {
          setCompressingSessions((prev) => ({ ...prev, [sid]: true }))
        }
      }
    )

    const unsubscribeCompressed = window.api.agent.onCompressed(
      (data: { messageId: string; status: 'completed'; sessionId?: string }) => {
        const sid = data.sessionId || activeSessionId
        if (sid && isCurrentExecution(sid, data.messageId)) {
          setCompressingSessions((prev) => ({ ...prev, [sid]: false }))
          refreshTokenBase?.()
        }
      }
    )

    const unsubscribeStreamEnd = window.api.agent.onStreamEnd(
      async (data: {
        messageId: string
        assistantId?: string
        usage?: { inputTokens: number; outputTokens: number }
        durationMs?: number
        stoppedReason?: 'completed' | 'max_steps' | 'web_limit'
        steps?: number
        maxSteps?: number
        sessionId?: string
      }) => {
        const sid = data.sessionId || activeSessionId
        if (!sid || !isCurrentExecution(sid, data.messageId)) return

        setSessionRunning(sid, false)
        setCompressingSessions((prev) => ({ ...prev, [sid]: false }))

        const responseStartedAt = responseStartedTimesRef.current[sid] || Date.now()
        const responseDurationMs = data.durationMs ?? Date.now() - responseStartedAt
        const assistantMsgId = activeAssistantMsgIdsRef.current[sid]

        if (assistantMsgId) {
          clearModelCongestion(selectedModel)

          if (data.usage) {
            setLastTokenUsage({
              inputTokens: data.usage.inputTokens,
              outputTokens: data.usage.outputTokens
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

              if (toolCalls && Array.isArray(toolCalls) && toolCalls.length > 0) {
                const formattedToolCalls = toolCalls.map((tc: any) => ({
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

                replacePersistedToolCalls(persistedAssistantId, formattedToolCalls)
              }
            } catch (error) {
              console.error('Failed to load tool calls:', error)
            }
          }
        }

        // Clean up references for this session
        delete currentExecutionMessageIdsRef.current[sid]
        delete activeAssistantMsgIdsRef.current[sid]
        delete responseStartedTimesRef.current[sid]
        delete toolCallsRef.current[sid]
        refreshTokenBase?.()
      }
    )

    return () => {
      unsubscribeStream()
      unsubscribeToolCall()
      unsubscribeToolCallComplete()
      unsubscribeCompressing()
      unsubscribeCompressed()
      unsubscribeStreamEnd()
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
    setCompressingSessions
  ])
}
