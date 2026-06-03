import { useState, useEffect, useRef } from 'react'
import { useAgents, useSettings, useProjects } from '../../hooks/useStores'
import { useChatHistory } from '../../hooks/useChatHistory'
import { Message } from '../../types/chat'
import ChatTopBar from './ChatTopBar'
import ChatMessageList from './ChatMessageList'
import ChatInputBar from './ChatInputBar'
import { useSessionTokens } from '../../hooks/chat/useSessionTokens'
import { useChatToolCalls } from '../../hooks/chat/useChatToolCalls'
import { useAgentExecution } from '../../hooks/chat/useAgentExecution'
import { useChatSessionStore } from '../../stores/chat-session-store'
import TerminalPane from '../terminal/TerminalPane'
import SelectTerminalModal from './SelectTerminalModal'

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../ui/resizable'

interface Props {
  onOpenSettings: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

export default function ChatPanel({
  onOpenSettings,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const { activeAgent } = useAgents()
  const { selectedModel, providers, markModelAsCongested, clearModelCongestion, availableModels } =
    useSettings()
  const { activeProject } = useProjects()
  const { loadHistory, clearHistory } = useChatHistory()

  const { sessions, activeSessionId } = useChatSessionStore()

  const [messages, setMessages] = useState<Message[]>([])
  const [openDropdown, setOpenDropdown] = useState<'agent' | 'model' | null>(null)
  const [lastTokenUsage, setLastTokenUsage] = useState<{
    inputTokens: number
    outputTokens: number
  } | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const prevSessionIdRef = useRef<string | null>(null)
  const prevMessageCountRef = useRef<number>(0)

  const [showRightTerminal, setShowRightTerminal] = useState(false)
  const [embeddedSessionId, setEmbeddedSessionId] = useState<string | null>(null)
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<any[]>([])

  // Close sidebar terminal when project changes to avoid invalid project context
  useEffect(() => {
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
  }, [activeProject?.id])

  // Listen for Ctrl + ` keyboard shortcut to toggle terminal sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        handleToggleTerminal()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showRightTerminal, activeProject?.id, activeSessionsForSelect])

  const handleToggleTerminal = async () => {
    if (showRightTerminal) {
      setShowRightTerminal(false)
      setEmbeddedSessionId(null)
      return
    }

    if (!activeProject?.id) return

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')

      if (activeSessions.length === 0) {
        // Spawn session automatically
        const newSession = await window.api.terminal.spawn({
          projectId: activeProject.id,
          cwd: activeProject.path
        })
        setEmbeddedSessionId(newSession.id)
        const updatedList = await window.api.terminal.list(activeProject.id)
        setActiveSessionsForSelect(updatedList.filter((s) => s.status === 'active'))
        setShowRightTerminal(true)
      } else if (activeSessions.length === 1) {
        // Exactly 1 active -> show it
        setEmbeddedSessionId(activeSessions[0].id)
        setActiveSessionsForSelect(activeSessions)
        setShowRightTerminal(true)
      } else {
        // More than 1 active -> open selection dialog
        setActiveSessionsForSelect(activeSessions)
        setShowSelectModal(true)
      }
    } catch (err) {
      console.error('Failed to toggle terminal sidebar:', err)
    }
  }

  const openSelectionFromSidebar = async () => {
    if (!activeProject?.id) return
    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')
      setActiveSessionsForSelect(activeSessions)
      setShowSelectModal(true)
    } catch (err) {
      console.error('Failed to open selection from sidebar:', err)
    }
  }

  const handleSelectSession = (sessionId: string) => {
    setEmbeddedSessionId(sessionId)
    setShowRightTerminal(true)
    setShowSelectModal(false)
  }

  const handleCreateNewSessionFromModal = async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedSessionId(newSession.id)
      const list = await window.api.terminal.list(activeProject.id)
      setActiveSessionsForSelect(list.filter((s) => s.status === 'active'))
      setShowRightTerminal(true)
      setShowSelectModal(false)
    } catch (err) {
      console.error('Failed to spawn new session from modal:', err)
    }
  }

  const handleCloseSidebar = () => {
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
  }

  // Load chat history when activeSessionId changes
  useEffect(() => {
    const loadChatHistory = async () => {
      if (activeSessionId) {
        const history = await loadHistory(activeSessionId)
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
  }, [activeSessionId, loadHistory])

  // Hooks
  const { toolCallsMap, setLiveToolCalls, replacePersistedToolCalls } = useChatToolCalls({
    messages,
    projectId: activeProject?.id
  })

  const { input, setInput, sessionTokenBase, inputTokenEstimate, refreshTokenBase } =
    useSessionTokens({
      sessionId: activeSessionId,
      selectedModel,
      messageCount: messages.length
    })

  const { isLoading, isCompressingContext, handleSend, handleCancel } = useAgentExecution({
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
  })

  useEffect(() => {
    if (!activeSessionId) return

    const isSessionChanged = prevSessionIdRef.current !== activeSessionId
    prevSessionIdRef.current = activeSessionId

    if (isSessionChanged) {
      // Pindah sesi (atau proyek baru): Langsung posisikan scroll di bawah secara instan
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' })
    } else {
      // Di dalam sesi yang sama (pesan baru dikirim atau respon AI/streaming): Gunakan smooth scroll
      const hasNewMessages = messages.length > prevMessageCountRef.current
      if (hasNewMessages || isLoading) {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      }
    }

    prevMessageCountRef.current = messages.length
  }, [messages, isLoading, activeSessionId])

  const handleClearHistory = async () => {
    if (activeSessionId) {
      await clearHistory(activeSessionId)
      setMessages([])
      setLastTokenUsage(null)
      refreshTokenBase()
    }
  }

  const [isManualCompacting, setIsManualCompacting] = useState(false)

  const handleCompactCommand = async () => {
    if (!activeSessionId || !activeProject?.id || !activeAgent?.id) return

    setIsManualCompacting(true)
    try {
      const res = await window.api.conversation.compact({
        sessionId: activeSessionId,
        projectId: activeProject.id,
        agentId: activeAgent.id,
        selectedModel
      })

      if (res.success) {
        // Load history baru yang telah diringkas
        const history = await loadHistory(activeSessionId)
        setMessages(history)
        refreshTokenBase()
      } else {
        // Tampilkan pesan error system lokal ke riwayat chat
        const errorMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Error: ${res.error || 'Compression failed.'}`,
          agentName: 'System',
          timestamp: new Date()
        }
        setMessages((prev) => [...prev, errorMsg])
      }
    } catch (err: any) {
      console.error('Failed to compact session:', err)
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${err.message || 'An internal error occurred during compression.'}`,
        agentName: 'System',
        timestamp: new Date()
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setIsManualCompacting(false)
    }
  }

  const handleEditMessage = async (messageId: string, newContent: string) => {
    if (isLoading || isManualCompacting || !activeSessionId) return

    const trimmed = newContent.trim()
    if (!trimmed) return

    try {
      const res = await window.api.conversation.editAndTruncate({
        sessionId: activeSessionId,
        messageId
      })

      if (!res.success) {
        const errorMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Error: ${res.error || 'Failed to edit message.'}`,
          agentName: 'System',
          timestamp: new Date()
        }
        setMessages((prev) => [...prev, errorMsg])
        return
      }

      const history = await loadHistory(activeSessionId)
      setMessages(history)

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

      refreshTokenBase()
      await handleSend(trimmed, () => {})
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Unknown error'
      console.error('Failed to edit message:', err)
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${errMsg}`,
        agentName: 'System',
        timestamp: new Date()
      }
      setMessages((prev) => [...prev, errorMsg])
    }
  }

  const handleSendMessage = (overrideVal?: string) => {
    const rawVal = overrideVal !== undefined ? overrideVal : input
    const trimmed = rawVal.trim()
    if (trimmed.startsWith('/')) {
      if (trimmed === '/compact') {
        setInput('')
        handleCompactCommand()
      } else {
        const errorMsg: Message = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Error: Command "${trimmed}" not recognized. Currently only /compact is supported.`,
          agentName: 'System',
          timestamp: new Date()
        }
        setMessages((prev) => [...prev, errorMsg])
        setInput('')
      }
      return
    }

    handleSend(rawVal, () => setInput(''))
  }

  const hasApiKey = Object.values(providers).some((p: any) => p.apiKey)

  const activeSessionObj = sessions.find((s) => s.id === activeSessionId)
  const sessionName = activeSessionObj ? activeSessionObj.title : 'MyAgent Workspace'

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      <ChatTopBar
        sessionName={sessionName}
        modelName={selectedModel}
        projectPath={activeProject?.path}
        onClearHistory={handleClearHistory}
        showTerminal={showRightTerminal}
        onToggleTerminal={handleToggleTerminal}
        isSidebarCollapsed={isSidebarCollapsed}
        onExpandSidebar={onExpandSidebar}
      />

      <div className="flex-1 flex min-h-0 w-full overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          {/* Chat Messages & Input Panel */}
          <ResizablePanel id="chat-area-panel" defaultSize="75%" minSize="40%">
            <div className="flex-grow flex flex-col h-full min-w-0">
              <ChatMessageList
                messages={messages}
                toolCallsMap={toolCallsMap}
                isLoading={isLoading || isManualCompacting}
                isCompressingContext={isCompressingContext || isManualCompacting}
                hasApiKey={hasApiKey}
                messagesEndRef={messagesEndRef}
                onOpenSettings={onOpenSettings}
                onEditMessage={handleEditMessage}
              />

              <ChatInputBar
                input={input}
                isLoading={isLoading || isManualCompacting}
                inputTokenEstimate={inputTokenEstimate}
                sessionTokenBase={sessionTokenBase}
                lastTokenUsage={lastTokenUsage}
                selectedModel={selectedModel}
                availableModels={availableModels}
                onInputChange={setInput}
                onSend={handleSendMessage}
                onCancel={handleCancel}
                setOpenDropdown={setOpenDropdown}
              />
            </div>
          </ResizablePanel>

          {/* Right Side: Embedded Terminal Sidebar Panel */}
          {showRightTerminal && embeddedSessionId && (
            <>
              <ResizableHandle />
              <ResizablePanel
                id="terminal-area-panel"
                defaultSize={300}
                minSize={140}
                maxSize={640}
              >
                <div className="w-full h-full border-l border-border flex flex-col bg-background overflow-hidden">
                  {/* Sidebar Terminal Header */}
                  <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-panel shrink-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                      <span className="text-xs font-semibold font-mono truncate text-foreground">
                        {activeSessionsForSelect.find((s) => s.id === embeddedSessionId)?.title ||
                          'Terminal'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={openSelectionFromSidebar}
                        className="px-2 py-1 text-[10px] border border-border rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      >
                        Switch Session
                      </button>
                      <button
                        onClick={handleCloseSidebar}
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer text-xs"
                        title="Close Panel"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {/* Terminal Pane */}
                  <TerminalPane sessionId={embeddedSessionId} />
                </div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>

      {showSelectModal && (
        <SelectTerminalModal
          isOpen={showSelectModal}
          sessions={activeSessionsForSelect}
          onSelect={handleSelectSession}
          onCreateNew={handleCreateNewSessionFromModal}
          onClose={() => setShowSelectModal(false)}
        />
      )}

      {openDropdown === null && null}
    </div>
  )
}
