import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { useAgents, useSettings, useProjects } from '../../hooks/useStores'
import { useChatHistory } from '../../hooks/useChatHistory'
import { Message } from '../../types/chat'
import ChatTopBar from './ChatTopBar'
import ChatMessageList from './ChatMessageList'
import ChatInputBar from './ChatInputBar'
import ScrollToBottomButton from './ScrollToBottomButton'
import { isNearBottom, scrollContainerToBottom } from '../../lib/chat-scroll'
import { useSessionTokens } from '../../hooks/chat/useSessionTokens'
import { useChatToolCalls } from '../../hooks/chat/useChatToolCalls'
import { useAgentExecution } from '../../hooks/chat/useAgentExecution'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useSettingsStore } from '../../stores/settings-store'
import TerminalPane from '../terminal/TerminalPane'
import SelectTerminalModal from './SelectTerminalModal'

import { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../ui/resizable'
import {
  clampPanelWidth,
  TERMINAL_DEFAULT_PX,
  TERMINAL_MAX_PX,
  TERMINAL_MIN_PX
} from '../../lib/panel-layout-defaults'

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

  const { sessions, activeSessionId, messagesBySession, setSessionRunning } = useChatSessionStore()
  const activeSessionModel = useChatSessionStore(
    (state) => state.sessions.find((s) => s.id === state.activeSessionId)?.selected_model
  )
  const messages = activeSessionId ? messagesBySession[activeSessionId] || [] : []

  const setMessages = useCallback(
    (updater: React.SetStateAction<Message[]>) => {
      if (!activeSessionId) return
      useChatSessionStore.getState().updateSessionMessages(activeSessionId, (prev) => {
        const next = typeof updater === 'function' ? (updater as any)(prev) : updater

        if (next.length > prev.length) {
          const container = scrollContainerRef.current
          if (container && !isNearBottom(container)) {
            const lastMsg = next[next.length - 1]
            if (lastMsg && lastMsg.role === 'assistant') {
              setHasUnreadNewMessages(true)
            }
          }
        }

        return next
      })
    },
    [activeSessionId]
  )

  const [openDropdown, setOpenDropdown] = useState<'agent' | 'model' | null>(null)
  const [lastTokenUsage, setLastTokenUsage] = useState<{
    inputTokens: number
    outputTokens: number
  } | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const prevMessageCountRef = useRef<number>(0)
  const pendingSessionScrollRef = useRef<string | null>(null)
  const skipPinnedScrollRef = useRef(false)
  const scrollRafRef = useRef<number | null>(null)
  const [showScrollButton, setShowScrollButton] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [isFetchingMore, setIsFetchingMore] = useState(false)
  const [hasUnreadNewMessages, setHasUnreadNewMessages] = useState(false)

  const [showRightTerminal, setShowRightTerminal] = useState(false)
  const [embeddedSessionId, setEmbeddedSessionId] = useState<string | null>(null)
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<any[]>([])
  const terminalPanelRef = useRef<PanelImperativeHandle>(null)
  const lastTerminalWidthRef = useRef(TERMINAL_DEFAULT_PX)

  const getTerminalOpenWidthPx = useCallback(() => {
    const width =
      lastTerminalWidthRef.current >= TERMINAL_MIN_PX
        ? lastTerminalWidthRef.current
        : TERMINAL_DEFAULT_PX
    return clampPanelWidth(width, TERMINAL_MIN_PX, TERMINAL_MAX_PX)
  }, [])

  const closeTerminalPanel = useCallback(() => {
    const panel = terminalPanelRef.current
    if (panel) {
      const width = panel.getSize().inPixels
      if (width >= TERMINAL_MIN_PX) {
        lastTerminalWidthRef.current = width
      }
      if (!panel.isCollapsed()) {
        panel.collapse()
      }
    }
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
  }, [])

  const openTerminalPanel = useCallback(() => {
    const panel = terminalPanelRef.current
    if (!panel) return

    panel.expand()
    const target = getTerminalOpenWidthPx()
    if (Math.abs(panel.getSize().inPixels - target) >= 1) {
      panel.resize(target)
    }
  }, [getTerminalOpenWidthPx])

  // Close sidebar terminal when project changes to avoid invalid project context
  useEffect(() => {
    terminalPanelRef.current?.collapse()
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
    lastTerminalWidthRef.current = TERMINAL_DEFAULT_PX
  }, [activeProject?.id])

  useLayoutEffect(() => {
    if (showRightTerminal && embeddedSessionId) {
      void openTerminalPanel()
    }
  }, [showRightTerminal, embeddedSessionId, openTerminalPanel])

  useLayoutEffect(() => {
    if (!showRightTerminal) {
      terminalPanelRef.current?.collapse()
    }
  }, [])

  const handleToggleTerminal = useCallback(async () => {
    if (showRightTerminal) {
      closeTerminalPanel()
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
  }, [showRightTerminal, activeProject?.id, activeProject?.path, closeTerminalPanel])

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
  }, [handleToggleTerminal])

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
    closeTerminalPanel()
  }

  // Sync active session's model to settings store or initialize it
  useEffect(() => {
    if (activeSessionId) {
      const { selectedModel, setSelectedModel } = useSettingsStore.getState()
      if (activeSessionModel) {
        if (selectedModel !== activeSessionModel) {
          setSelectedModel(activeSessionModel)
        }
      } else {
        // Initialize the session's model with the currently active global model
        useChatSessionStore.getState().updateSessionModel(activeSessionId, selectedModel)
      }
    }
  }, [activeSessionId, activeSessionModel])

  // Load chat history when activeSessionId changes
  useEffect(() => {
    const loadChatHistory = async () => {
      if (activeSessionId) {
        // ISSUE-042 Protection: If background session is still running, do not overwrite Zustand messages cache with outdated SQLite data
        const isRunning = !!useChatSessionStore.getState().runningSessionIds[activeSessionId]
        const cachedMsgs = useChatSessionStore.getState().messagesBySession[activeSessionId] || []
        const hasCachedMessages = cachedMsgs.length > 0

        if (isRunning && hasCachedMessages) {
          setHasMore(cachedMsgs.length >= 30)
          setHasUnreadNewMessages(false)
          // Set last token usage based on cached assistant messages
          const lastAssistantMsg = [...cachedMsgs]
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
          return
        }

        const history = await loadHistory(activeSessionId, { limit: 30 })
        setHasMore(history.length === 30)
        setHasUnreadNewMessages(false)
        pendingSessionScrollRef.current = activeSessionId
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

  const syncScrollButtonVisibility = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el || messages.length === 0) {
      setShowScrollButton(false)
      return
    }
    setShowScrollButton(!isNearBottom(el))
  }, [messages.length])

  const fetchMoreHistory = useCallback(async () => {
    if (!activeSessionId || isFetchingMore || !hasMore || messages.length === 0) return

    const oldestMsg = messages[0]
    if (!oldestMsg) return

    setIsFetchingMore(true)
    const oldestTimeStr = oldestMsg.timestamp.toISOString().replace('T', ' ').substring(0, 19)

    try {
      const olderMessages = await loadHistory(activeSessionId, {
        limit: 30,
        beforeId: oldestMsg.id,
        beforeCreatedAt: oldestTimeStr
      })

      if (olderMessages.length < 30) {
        setHasMore(false)
      }

      if (olderMessages.length > 0) {
        const container = scrollContainerRef.current
        if (container) {
          const oldScrollHeight = container.scrollHeight
          const oldScrollTop = container.scrollTop

          setMessages((prev) => [...olderMessages, ...prev])

          requestAnimationFrame(() => {
            const newScrollHeight = container.scrollHeight
            container.scrollTop = newScrollHeight - oldScrollHeight + oldScrollTop
          })
        } else {
          setMessages((prev) => [...olderMessages, ...prev])
        }
      }
    } catch (err) {
      console.error('Failed to load more history:', err)
    } finally {
      setIsFetchingMore(false)
    }
  }, [activeSessionId, isFetchingMore, hasMore, messages, loadHistory, setMessages])

  const handleMessageListScroll = useCallback(() => {
    syncScrollButtonVisibility()

    const el = scrollContainerRef.current
    if (el) {
      if (el.scrollTop < 50) {
        void fetchMoreHistory()
      }
      if (isNearBottom(el)) {
        setHasUnreadNewMessages(false)
      }
    }
  }, [syncScrollButtonVisibility, fetchMoreHistory])

  const handleScrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return

    setHasUnreadNewMessages(false)
    setShowScrollButton(false)

    // Scroll smooth first
    scrollContainerToBottom(container, 'smooth')

    // Re-scroll after heights computed (content-visibility items)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const isStillNotAtBottom = !isNearBottom(container, 50)
        if (isStillNotAtBottom) {
          scrollContainerToBottom(container, 'auto')
        }
      })
    })
  }, [])

  const schedulePinnedScroll = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current)
      }
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null
        const el = scrollContainerRef.current
        if (!el || !isNearBottom(el)) return
        scrollContainerToBottom(el, behavior)
        syncScrollButtonVisibility()
      })
    },
    [syncScrollButtonVisibility]
  )

  useEffect(() => {
    return () => {
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current)
      }
    }
  }, [])

  // Scroll to bottom as soon as the user switches session (before async history load)
  useLayoutEffect(() => {
    if (!activeSessionId) return
    pendingSessionScrollRef.current = activeSessionId
    skipPinnedScrollRef.current = true
    scrollContainerToBottom(scrollContainerRef.current, 'auto')
    prevMessageCountRef.current = 0
    syncScrollButtonVisibility()
  }, [activeSessionId, syncScrollButtonVisibility])

  // Scroll to bottom after session history is loaded and painted
  useLayoutEffect(() => {
    if (!activeSessionId || pendingSessionScrollRef.current !== activeSessionId) return
    const el = scrollContainerRef.current
    if (!el) return

    scrollContainerToBottom(el, 'auto')
    skipPinnedScrollRef.current = true
    prevMessageCountRef.current = messages.length
    syncScrollButtonVisibility()

    let frameId1: number | null = null
    let frameId2: number | null = null
    let frameId3: number | null = null

    frameId1 = requestAnimationFrame(() => {
      scrollContainerToBottom(el, 'auto')
      syncScrollButtonVisibility()
    })

    frameId2 = requestAnimationFrame(() => {
      frameId3 = requestAnimationFrame(() => {
        scrollContainerToBottom(el, 'auto')
        pendingSessionScrollRef.current = null
        syncScrollButtonVisibility()
      })
    })

    return () => {
      if (frameId1 !== null) cancelAnimationFrame(frameId1)
      if (frameId2 !== null) cancelAnimationFrame(frameId2)
      if (frameId3 !== null) cancelAnimationFrame(frameId3)
    }
  }, [messages, activeSessionId, syncScrollButtonVisibility])

  // Auto-scroll within session when user is pinned to bottom
  useLayoutEffect(() => {
    if (!activeSessionId) return
    if (skipPinnedScrollRef.current) {
      skipPinnedScrollRef.current = false
      return
    }

    const el = scrollContainerRef.current
    if (!el || !isNearBottom(el)) {
      prevMessageCountRef.current = messages.length
      syncScrollButtonVisibility()
      return
    }

    const hasNewMessages = messages.length > prevMessageCountRef.current
    if (hasNewMessages) {
      scrollContainerToBottom(el, 'smooth')
    } else if (isLoading) {
      scrollContainerToBottom(el, 'auto')
    }
    prevMessageCountRef.current = messages.length
    syncScrollButtonVisibility()
  }, [messages, isLoading, activeSessionId, syncScrollButtonVisibility])

  // Follow tool-call accordion growth while pinned to bottom
  useLayoutEffect(() => {
    if (!activeSessionId || skipPinnedScrollRef.current) return
    schedulePinnedScroll('auto')
  }, [toolCallsMap, activeSessionId, schedulePinnedScroll])

  const handleClearHistory = async () => {
    if (activeSessionId) {
      await clearHistory(activeSessionId)
      setMessages([])
      setLastTokenUsage(null)
      refreshTokenBase()
    }
  }

  const [manualCompactingSessions, setManualCompactingSessions] = useState<Record<string, boolean>>(
    {}
  )
  const isManualCompacting = activeSessionId ? !!manualCompactingSessions[activeSessionId] : false

  const handleCompactCommand = async () => {
    if (!activeSessionId || !activeProject?.id || !activeAgent?.id) return

    setSessionRunning(activeSessionId, true)
    setManualCompactingSessions((prev) => ({ ...prev, [activeSessionId]: true }))
    handleScrollToBottom()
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
        pendingSessionScrollRef.current = activeSessionId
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
      setSessionRunning(activeSessionId, false)
      setManualCompactingSessions((prev) => ({ ...prev, [activeSessionId]: false }))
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
          <ResizablePanel id="chat-area-panel" animated defaultSize="75%" minSize="40%">
            <div className="grow flex flex-col h-full min-w-0">
              <div className="relative flex flex-1 flex-col min-h-0">
                <ChatMessageList
                  messages={messages}
                  toolCallsMap={toolCallsMap}
                  isLoading={isLoading || isManualCompacting}
                  isCompressingContext={isCompressingContext || isManualCompacting}
                  hasApiKey={hasApiKey}
                  activeProjectId={activeProject?.id ?? null}
                  messagesEndRef={messagesEndRef}
                  scrollContainerRef={scrollContainerRef}
                  onScroll={handleMessageListScroll}
                  onOpenSettings={onOpenSettings}
                  onEditMessage={handleEditMessage}
                  isFetchingMore={isFetchingMore}
                />
                <ScrollToBottomButton
                  visible={showScrollButton}
                  onClick={handleScrollToBottom}
                  hasUnread={hasUnreadNewMessages}
                />
              </div>

              <ChatInputBar
                input={input}
                isLoading={isLoading || isManualCompacting}
                inputTokenEstimate={inputTokenEstimate}
                sessionTokenBase={sessionTokenBase}
                lastTokenUsage={lastTokenUsage}
                selectedModel={selectedModel}
                availableModels={availableModels}
                activeSessionId={activeSessionId}
                onInputChange={setInput}
                onSend={handleSendMessage}
                onCancel={() => handleCancel()}
                setOpenDropdown={setOpenDropdown}
              />
            </div>
          </ResizablePanel>

          <ResizableHandle disabled={!showRightTerminal} />

          <ResizablePanel
            id="terminal-area-panel"
            ref={terminalPanelRef}
            animated
            collapsible
            collapsedSize={0}
            defaultSize={TERMINAL_DEFAULT_PX}
            minSize={TERMINAL_MIN_PX}
            maxSize={TERMINAL_MAX_PX}
            onResize={(size) => {
              if (size.inPixels > 0 && !terminalPanelRef.current?.isCollapsed()) {
                lastTerminalWidthRef.current = size.inPixels
              }
            }}
          >
            {showRightTerminal && embeddedSessionId && (
              <div className="w-full h-full border-l border-border flex flex-col bg-background overflow-hidden">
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

                <TerminalPane sessionId={embeddedSessionId} />
              </div>
            )}
          </ResizablePanel>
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
