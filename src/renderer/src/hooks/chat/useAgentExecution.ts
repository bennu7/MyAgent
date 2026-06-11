import { useState, useRef, useEffect } from 'react'
import { Message, ReasoningPart, ToolCall } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'

interface AgentExecutionOptions {
  activeAgent: any
  activeProject: any
  activeSessionId: string | null
  selectedModel: string
  providers: any
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>
  setLastTokenUsage: React.Dispatch<
    React.SetStateAction<{ inputTokens: number; outputTokens: number } | null>
  >
  setLiveToolCalls: (assistantMsgId: string, toolCalls: ToolCall[]) => void
  replacePersistedToolCalls: (persistedId: string, toolCalls: ToolCall[]) => void
  markModelAsCongested: (model: string, error: string) => void
  clearModelCongestion: (model: string) => void
  onOpenSettings: () => void
  refreshTokenBase?: () => void
}

export function useAgentExecution({
  activeAgent,
  activeProject,
  activeSessionId,
  selectedModel,
  providers,
  setLastTokenUsage,
  setLiveToolCalls,
  replacePersistedToolCalls,
  markModelAsCongested,
  clearModelCongestion,
  onOpenSettings,
  refreshTokenBase
}: AgentExecutionOptions) {
  const { runningSessionIds, setSessionRunning, updateSessionMessages } = useChatSessionStore()

  const isLoading = activeSessionId ? !!runningSessionIds[activeSessionId] : false
  const [compressingSessions, setCompressingSessions] = useState<Record<string, boolean>>({})
  const isCompressingContext = activeSessionId ? !!compressingSessions[activeSessionId] : false

  const activeAssistantMsgIdsRef = useRef<Record<string, string>>({})
  const currentExecutionMessageIdsRef = useRef<Record<string, string>>({})
  const responseStartedTimesRef = useRef<Record<string, number>>({})
  const toolCallsRef = useRef<Record<string, Record<string, ToolCall>>>({})

  // Setup streaming listeners once on mount (context-aware based on data.sessionId)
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
    refreshTokenBase
  ])

  const handleSend = async (inputVal: string, clearInput: () => void): Promise<void> => {
    if (
      !inputVal.trim() ||
      isLoading ||
      !activeSessionId ||
      currentExecutionMessageIdsRef.current[activeSessionId]
    ) {
      return
    }

    const hasApiKey = Object.values(providers).some((p: any) => p.apiKey)
    if (!hasApiKey) {
      onOpenSettings()
      return
    }

    // Auto-rename session title if it is "New Chat"
    const currentSession = useChatSessionStore
      .getState()
      .sessions.find((s) => s.id === activeSessionId)
    if (currentSession && currentSession.title === 'New Chat') {
      const firstMessage = inputVal.trim()
      const rawTitle =
        firstMessage.length > 50 ? firstMessage.substring(0, 50) + '...' : firstMessage
      const cleanTitle = rawTitle.replace(/\r?\n|\r/g, ' ')
      useChatSessionStore.getState().renameSession(activeSessionId, cleanTitle)
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: inputVal.trim(),
      timestamp: new Date()
    }
    updateSessionMessages(activeSessionId, (prev) => [...prev, userMsg])
    clearInput()
    setSessionRunning(activeSessionId, true)

    currentExecutionMessageIdsRef.current[activeSessionId] = userMsg.id
    responseStartedTimesRef.current[activeSessionId] = Date.now()

    // Create assistant message placeholder untuk streaming
    const assistantMsgId = crypto.randomUUID()
    activeAssistantMsgIdsRef.current[activeSessionId] = assistantMsgId

    const assistantMsg: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      agentName: activeAgent?.name || 'Executor',
      timestamp: new Date()
    }
    updateSessionMessages(activeSessionId, (prev) => [...prev, assistantMsg])

    const clearExecutionRefs = (): void => {
      delete currentExecutionMessageIdsRef.current[activeSessionId]
      delete activeAssistantMsgIdsRef.current[activeSessionId]
      delete responseStartedTimesRef.current[activeSessionId]
      delete toolCallsRef.current[activeSessionId]
    }

    try {
      const agentId = activeAgent?.id || 'executor-agent'

      // Initialize tool calls ref for this session
      toolCallsRef.current[activeSessionId] = {}

      // Execute agent
      await window.api.agent.execute(agentId, userMsg.content, selectedModel, {
        projectId: activeProject?.id,
        messageId: userMsg.id,
        sessionId: activeSessionId
      })
    } catch (err) {
      setSessionRunning(activeSessionId, false)
      const errMsg = err instanceof Error ? err.message : 'Unknown error'

      // Ignore user-initiated cancellation errors
      if (
        errMsg.toLowerCase().includes('cancelled by user') ||
        errMsg.toLowerCase().includes('cancelled')
      ) {
        // Remove placeholder and exit early
        updateSessionMessages(activeSessionId, (prev) =>
          prev.filter((msg) => msg.id !== assistantMsgId)
        )
        clearExecutionRefs()
        return
      }

      if (
        errMsg.includes('429') ||
        errMsg.toLowerCase().includes('rate-limit') ||
        errMsg.toLowerCase().includes('rate-limited') ||
        errMsg.toLowerCase().includes('temporarily rate-limited')
      ) {
        markModelAsCongested(selectedModel, errMsg)
      }

      // Remove placeholder dan add error message
      updateSessionMessages(activeSessionId, (prev) =>
        prev.filter((msg) => msg.id !== assistantMsgId)
      )
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${errMsg}`,
        agentName: 'System',
        timestamp: new Date()
      }
      updateSessionMessages(activeSessionId, (prev) => [...prev, errorMsg])

      // Simpan error message ke SQLite agar persisten saat restart
      if (activeProject?.id && activeAgent?.id && activeSessionId) {
        window.api.conversation
          .save({
            id: errorMsg.id,
            sessionId: activeSessionId,
            projectId: activeProject.id,
            agentId: activeAgent.id,
            role: 'assistant',
            content: errorMsg.content
          })
          .catch((saveErr) => {
            console.error('Failed to save error response to SQLite:', saveErr)
          })
      }
      clearExecutionRefs()
    }
  }

  const handleCancel = async (sessionId?: string | any): Promise<void> => {
    console.log('[DEBUG handleCancel] Called with sessionId argument:', sessionId)
    const targetSessionId = typeof sessionId === 'string' && sessionId ? sessionId : activeSessionId
    console.log('[DEBUG handleCancel] targetSessionId resolved to:', targetSessionId)
    if (!targetSessionId) {
      console.warn('[DEBUG handleCancel] targetSessionId is empty/null, returning.')
      return
    }

    const messageId = currentExecutionMessageIdsRef.current[targetSessionId]
    console.log('[DEBUG handleCancel] messageId from ref is:', messageId)
    console.log(
      '[DEBUG handleCancel] All current execution message IDs in ref:',
      currentExecutionMessageIdsRef.current
    )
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
  }

  return {
    isLoading,
    isCompressingContext,
    handleSend,
    handleCancel
  }
}
