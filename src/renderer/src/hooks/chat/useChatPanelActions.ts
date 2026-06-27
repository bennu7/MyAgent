import { useState, useCallback } from 'react'
import type { Message, ImageAttachment } from '../../types/chat'
import type { ChatPanelRefs } from '../../types/chat-refs'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useAgentStore } from '../../stores/agent-store'
import { useProjectStore } from '../../stores/project-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useChatSearchStore } from '../../stores/chat-search-store'
import { isNearBottom, scrollContainerToBottom } from '../../lib/chat-scroll'

interface ScrollUIState {
  setHasUnreadNewMessages: (val: boolean) => void
  setShowScrollButton: (val: boolean) => void
  hasMore: boolean
  setHasMore: (val: boolean) => void
  isFetchingMore: boolean
  setIsFetchingMore: (val: boolean) => void
  syncScrollButtonVisibility: () => void
}

const EMPTY_MESSAGES: Message[] = []

interface UseChatPanelActionsOptions {
  /** Consolidated DOM/mutable refs shared across chat hooks */
  refs: ChatPanelRefs
  /** Draft input state from useSessionTokens */
  input: string
  setInput: (val: string) => void
  /** History persistence callbacks from useChatHistory */
  loadHistory: (
    sessionId: string,
    options?: { limit?: number; beforeId?: string; beforeCreatedAt?: string }
  ) => Promise<Message[]>
  clearHistory: (sessionId: string) => Promise<void>
  /** Token refresh from useSessionTokens */
  refreshTokenBase: () => void
  /** Agent dispatch from useAgentExecution */
  handleSend: (text: string, callback: () => void, attachments?: any[]) => Promise<void>
  /** Scroll UI state and setters from useChatPanelState */
  scrollUI: ScrollUIState
}

/**
 * Provides chat panel action handlers: send, edit, compact, scroll, pagination.
 *
 * Reads activeSessionId, activeProject, activeAgent, selectedModel, messages,
 * setMessages, and setLastTokenUsage directly from Zustand stores. Only
 * cross-hook callbacks, refs, and ephemeral scroll UI state remain as params.
 */
export function useChatPanelActions({
  refs,
  input,
  setInput,
  loadHistory,
  clearHistory,
  refreshTokenBase,
  handleSend,
  scrollUI
}: UseChatPanelActionsOptions) {
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeAgent = useAgentStore((s) => s.activeAgent)
  const selectedModel = useSettingsStore((s) => s.selectedModel)
  const messages = useChatSessionStore(
    (s) => s.messagesBySession[s.activeSessionId || ''] ?? EMPTY_MESSAGES
  )
  const updateSessionMessages = useChatSessionStore((s) => s.updateSessionMessages)
  const setLastTokenUsage = useChatSessionStore((s) => s.setLastTokenUsage)
  const isSearchActive = useChatSearchStore((s) => s.isSearchActive)

  const {
    setHasUnreadNewMessages,
    setShowScrollButton,
    hasMore,
    setHasMore,
    isFetchingMore,
    setIsFetchingMore,
    syncScrollButtonVisibility
  } = scrollUI

  // Wrapper to match the setState-style API used throughout this hook.
  // updateSessionMessages only accepts function updaters, so direct value
  // assignments are wrapped in an identity function.
  const setMessages = useCallback(
    (updater: React.SetStateAction<Message[]>) => {
      if (!activeSessionId) return
      const fn = typeof updater === 'function' ? updater : () => updater
      updateSessionMessages(activeSessionId, fn)
    },
    [activeSessionId, updateSessionMessages]
  )
  const [manualCompactingSessions, setManualCompactingSessions] = useState<Record<string, boolean>>(
    {}
  )
  const isManualCompacting = activeSessionId ? !!manualCompactingSessions[activeSessionId] : false

  const handleScrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const container = refs.scrollContainerRef.current
      if (!container) return

      setHasUnreadNewMessages(false)
      setShowScrollButton(false)

      scrollContainerToBottom(container, behavior)
    },
    [refs.scrollContainerRef, setHasUnreadNewMessages, setShowScrollButton]
  )

  const schedulePinnedScroll = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      if (refs.scrollRafRef.current != null) {
        cancelAnimationFrame(refs.scrollRafRef.current)
      }
      ;(refs.scrollRafRef as any).current = requestAnimationFrame(() => {
        ;(refs.scrollRafRef as any).current = null
        const el = refs.scrollContainerRef.current
        if (!el) return
        const wasNear = refs.isNearBottomRef ? refs.isNearBottomRef.current : isNearBottom(el)
        if (!wasNear) return
        scrollContainerToBottom(el, behavior)
        syncScrollButtonVisibility()
      })
    },
    [refs.scrollRafRef, refs.scrollContainerRef, refs.isNearBottomRef, syncScrollButtonVisibility]
  )

  const handleClearHistory = useCallback(async () => {
    if (activeSessionId) {
      await clearHistory(activeSessionId)
      setMessages([])
      setLastTokenUsage(activeSessionId, null)
      refreshTokenBase()
    }
  }, [activeSessionId, clearHistory, setMessages, setLastTokenUsage, refreshTokenBase])

  const handleCompactCommand = useCallback(async () => {
    if (!activeSessionId || !activeProject?.id || !activeAgent?.id) return

    const { setSessionRunning } = useChatSessionStore.getState()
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
        const history = await loadHistory(activeSessionId)
        setMessages(history)
        refreshTokenBase()
      } else {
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
  }, [
    activeSessionId,
    activeProject?.id,
    activeAgent?.id,
    selectedModel,
    handleScrollToBottom,
    loadHistory,
    setMessages,
    refreshTokenBase
  ])

  const handleEditMessage = useCallback(
    async (messageId: string, newContent: string, attachments?: ImageAttachment[]) => {
      if (isManualCompacting || !activeSessionId) return

      const trimmed = newContent.trim()
      const hasAttachments = attachments && attachments.length > 0
      if (!trimmed && !hasAttachments) return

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
          setLastTokenUsage(activeSessionId, {
            inputTokens: lastAssistantMsg.inputTokens!,
            outputTokens: lastAssistantMsg.outputTokens!,
            cachedReadTokens: lastAssistantMsg.cachedReadTokens
          })
        } else {
          setLastTokenUsage(activeSessionId, null)
        }

        refreshTokenBase()
        if (refs.forceScrollOnNextMessageRef.current !== undefined) {
          ;(refs.forceScrollOnNextMessageRef as any).current = true
        }
        await handleSend(trimmed, () => {}, attachments)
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
    },
    [
      isManualCompacting,
      activeSessionId,
      loadHistory,
      setMessages,
      setLastTokenUsage,
      refreshTokenBase,
      refs.forceScrollOnNextMessageRef,
      handleSend
    ]
  )

  const handleSendMessage = useCallback(
    (overrideVal?: string, attachmentsToSend?: any[]) => {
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

      handleSend(rawVal, () => setInput(''), attachmentsToSend)
      if (refs.forceScrollOnNextMessageRef.current !== undefined) {
        ;(refs.forceScrollOnNextMessageRef as any).current = true
      }
    },
    [
      input,
      setInput,
      handleCompactCommand,
      setMessages,
      handleSend,
      refs.forceScrollOnNextMessageRef
    ]
  )

  const fetchMoreHistory = useCallback(async () => {
    if (isSearchActive || !activeSessionId || isFetchingMore || !hasMore || messages.length === 0) {
      return
    }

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
        const container = refs.scrollContainerRef.current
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
  }, [
    activeSessionId,
    isSearchActive,
    isFetchingMore,
    hasMore,
    messages,
    loadHistory,
    setMessages,
    setIsFetchingMore,
    setHasMore,
    refs.scrollContainerRef
  ])

  const handleMessageListScroll = useCallback(() => {
    if (isSearchActive) return
    syncScrollButtonVisibility()

    const el = refs.scrollContainerRef.current
    if (el) {
      if (el.scrollTop < 50) {
        void fetchMoreHistory()
      }
      if (isNearBottom(el)) {
        setHasUnreadNewMessages(false)
      }
    }
  }, [
    syncScrollButtonVisibility,
    isSearchActive,
    fetchMoreHistory,
    refs.scrollContainerRef,
    setHasUnreadNewMessages
  ])

  return {
    isManualCompacting,
    handleScrollToBottom,
    schedulePinnedScroll,
    handleClearHistory,
    handleCompactCommand,
    handleEditMessage,
    handleSendMessage,
    fetchMoreHistory,
    handleMessageListScroll
  }
}
