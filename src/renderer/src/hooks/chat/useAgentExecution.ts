import { useState, useRef, useEffect } from 'react'
import { Message, ToolCall } from '../../types/chat'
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
  setMessages,
  setLastTokenUsage,
  setLiveToolCalls,
  replacePersistedToolCalls,
  markModelAsCongested,
  clearModelCongestion,
  onOpenSettings,
  refreshTokenBase
}: AgentExecutionOptions) {
  const [isLoading, setIsLoading] = useState(false)
  const [isCompressingContext, setIsCompressingContext] = useState(false)
  const [currentExecutionMessageId, setCurrentExecutionMessageId] = useState<string | null>(null)

  const unsubscribersRef = useRef<Array<() => void>>([])

  const cleanupListeners = () => {
    unsubscribersRef.current.forEach((fn) => fn())
    unsubscribersRef.current = []
  }

  // Cleanup listeners on unmount
  useEffect(() => {
    return () => cleanupListeners()
  }, [])

  const handleSend = async (inputVal: string, clearInput: () => void): Promise<void> => {
    if (!inputVal.trim() || isLoading || !activeSessionId) return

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
      // Bersihkan karakter baris baru agar judul tetap rapi satu baris
      const cleanTitle = rawTitle.replace(/\r?\n|\r/g, ' ')
      useChatSessionStore.getState().renameSession(activeSessionId, cleanTitle)
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: inputVal.trim(),
      timestamp: new Date()
    }
    setMessages((prev) => [...prev, userMsg])
    clearInput()
    setIsLoading(true)
    setCurrentExecutionMessageId(userMsg.id)
    const responseStartedAt = Date.now()

    // Create assistant message placeholder untuk streaming
    const assistantMsgId = crypto.randomUUID()
    const assistantMsg: Message = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      agentName: activeAgent?.name || 'Executor',
      timestamp: new Date()
    }
    setMessages((prev) => [...prev, assistantMsg])

    try {
      const agentId = activeAgent?.id || 'executor-agent'

      // Setup streaming listeners
      const unsubscribeStream = window.api.agent.onStream(
        (data: { chunk: string; messageId: string }) => {
          if (data.messageId === userMsg.id) {
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantMsgId ? { ...msg, content: msg.content + data.chunk } : msg
              )
            )
          }
        }
      )

      // Track tool calls during execution
      const toolCallsDuringExecution: Record<string, ToolCall> = {}

      const unsubscribeToolCall = window.api.agent.onToolCall(
        (data: {
          step: number
          toolName: string
          toolArgs: Record<string, unknown>
          messageId: string
          status: 'executing'
        }) => {
          if (data.messageId === userMsg.id) {
            const toolCallId = `tool-${data.step}-${data.toolName}`
            toolCallsDuringExecution[toolCallId] = {
              id: toolCallId,
              step: data.step,
              toolName: data.toolName,
              toolArgs: data.toolArgs,
              status: 'executing'
            }
            // Update tool calls map to show executing state
            setLiveToolCalls(assistantMsgId, Object.values(toolCallsDuringExecution))
          }
        }
      )

      const unsubscribeToolCallComplete = window.api.agent.onToolCallComplete(
        (data: {
          step: number
          toolName: string
          toolArgs: Record<string, unknown>
          messageId: string
          status: 'completed'
          result: unknown
        }) => {
          if (data.messageId === userMsg.id) {
            const toolCallId = `tool-${data.step}-${data.toolName}`
            if (toolCallsDuringExecution[toolCallId]) {
              toolCallsDuringExecution[toolCallId].status = 'completed'
              toolCallsDuringExecution[toolCallId].toolResult = data.result
              // Update tool calls map to show completed state
              setLiveToolCalls(assistantMsgId, Object.values(toolCallsDuringExecution))
            }
          }
        }
      )

      const unsubscribeCompressing = window.api.agent.onCompressing(
        (data: { messageId: string; status: 'started' }) => {
          if (data.messageId === userMsg.id) {
            setIsCompressingContext(true)
          }
        }
      )

      const unsubscribeCompressed = window.api.agent.onCompressed(
        (data: { messageId: string; status: 'completed' }) => {
          if (data.messageId === userMsg.id) {
            setIsCompressingContext(false)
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
          stoppedReason?: 'completed' | 'max_steps'
          steps?: number
          maxSteps?: number
        }) => {
          if (data.messageId === userMsg.id) {
            cleanupListeners()
            setIsCompressingContext(false)

            // Clear model congestion since stream successfully completed
            clearModelCongestion(selectedModel)

            if (data.usage) {
              setLastTokenUsage({
                inputTokens: data.usage.inputTokens,
                outputTokens: data.usage.outputTokens
              })
            }

            // Update assistant message ID and response duration
            const responseDurationMs = data.durationMs ?? Date.now() - responseStartedAt
            const newAssistantId = data.assistantId
            setMessages((prev) =>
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

            if (data.assistantId) {
              const persistedAssistantId = data.assistantId
              // Load tool calls from database for the assistant message to get final state
              if (activeProject?.id) {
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
                      status: tc.status
                    }))

                    // Update with database version (authoritative source)
                    replacePersistedToolCalls(persistedAssistantId, formattedToolCalls)
                  }
                } catch (error) {
                  console.error('Failed to load tool calls:', error)
                }
              }
            }

            refreshTokenBase?.()
          }
        }
      )

      unsubscribersRef.current = [
        unsubscribeStream,
        unsubscribeToolCall,
        unsubscribeToolCallComplete,
        unsubscribeCompressing,
        unsubscribeCompressed,
        unsubscribeStreamEnd
      ]

      // Execute agent
      await window.api.agent.execute(agentId, userMsg.content, selectedModel, {
        projectId: activeProject?.id,
        messageId: userMsg.id,
        sessionId: activeSessionId
      })
    } catch (err) {
      cleanupListeners()
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      // Check for rate limit keywords to mark model as congested
      if (
        errMsg.includes('429') ||
        errMsg.toLowerCase().includes('rate-limit') ||
        errMsg.toLowerCase().includes('rate-limited') ||
        errMsg.toLowerCase().includes('temporarily rate-limited')
      ) {
        markModelAsCongested(selectedModel, errMsg)
      }

      // Remove placeholder dan add error message
      setMessages((prev) => prev.filter((msg) => msg.id !== assistantMsgId))
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${errMsg}`,
        agentName: 'System',
        timestamp: new Date()
      }
      setMessages((prev) => [...prev, errorMsg])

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
    } finally {
      setIsLoading(false)
      setCurrentExecutionMessageId(null)
      setIsCompressingContext(false)
    }
  }

  const handleCancel = async (): Promise<void> => {
    if (!currentExecutionMessageId) return

    try {
      cleanupListeners()
      await window.api.agent.stop(currentExecutionMessageId)
      // Remove placeholder assistant message
      setMessages((prev) => prev.filter((msg) => msg.role !== 'assistant' || msg.content !== ''))
    } catch (err) {
      console.error('Failed to cancel execution:', err)
    } finally {
      setIsLoading(false)
      setCurrentExecutionMessageId(null)
    }
  }

  return {
    isLoading,
    isCompressingContext,
    handleSend,
    handleCancel
  }
}
