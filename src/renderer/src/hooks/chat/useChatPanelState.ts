import { useState, useEffect, useRef, useCallback } from 'react'
import type { Message } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useSettingsStore } from '../../stores/settings-store'
import { isNearBottom } from '../../lib/chat-scroll'

interface UseChatPanelStateProps {
  loadHistory: (
    sessionId: string,
    options?: { limit?: number; beforeId?: string; beforeCreatedAt?: string }
  ) => Promise<Message[]>
}

const EMPTY_MESSAGES: Message[] = []

export function useChatPanelState({ loadHistory }: UseChatPanelStateProps) {
  // Use targeted selectors to avoid re-rendering on every unrelated store mutation.
  const sessions = useChatSessionStore((s) => s.sessions)
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const isSessionsLoaded = useChatSessionStore((s) => s.isLoaded)
  const activeSession = useChatSessionStore((state) =>
    state.sessions.find((s) => s.id === state.activeSessionId)
  )
  const activeSessionModel = activeSession?.selected_model
  // Select only the active session's messages — avoids re-rendering when other sessions update.
  const messages = useChatSessionStore((s) =>
    s.activeSessionId ? (s.messagesBySession[s.activeSessionId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES
  )

  const setSelectedModel = useSettingsStore((s) => s.setSelectedModel)

  const [openDropdown, setOpenDropdown] = useState<
    'agent' | 'model' | 'terminal' | 'playbook' | null
  >(null)

  // Read per-session token usage from the store instead of local state
  const lastTokenUsage = useChatSessionStore(
    (s) => s.lastTokenUsageBySession[s.activeSessionId || ''] ?? null
  )
  const setLastTokenUsage = useChatSessionStore((s) => s.setLastTokenUsage)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const prevMessageCountRef = useRef<number>(0)
  const forceScrollOnNextMessageRef = useRef(false)
  const prevSessionIdRef = useRef<string | null>(null)
  const scrollRafRef = useRef<number | null>(null)
  const lastLoadedSessionIdRef = useRef<string | null>(null)

  const [showScrollButton, setShowScrollButton] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [isFetchingMore, setIsFetchingMore] = useState(false)
  const [hasUnreadNewMessages, setHasUnreadNewMessages] = useState(false)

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

  const lastSyncedSessionIdRef = useRef<string | null>(null)

  // Sync active session's model to settings store or initialize it.
  // Guard behind isSessionsLoaded and activeSession presence: without it, activeSessionModel is
  // undefined during transitions and the else-branch would overwrite the session's saved model
  // with the stale global default from persisted settings.
  useEffect(() => {
    if (!activeSessionId || !isSessionsLoaded || !activeSession) return

    if (lastSyncedSessionIdRef.current !== activeSessionId) {
      lastSyncedSessionIdRef.current = activeSessionId
      if (activeSessionModel) {
        setSelectedModel(activeSessionModel)
      } else {
        const currentGlobalModel = useSettingsStore.getState().selectedModel
        useChatSessionStore.getState().updateSessionModel(activeSessionId, currentGlobalModel)
      }
    }
  }, [activeSessionId, activeSessionModel, isSessionsLoaded, setSelectedModel, activeSession])

  // Load the latest page only when the active session changes.
  useEffect(() => {
    if (lastLoadedSessionIdRef.current === activeSessionId && activeSessionId) return

    lastLoadedSessionIdRef.current = activeSessionId

    const loadChatHistory = async () => {
      if (activeSessionId) {
        // Protect background session: do not overwrite Zustand messages cache with outdated SQLite data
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
            setLastTokenUsage(activeSessionId, {
              inputTokens: lastAssistantMsg.inputTokens!,
              outputTokens: lastAssistantMsg.outputTokens!,
              cachedReadTokens: lastAssistantMsg.cachedReadTokens
            })
          } else {
            setLastTokenUsage(activeSessionId, null)
          }
          return
        }

        const history = await loadHistory(activeSessionId, { limit: 30 })
        setHasMore(history.length === 30)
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
          setLastTokenUsage(activeSessionId, {
            inputTokens: lastAssistantMsg.inputTokens!,
            outputTokens: lastAssistantMsg.outputTokens!,
            cachedReadTokens: lastAssistantMsg.cachedReadTokens
          })
        } else {
          setLastTokenUsage(activeSessionId, null)
        }
      } else {
        setMessages([])
        if (activeSessionId) {
          setLastTokenUsage(activeSessionId, null)
        }
      }
    }
    loadChatHistory()
  }, [activeSessionId, loadHistory, setMessages])

  const syncScrollButtonVisibility = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el || messages.length === 0) {
      setShowScrollButton(false)
      return
    }
    setShowScrollButton(!isNearBottom(el))
  }, [messages.length])

  return {
    sessions,
    activeSessionId,
    messages,
    setMessages,
    openDropdown,
    setOpenDropdown,
    lastTokenUsage,
    setLastTokenUsage,
    messagesEndRef,
    scrollContainerRef,
    prevMessageCountRef,
    forceScrollOnNextMessageRef,
    prevSessionIdRef,
    scrollRafRef,

    showScrollButton,
    setShowScrollButton,
    hasMore,
    setHasMore,
    isFetchingMore,
    setIsFetchingMore,
    hasUnreadNewMessages,
    setHasUnreadNewMessages,
    syncScrollButtonVisibility
  }
}
