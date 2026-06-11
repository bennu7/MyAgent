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
  const forceScrollOnNextMessageRef = useRef(false)
  const prevSessionIdRef = useRef<string | null>(null)
  const scrollRafRef = useRef<number | null>(null)
  const prevIsSearchActiveRef = useRef(false)
  const lastLoadedSessionIdRef = useRef<string | null>(null)

  const [isSearchActive, setIsSearchActive] = useState(false)
  const [searchKeyword, setSearchKeyword] = useState('')
  const [searchMatches, setSearchMatches] = useState<any[]>([])
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0)

  const searchInputRef = useRef<HTMLInputElement>(null)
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

  // Load chat history when activeSessionId changes or search is activated
  useEffect(() => {
    const sessionChanged = lastLoadedSessionIdRef.current !== activeSessionId
    const searchOpened = !prevIsSearchActiveRef.current && isSearchActive

    prevIsSearchActiveRef.current = isSearchActive

    // Skip reload/shrink if it is just a search close event
    if (!sessionChanged && !searchOpened && activeSessionId) {
      return
    }

    lastLoadedSessionIdRef.current = activeSessionId

    const loadChatHistory = async () => {
      if (activeSessionId) {
        // ISSUE-042 Protection: If background session is still running, do not overwrite Zustand messages cache with outdated SQLite data
        const isRunning = !!useChatSessionStore.getState().runningSessionIds[activeSessionId]
        const cachedMsgs = useChatSessionStore.getState().messagesBySession[activeSessionId] || []
        const hasCachedMessages = cachedMsgs.length > 0

        if (isRunning && hasCachedMessages && !isSearchActive) {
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

        const limit = isSearchActive ? 9999 : 30
        const history = await loadHistory(activeSessionId, { limit })
        setHasMore(isSearchActive ? false : history.length === 30)
        setHasUnreadNewMessages(false)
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
  }, [activeSessionId, loadHistory, isSearchActive])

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

  const scrollToMatch = useCallback(
    (index: number, matches = searchMatches) => {
      if (matches.length === 0) return
      const match = matches[index]
      if (!match) return

      const msgElement = document.getElementById(`msg-${match.id}`)
      if (msgElement) {
        // Cari element highlight kata kunci pertama di dalam pesan ini
        const highlightEl = msgElement.querySelector('.search-highlight')
        if (highlightEl) {
          highlightEl.scrollIntoView({ behavior: 'auto', block: 'center' })
          highlightEl.classList.add('search-highlight-flash')
          setTimeout(() => {
            highlightEl.classList.remove('search-highlight-flash')
          }, 2500)
        } else {
          // Fallback ke message container jika tidak ada elemen highlight
          msgElement.scrollIntoView({ behavior: 'auto', block: 'center' })
          msgElement.classList.add('search-highlight-flash')
          setTimeout(() => {
            msgElement.classList.remove('search-highlight-flash')
          }, 2500)
        }
      }
    },
    [searchMatches]
  )

  const handlePrevMatch = useCallback(() => {
    if (searchMatches.length === 0) return
    setCurrentMatchIndex((prev) => {
      const nextIdx = prev <= 0 ? searchMatches.length - 1 : prev - 1
      scrollToMatch(nextIdx)
      return nextIdx
    })
  }, [searchMatches, scrollToMatch])

  const handleNextMatch = useCallback(() => {
    if (searchMatches.length === 0) return
    setCurrentMatchIndex((prev) => {
      const nextIdx = prev >= searchMatches.length - 1 ? 0 : prev + 1
      scrollToMatch(nextIdx)
      return nextIdx
    })
  }, [searchMatches, scrollToMatch])

  const handleCloseSearch = useCallback(() => {
    const el = scrollContainerRef.current
    const savedScrollTop = el ? el.scrollTop : 0

    setIsSearchActive(false)
    setSearchKeyword('')
    setSearchMatches([])
    setCurrentMatchIndex(0)

    requestAnimationFrame(() => {
      if (el) {
        el.scrollTop = savedScrollTop
      }
    })
  }, [scrollContainerRef])

  // Focus and select input on search activation
  useEffect(() => {
    if (isSearchActive) {
      setTimeout(() => {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }, 50)
    }
  }, [isSearchActive])

  // Keydown interceptor for Cmd+F / Ctrl+F and Esc
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        setIsSearchActive(true)
      }
      if (e.key === 'Escape' && isSearchActive) {
        e.preventDefault()
        handleCloseSearch()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSearchActive, handleCloseSearch])

  // Filter messages based on search keyword
  useEffect(() => {
    if (!isSearchActive || !searchKeyword.trim()) {
      if (searchMatches.length > 0) {
        setSearchMatches([])
      }
      if (currentMatchIndex !== 0) {
        setCurrentMatchIndex(0)
      }
      return
    }

    const keyword = searchKeyword.toLowerCase()
    const found = messages.filter((m) => m.content && m.content.toLowerCase().includes(keyword))

    const isDifferent =
      found.length !== searchMatches.length ||
      found.some((m, idx) => m.id !== searchMatches[idx]?.id)

    if (isDifferent) {
      setSearchMatches(found)
    }
    if (currentMatchIndex !== 0) {
      setCurrentMatchIndex(0)
    }

    if (found.length > 0 && isDifferent) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollToMatch(0, found)
        })
      })
    }
  }, [searchKeyword, messages, isSearchActive, searchMatches, currentMatchIndex, scrollToMatch])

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

    scrollContainerToBottom(container, 'smooth')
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

  // Consolidated Scroll Management Effect (Session Switch, History Load, Streaming, and New Messages)
  useLayoutEffect(() => {
    if (!activeSessionId) return

    const el = scrollContainerRef.current
    if (!el) return

    const isSessionSwitch = prevSessionIdRef.current !== activeSessionId

    if (isSessionSwitch) {
      // FIX: Hanya scroll ke bawah segera saat sesi berganti jika pencarian tidak aktif
      if (!searchKeyword) {
        scrollContainerToBottom(el, 'auto')
      }

      // Mark session switch as complete once messages are loaded or loading finishes
      if (messages.length > 0 || (!isLoading && !isFetchingMore)) {
        prevSessionIdRef.current = activeSessionId
        prevMessageCountRef.current = messages.length
      }
      syncScrollButtonVisibility()
      return
    }

    // FIX: Auto-scroll saat ada pesan baru hanya dipicu jika pencarian tidak aktif
    if (!searchKeyword) {
      const isNear = isNearBottom(el)
      const hasNewMessages = messages.length > prevMessageCountRef.current

      // A freshly sent user prompt always pulls the view to the bottom smoothly,
      // even if the user had scrolled up (mirrors the scroll-to-bottom button).
      if (forceScrollOnNextMessageRef.current && hasNewMessages) {
        forceScrollOnNextMessageRef.current = false
        setHasUnreadNewMessages(false)
        scrollContainerToBottom(el, 'smooth')
      } else if (isNear) {
        if (hasNewMessages) {
          scrollContainerToBottom(el, 'smooth')
        } else if (isLoading) {
          scrollContainerToBottom(el, 'auto')
        }
      }
    }

    prevMessageCountRef.current = messages.length
    syncScrollButtonVisibility()
  }, [
    messages,
    isLoading,
    isFetchingMore,
    activeSessionId,
    searchKeyword,
    syncScrollButtonVisibility
  ])

  // Follow tool-call accordion growth while pinned to bottom
  useLayoutEffect(() => {
    if (!activeSessionId || prevSessionIdRef.current !== activeSessionId) return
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
        prevSessionIdRef.current = null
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
      forceScrollOnNextMessageRef.current = true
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
    forceScrollOnNextMessageRef.current = true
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
                  searchKeyword={isSearchActive ? searchKeyword : ''}
                />
                <ScrollToBottomButton
                  visible={showScrollButton}
                  onClick={handleScrollToBottom}
                  hasUnread={hasUnreadNewMessages}
                />
                {isSearchActive && (
                  <div className="absolute top-3 right-3 z-[1000] flex items-center gap-1.5 p-1.5 rounded-lg border border-border/60 bg-panel/95 backdrop-blur-xl shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
                    <input
                      ref={searchInputRef}
                      type="text"
                      placeholder="Find in chat..."
                      value={searchKeyword}
                      onChange={(e) => setSearchKeyword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (e.shiftKey) {
                            handlePrevMatch()
                          } else {
                            handleNextMatch()
                          }
                        }
                      }}
                      className="w-[150px] px-2 py-1 text-xs rounded border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-accent/50"
                    />

                    {searchKeyword.trim() && (
                      <span className="text-[10px] text-muted-foreground font-mono select-none px-1">
                        {searchMatches.length > 0
                          ? `${currentMatchIndex + 1}/${searchMatches.length}`
                          : '0/0'}
                      </span>
                    )}

                    <div className="flex items-center gap-0.5 border-l border-border/40 pl-1.5">
                      <button
                        onClick={handlePrevMatch}
                        disabled={searchMatches.length === 0}
                        title="Previous match (Shift+Enter)"
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/80 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="18 15 12 9 6 15" />
                        </svg>
                      </button>
                      <button
                        onClick={handleNextMatch}
                        disabled={searchMatches.length === 0}
                        title="Next match (Enter)"
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/80 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>
                      <button
                        onClick={handleCloseSearch}
                        title="Close search (Esc)"
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted/80 cursor-pointer"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  </div>
                )}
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
