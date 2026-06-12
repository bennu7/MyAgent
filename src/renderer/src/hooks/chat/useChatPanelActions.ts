import React, { useState, useCallback } from 'react'
import { Message } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { isNearBottom, scrollContainerToBottom } from '../../lib/chat-scroll'

interface Project {
  id: string
  path: string
  name?: string
}

interface Agent {
  id: string
  name?: string
}

interface UseChatPanelActionsProps {
  activeSessionId: string | null
  activeProject: Project | null
  activeAgent: Agent | null
  selectedModel: string
  input: string
  setInput: (val: string) => void
  messages: Message[]
  setMessages: (updater: React.SetStateAction<Message[]>) => void
  loadHistory: (
    sessionId: string,
    options?: { limit?: number; beforeId?: string; beforeCreatedAt?: string }
  ) => Promise<Message[]>
  clearHistory: (sessionId: string) => Promise<void>
  setLastTokenUsage: (usage: { inputTokens: number; outputTokens: number } | null) => void
  refreshTokenBase: () => void
  handleSend: (text: string, callback: () => void) => Promise<void>
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  forceScrollOnNextMessageRef: React.RefObject<boolean>
  setHasUnreadNewMessages: (val: boolean) => void
  setShowScrollButton: (val: boolean) => void
  hasMore: boolean
  setHasMore: (val: boolean) => void
  isFetchingMore: boolean
  setIsFetchingMore: (val: boolean) => void
  syncScrollButtonVisibility: () => void
  scrollRafRef: React.RefObject<number | null>
}

export function useChatPanelActions({
  activeSessionId,
  activeProject,
  activeAgent,
  selectedModel,
  input,
  setInput,
  messages,
  setMessages,
  loadHistory,
  clearHistory,
  setLastTokenUsage,
  refreshTokenBase,
  handleSend,
  scrollContainerRef,
  forceScrollOnNextMessageRef,
  setHasUnreadNewMessages,
  setShowScrollButton,
  hasMore,
  setHasMore,
  isFetchingMore,
  setIsFetchingMore,
  syncScrollButtonVisibility,
  scrollRafRef
}: UseChatPanelActionsProps) {
  const [manualCompactingSessions, setManualCompactingSessions] = useState<Record<string, boolean>>(
    {}
  )
  const isManualCompacting = activeSessionId ? !!manualCompactingSessions[activeSessionId] : false

  const handleScrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return

    setHasUnreadNewMessages(false)
    setShowScrollButton(false)

    scrollContainerToBottom(container, 'smooth')
  }, [scrollContainerRef, setHasUnreadNewMessages, setShowScrollButton])

  const schedulePinnedScroll = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current)
      }
      ;(scrollRafRef as any).current = requestAnimationFrame(() => {
        ;(scrollRafRef as any).current = null
        const el = scrollContainerRef.current
        if (!el || !isNearBottom(el)) return
        scrollContainerToBottom(el, behavior)
        syncScrollButtonVisibility()
      })
    },
    [scrollRafRef, scrollContainerRef, syncScrollButtonVisibility]
  )

  const handleClearHistory = async () => {
    if (activeSessionId) {
      await clearHistory(activeSessionId)
      setMessages([])
      setLastTokenUsage(null)
      refreshTokenBase()
    }
  }

  const handleCompactCommand = async () => {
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
  }

  const handleEditMessage = async (messageId: string, newContent: string) => {
    if (isManualCompacting || !activeSessionId) return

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
      if (forceScrollOnNextMessageRef.current !== undefined) {
        ;(forceScrollOnNextMessageRef as any).current = true
      }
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
    if (forceScrollOnNextMessageRef.current !== undefined) {
      ;(forceScrollOnNextMessageRef as any).current = true
    }
  }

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
  }, [
    activeSessionId,
    isFetchingMore,
    hasMore,
    messages,
    loadHistory,
    setMessages,
    setIsFetchingMore,
    setHasMore
  ])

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
  }, [syncScrollButtonVisibility, fetchMoreHistory, scrollContainerRef, setHasUnreadNewMessages])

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
