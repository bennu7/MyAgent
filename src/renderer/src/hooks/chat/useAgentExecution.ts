import { useState, useRef } from 'react'
import { Message, ToolCall } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useAgentAbort } from './useAgentAbort'
import { useAgentStreaming } from './useAgentStreaming'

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

  // 1. Hook composition for streaming listeners
  useAgentStreaming({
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
  })

  // 2. Hook composition for abort handling
  const { handleCancel } = useAgentAbort({
    activeSessionId,
    currentExecutionMessageIdsRef,
    activeAssistantMsgIdsRef,
    setSessionRunning,
    setCompressingSessions,
    updateSessionMessages
  })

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

  return {
    isLoading,
    isCompressingContext,
    handleSend,
    handleCancel
  }
}
export default useAgentExecution
