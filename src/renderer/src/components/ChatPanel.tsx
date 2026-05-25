import { memo, useMemo, useState, useEffect, useRef } from 'react'
import { useAgents, useSettings } from '../hooks/useStores'
import { useProjects } from '../hooks/useStores'
import { useChatHistory } from '../hooks/useChatHistory'
import AgentDropdown from './dropdowns/AgentDropdown'
import ModelDropdown from './dropdowns/ModelDropdown'
import ToolCallsAccordion from './ToolCallsAccordion'
import MarkdownResponse from './MarkdownResponse'

interface ToolCall {
  id: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: 'executing' | 'completed' | 'failed'
}

interface Message {
  id: string
  role: 'user' | 'assistant' | 'tool'
  content: string
  agentName?: string
  timestamp: Date
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolStatus?: 'executing' | 'completed'
  step?: number
  toolCalls?: ToolCall[]
  inputTokens?: number
  outputTokens?: number
  isSummary?: boolean
  responseDurationMs?: number
}

interface Props {
  onOpenSettings: () => void
}

function estimateDraftTokens(text: string): number {
  if (!text.trim()) return 0
  if (/[\u{1F300}-\u{1FAFF}\u3040-\u30ff\u3400-\u9fff]/u.test(text)) {
    return Math.ceil(text.length * 1.33 * 1.15)
  }
  if (
    text.includes('```') ||
    ['const ', 'function ', 'import ', '=>', '{', '}'].some((hint) => text.includes(hint))
  ) {
    return Math.ceil((text.length / 3.2) * 1.15)
  }
  return Math.ceil((text.length / 3.5) * 1.15)
}

export default function ChatPanel({ onOpenSettings }: Props): React.JSX.Element {
  const { activeAgent } = useAgents()
  const { selectedModel, providers, markModelAsCongested, clearModelCongestion, availableModels } =
    useSettings()
  const { activeProject } = useProjects()
  const { loadHistory, clearHistory } = useChatHistory()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isShowPath, setIsShowPath] = useState<null | string>(null)
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  // track which dropdown is open to auto-close the other
  const [openDropdown, setOpenDropdown] = useState<'agent' | 'model' | null>(null)
  const [toolCallsMap, setToolCallsMap] = useState<Record<string, ToolCall[]>>({})
  const [currentExecutionMessageId, setCurrentExecutionMessageId] = useState<string | null>(null)
  const [lastTokenUsage, setLastTokenUsage] = useState<{
    inputTokens: number
    outputTokens: number
  } | null>(null)
  const [sessionTokenBase, setSessionTokenBase] = useState<{
    baseTokens: number
    contextLimit: number
    budget: number
  } | null>(null)
  const [isCompressingContext, setIsCompressingContext] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputTokenEstimate = useMemo(() => estimateDraftTokens(input), [input])

  const sessionName = 'MyAgent Session'

  // Load chat history when project or agent changes
  useEffect(() => {
    const loadChatHistory = async () => {
      if (activeProject?.id && activeAgent?.id) {
        const history = await loadHistory(activeProject.id, activeAgent.id, activeAgent.name)
        setMessages(history)

        // Find last assistant message that has token info
        const lastAssistantMsg = [...history]
          .reverse()
          .find(
            (msg) =>
              msg.role === 'assistant' &&
              msg.inputTokens !== undefined &&
              msg.outputTokens !== undefined
          )

        if (lastAssistantMsg) {
          setLastTokenUsage({
            inputTokens: lastAssistantMsg.inputTokens!,
            outputTokens: lastAssistantMsg.outputTokens!
          })
        } else {
          setLastTokenUsage(null)
        }
      } else {
        setMessages([])
        setLastTokenUsage(null)
      }
    }
    loadChatHistory()
  }, [activeProject?.id, activeAgent?.id, loadHistory])

  useEffect(() => {
    const loadSessionTokenBase = async () => {
      if (!activeProject?.id || !activeAgent?.id || !selectedModel) {
        setSessionTokenBase(null)
        return
      }

      try {
        const result = await window.api.token.getSessionBaseSize({
          projectId: activeProject.id,
          agentId: activeAgent.id,
          model: selectedModel
        })
        if (result.success) {
          setSessionTokenBase({
            baseTokens: result.baseTokens,
            contextLimit: result.contextLimit,
            budget: result.budget
          })
        }
      } catch (error) {
        console.error('Failed to load session token size:', error)
      }
    }

    loadSessionTokenBase()
  }, [activeProject?.id, activeAgent?.id, selectedModel, messages.length])

  // Load tool calls for assistant messages
  useEffect(() => {
    const loadToolCalls = async () => {
      if (!activeProject?.id) return

      const newToolCallsMap: Record<string, ToolCall[]> = {}

      // Load tool calls for each assistant message
      for (const msg of messages) {
        if (msg.role === 'assistant' && !toolCallsMap[msg.id]) {
          try {
            const toolCalls = (await window.electron.ipcRenderer.invoke('tool-call:list', {
              conversationId: msg.id,
              projectId: activeProject.id
            })) as any[]

            if (toolCalls && Array.isArray(toolCalls) && toolCalls.length > 0) {
              newToolCallsMap[msg.id] = toolCalls.map((tc: any) => ({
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
            }
          } catch (error) {
            console.error(`Failed to load tool calls for message ${msg.id}:`, error)
          }
        }
      }

      if (Object.keys(newToolCallsMap).length > 0) {
        setToolCallsMap((prev) => ({ ...prev, ...newToolCallsMap }))
      }
    }

    loadToolCalls()
  }, [messages, activeProject?.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  const handleSend = async (): Promise<void> => {
    if (!input.trim() || isLoading) return

    const hasApiKey = Object.values(providers).some((p) => p.apiKey)
    if (!hasApiKey) {
      onOpenSettings()
      return
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date()
    }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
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
            setToolCallsMap((prev) => ({
              ...prev,
              [assistantMsgId]: Object.values(toolCallsDuringExecution)
            }))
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
              setToolCallsMap((prev) => ({
                ...prev,
                [assistantMsgId]: Object.values(toolCallsDuringExecution)
              }))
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
          }
        }
      )

      const unsubscribeStreamEnd = window.api.agent.onStreamEnd(
        async (data: {
          messageId: string
          assistantId?: string
          usage?: { inputTokens: number; outputTokens: number }
          durationMs?: number
        }) => {
          if (data.messageId === userMsg.id) {
            unsubscribeStream()
            unsubscribeStreamEnd()
            unsubscribeToolCall()
            unsubscribeToolCallComplete()
            unsubscribeCompressing()
            unsubscribeCompressed()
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
                    setToolCallsMap((prev) => ({
                      ...prev,
                      [persistedAssistantId]: formattedToolCalls
                    }))
                  }
                } catch (error) {
                  console.error('Failed to load tool calls:', error)
                }
              }
            }
          }
        }
      )

      // Execute agent
      await window.api.agent.execute(agentId, userMsg.content, selectedModel, {
        projectId: activeProject?.id,
        messageId: userMsg.id
      })
    } catch (err) {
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
      if (activeProject?.id && activeAgent?.id) {
        window.api.conversation
          .save({
            id: errorMsg.id,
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* ── TopBar ─────────────────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 16px',
          borderBottom: '1px solid #27272a',
          background: 'rgba(24,24,27,0.4)',
          flexShrink: 0
        }}
      >
        {/* Left: session name + subtitle */}
        <div>
          <p style={{ fontSize: 13, fontWeight: 500, color: '#f4f4f5', lineHeight: 1.3 }}>
            {sessionName}
          </p>
          <p style={{ fontSize: 11, color: '#71717a', lineHeight: 1.3, marginTop: 1 }}>
            {/* {buildSubtitle(agents, selectedModel)} */}
            {selectedModel.split('/')[1]}
          </p>
        </div>

        {/* Right: Clear + Download + Maximize icon buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {/* Show/Hide Path */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
            onMouseEnter={() => {
              if (activeProject?.path) {
                setIsShowPath(activeProject.path)
              }
            }}
            onMouseLeave={() => {
              setIsShowPath(null)
            }}
          >
            <button
              title={activeProject?.path || 'No project selected'}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: 6,
                background: 'transparent',
                border: '0.5px solid #2a2a2a',
                color: '#71717a',
                cursor: 'pointer',
                padding: 0
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
                ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
                ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </button>

            {/* Path Tooltip - Show on hover */}
            {isShowPath && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: 8,
                  padding: '8px 12px',
                  backgroundColor: '#1a1a1a',
                  border: '1px solid #333',
                  borderRadius: 6,
                  color: '#e4e4e7',
                  fontSize: '12px',
                  fontFamily: 'monospace',
                  whiteSpace: 'nowrap',
                  zIndex: 50,
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                  maxWidth: '400px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
              >
                {isShowPath}
              </div>
            )}
          </div>

          {/* Clear history */}
          <div style={{ position: 'relative' }}>
            <button
              title="Clear chat history"
              onClick={() => setShowClearConfirm(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: 6,
                background: 'transparent',
                border: '0.5px solid #2a2a2a',
                color: '#71717a',
                cursor: 'pointer'
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
                ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
                ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
              }}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="3 6 5 4 21 4" />
                <path d="M19 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4m3 0v-1a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
                <line x1="10" y1="11" x2="10" y2="17" />
                <line x1="14" y1="11" x2="14" y2="17" />
              </svg>
            </button>

            {/* Clear confirmation dialog */}
            {showClearConfirm && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: 8,
                  backgroundColor: '#1a1a1a',
                  border: '1px solid #333',
                  borderRadius: 8,
                  padding: '12px 16px',
                  zIndex: 50,
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                  minWidth: '220px'
                }}
              >
                <p
                  style={{
                    color: '#e4e4e7',
                    fontSize: '13px',
                    marginBottom: '12px',
                    fontWeight: 500
                  }}
                >
                  Clear chat history?
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    onClick={async () => {
                      if (activeProject?.id && activeAgent?.id) {
                        await clearHistory(activeProject.id, activeAgent.id)
                        setMessages([])
                        setLastTokenUsage(null)
                      }
                      setShowClearConfirm(false)
                    }}
                    style={{
                      flex: 1,
                      padding: '6px 12px',
                      borderRadius: 4,
                      border: 'none',
                      backgroundColor: '#ef4444',
                      color: 'white',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'background-color 0.2s'
                    }}
                    onMouseEnter={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = '#dc2626'
                    }}
                    onMouseLeave={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = '#ef4444'
                    }}
                  >
                    Delete
                  </button>
                  <button
                    onClick={() => setShowClearConfirm(false)}
                    style={{
                      flex: 1,
                      padding: '6px 12px',
                      borderRadius: 4,
                      border: '1px solid #333',
                      backgroundColor: 'transparent',
                      color: '#a1a1aa',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                    onMouseEnter={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = '#222'
                      ;(e.currentTarget as HTMLButtonElement).style.color = '#e4e4e7'
                    }}
                    onMouseLeave={(e) => {
                      ;(e.currentTarget as HTMLButtonElement).style.backgroundColor = 'transparent'
                      ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Download */}
          <div style={{ position: 'relative' }}>
            <button
              title="Download"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: 6,
                background: 'transparent',
                border: '0.5px solid #2a2a2a',
                color: '#71717a',
                cursor: 'not-allowed'
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
                ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
                ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
              }}
              disabled
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>

            {/* Coming soon tooltip - Download */}
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: 8,
                padding: '6px 10px',
                backgroundColor: '#1a1a1a',
                border: '1px solid #333',
                borderRadius: 4,
                color: '#a1a1aa',
                fontSize: '11px',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                zIndex: 50,
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                opacity: 0,
                pointerEvents: 'none',
                transition: 'opacity 0.2s'
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLDivElement).style.opacity = '1'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLDivElement).style.opacity = '0'
              }}
            >
              Coming soon
            </div>
          </div>

          {/* Maximize */}
          <div style={{ position: 'relative' }}>
            <button
              title="Maximize"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 28,
                height: 28,
                borderRadius: 6,
                background: 'transparent',
                border: '0.5px solid #2a2a2a',
                color: '#71717a',
                cursor: 'not-allowed'
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
                ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
                ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
              }}
              disabled
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="15 3 21 3 21 9" />
                <polyline points="9 21 3 21 3 15" />
                <line x1="21" y1="3" x2="14" y2="10" />
                <line x1="3" y1="21" x2="10" y2="14" />
              </svg>
            </button>

            {/* Coming soon tooltip - Maximize */}
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: 8,
                padding: '6px 10px',
                backgroundColor: '#1a1a1a',
                border: '1px solid #333',
                borderRadius: 4,
                color: '#a1a1aa',
                fontSize: '11px',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                zIndex: 50,
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                opacity: 0,
                pointerEvents: 'none',
                transition: 'opacity 0.2s'
              }}
              onMouseEnter={(e) => {
                ;(e.currentTarget as HTMLDivElement).style.opacity = '1'
              }}
              onMouseLeave={(e) => {
                ;(e.currentTarget as HTMLDivElement).style.opacity = '0'
              }}
            >
              Coming soon
            </div>
          </div>
        </div>
      </div>

      {/* ── Messages area ──────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-700/10 flex items-center justify-center mb-4 border border-emerald-500/10">
              <span className="text-3xl">🤖</span>
            </div>
            <h2 className="text-lg font-semibold text-zinc-300 mb-1">MyAgent</h2>
            <p className="text-sm text-zinc-600 max-w-xs mb-4">
              AI Engineering Workspace — pilih agent dan mulai berikan perintah.
            </p>
            {!Object.values(providers).some((p) => p.apiKey) && (
              <button
                onClick={onOpenSettings}
                className="px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-medium hover:bg-amber-500/15 transition-colors"
              >
                ⚠ Konfigurasi API Key untuk mulai
              </button>
            )}
          </div>
        )}

        {messages.map((msg) => (
          <MessageItem key={msg.id} msg={msg} toolCalls={toolCallsMap[msg.id]} />
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-zinc-800/80 border border-zinc-700/50">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                  style={{ animationDelay: '0.3s' }}
                />
                <span className="text-xs text-zinc-500 ml-2">
                  {isCompressingContext ? 'Mengompresi sejarah percakapan...' : 'Thinking...'}
                </span>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ── InputBar ───────────────────────────────────────────── */}
      <div
        style={{
          padding: '12px 16px',
          borderTop: '1px solid #27272a',
          background: 'rgba(24,24,27,0.4)',
          flexShrink: 0
        }}
      >
        {/* Textarea */}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Berikan perintah kepada agent..."
          disabled={isLoading}
          rows={3}
          style={{
            width: '100%',
            background: '#111',
            border: '0.5px solid #2a2a2a',
            borderRadius: 8,
            padding: '10px 12px',
            color: '#f4f4f5',
            fontSize: 13,
            resize: 'none',
            outline: 'none',
            fontFamily: 'inherit',
            lineHeight: 1.5,
            boxSizing: 'border-box'
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = '#3f3f46'
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = '#2a2a2a'
          }}
        />

        {/* Meta row: AgentDropdown + ModelDropdown + token counter */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginTop: 8,
            position: 'relative'
          }}
        >
          <AgentDropdown onOpen={() => setOpenDropdown('agent')} />
          <ModelDropdown onOpen={() => setOpenDropdown('model')} />
          <TokenUsageIndicator
            modelName={selectedModel}
            availableModels={availableModels}
            usage={lastTokenUsage}
            sessionBase={sessionTokenBase}
            inputTokens={inputTokenEstimate}
          />
          <span
            style={{
              fontSize: 11,
              color: '#52525b',
              marginLeft: 'auto'
            }}
          >
            {inputTokenEstimate > 0 ? `~${inputTokenEstimate} tokens` : ''}
          </span>

          {/* Send button */}
          <button
            onClick={isLoading ? handleCancel : handleSend}
            disabled={isLoading ? false : !input.trim()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 6,
              background: isLoading ? '#ef4444' : input.trim() ? '#10b981' : '#1a1a1a',
              border: '0.5px solid #2a2a2a',
              color: isLoading || (input.trim() && !isLoading) ? '#fff' : '#3f3f46',
              cursor: isLoading || (input.trim() && !isLoading) ? 'pointer' : 'not-allowed',
              transition: 'background 0.15s, color 0.15s',
              flexShrink: 0
            }}
            title={isLoading ? 'Cancel execution' : 'Send message'}
          >
            {isLoading ? (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              </svg>
            ) : (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            )}
          </button>
        </div>
        {/* suppress unused variable warning */}
        {openDropdown === null && null}
      </div>
    </div>
  )
}

const MessageItem = memo(function MessageItem({
  msg,
  toolCalls
}: {
  msg: Message
  toolCalls?: ToolCall[]
}): React.JSX.Element {
  return (
    <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      {msg.role === 'tool' ? (
        <div className="max-w-[80%] px-3 py-2 rounded-lg text-xs bg-blue-950/40 border border-blue-900/50 text-blue-300">
          <div className="flex items-center gap-2 mb-1">
            {msg.toolStatus === 'executing' ? (
              <>
                <span className="w-1 h-1 rounded-full bg-blue-400 animate-pulse" />
                <span className="font-mono font-semibold">{msg.toolName}</span>
                <span className="text-blue-500/70">executing...</span>
              </>
            ) : (
              <>
                <span className="w-1 h-1 rounded-full bg-green-400" />
                <span className="font-mono font-semibold">{msg.toolName}</span>
                <span className="text-green-500/70">completed</span>
              </>
            )}
          </div>
          <div className="text-[10px] text-blue-400/80 font-mono mb-1">Step {msg.step}</div>
          {msg.toolArgs && (
            <div className="text-[10px] text-blue-300/60 mb-1">
              Args: {JSON.stringify(msg.toolArgs).substring(0, 100)}...
            </div>
          )}
          {msg.toolStatus === 'completed' && msg.content && (
            <details className="mt-1">
              <summary className="cursor-pointer text-blue-400 hover:text-blue-300">
                Show result
              </summary>
              <pre className="mt-1 text-[9px] bg-black/30 p-1 rounded overflow-auto max-h-32">
                {msg.content}
              </pre>
            </details>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2 max-w-[80%]">
          {msg.role === 'assistant' && toolCalls && toolCalls.length > 0 && (
            <ToolCallsAccordion toolCalls={toolCalls} />
          )}

          <div
            className={`px-4 py-3 rounded-2xl text-sm leading-relaxed break-words [word-break:break-word] ${
              msg.role === 'user'
                ? 'bg-emerald-600/20 text-emerald-100 rounded-br-md border border-emerald-500/20'
                : 'bg-zinc-800/80 text-zinc-300 rounded-bl-md border border-zinc-700/50'
            }`}
          >
            {msg.role === 'assistant' && msg.agentName && (
              <p className="text-[10px] uppercase tracking-wider text-emerald-500/70 font-medium mb-2">
                {msg.agentName}
              </p>
            )}
            {msg.role === 'assistant' ? (
              <div className="mb-2">
                <MarkdownResponse content={msg.content} />
              </div>
            ) : (
              <p className="whitespace-pre-wrap">{msg.content}</p>
            )}
            <div className="flex items-center justify-between gap-3 text-[10px] text-zinc-600 mt-2">
              <span>{formatDeviceTime(msg.timestamp)}</span>
              {msg.role === 'assistant' && formatResponseDuration(msg.responseDurationMs) && (
                <span>AI {formatResponseDuration(msg.responseDurationMs)}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
})

function formatResponseDuration(durationMs?: number): string | null {
  if (durationMs === undefined) return null

  const totalSeconds = Math.max(0, Math.round(durationMs / 100) / 10)
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`
  }

  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Math.round(totalSeconds % 60)
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function formatDeviceTime(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

function TokenUsageIndicator({
  modelName,
  availableModels,
  usage,
  sessionBase,
  inputTokens
}: {
  modelName: string
  availableModels: any[]
  usage: { inputTokens: number; outputTokens: number } | null
  sessionBase: { baseTokens: number; contextLimit: number; budget: number } | null
  inputTokens: number
}) {
  const [hovered, setHovered] = useState(false)

  if (!usage && !sessionBase) return null

  const getContextWindow = (mName: string, models: any[]): number => {
    const found = models.find((m) => m.name === mName)
    if (found?.contextWindow) {
      return found.contextWindow
    }
    const lowerName = mName.toLowerCase()
    if (lowerName.includes('gemini')) {
      if (lowerName.includes('pro')) {
        return 2097152
      }
      return 1048576
    }
    if (lowerName.includes('gpt') || lowerName.includes('o1') || lowerName.includes('o3')) {
      if (
        lowerName.includes('o3-mini') ||
        (lowerName.includes('o1') && !lowerName.includes('mini'))
      ) {
        return 200000
      }
      return 128000
    }
    if (lowerName.includes('claude-3-5') || lowerName.includes('claude-3')) {
      return 200000
    }
    if (lowerName.includes('llama-3')) {
      if (
        lowerName.includes('128k') ||
        lowerName.includes('70b') ||
        lowerName.includes('8b') ||
        lowerName.includes('405b')
      ) {
        return 128000
      }
      return 8192
    }
    if (lowerName.includes('mistral') || lowerName.includes('mixtral')) {
      return 32768
    }
    if (lowerName.includes('deepseek')) {
      return 64000
    }
    return 128000
  }

  const contextWindow = sessionBase?.contextLimit || getContextWindow(modelName, availableModels)
  const totalTokens = sessionBase
    ? sessionBase.baseTokens + inputTokens
    : (usage?.inputTokens || 0) + (usage?.outputTokens || 0)
  const percentage = Math.min(100, Math.max(0, (totalTokens / contextWindow) * 100))

  let strokeColor = '#10b981'
  if (percentage > 80) {
    strokeColor = '#ef4444'
  } else if (percentage > 50) {
    strokeColor = '#f59e0b'
  }

  const radius = 6
  const strokeWidth = 1.8
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (percentage / 100) * circumference

  const foundModel = availableModels.find((m) => m.name === modelName)
  const displayName =
    foundModel?.displayName?.replace('models/', '') || modelName.replace('models/', '')

  const formatNum = (num: number) => num.toLocaleString('en-US')

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 18,
        height: 18,
        cursor: 'pointer'
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.08)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.35s ease' }}
        />
      </svg>

      {hovered && (
        <div
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 230,
            padding: 10,
            borderRadius: 8,
            border: '1.5px solid rgba(63, 63, 70, 0.4)',
            backgroundColor: 'rgba(9, 9, 11, 0.95)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
            zIndex: 1000,
            pointerEvents: 'none',
            color: '#f4f4f5',
            fontFamily: 'inherit',
            display: 'flex',
            flexDirection: 'column',
            gap: 6
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#e4e4e7',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: 150
              }}
              title={displayName}
            >
              {displayName}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: strokeColor
              }}
            >
              {percentage.toFixed(1)}%
            </span>
          </div>

          <div style={{ height: 1, background: 'rgba(63, 63, 70, 0.4)' }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Session Base:</span>
              <span style={{ fontWeight: 500 }}>
                {formatNum(sessionBase?.baseTokens || usage?.inputTokens || 0)} tkn
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Draft Input:</span>
              <span style={{ fontWeight: 500 }}>{formatNum(inputTokens)} tkn</span>
            </div>
            {usage && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a1a1aa' }}>Last Response:</span>
                <span style={{ fontWeight: 500 }}>{formatNum(usage.outputTokens)} tkn</span>
              </div>
            )}
            {sessionBase && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a1a1aa' }}>Safe Budget:</span>
                <span style={{ fontWeight: 500 }}>{formatNum(sessionBase.budget)} tkn</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
              <span style={{ color: '#e4e4e7', fontWeight: 500 }}>Estimated Context:</span>
              <span style={{ fontWeight: 600 }}>{formatNum(totalTokens)} tkn</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Context Limit:</span>
              <span style={{ color: '#d4d4d8' }}>{formatNum(contextWindow)} tkn</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
