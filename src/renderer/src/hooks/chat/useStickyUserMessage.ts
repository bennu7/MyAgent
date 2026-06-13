import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { Message } from '../../types/chat'

interface UseStickyUserMessageReturn {
  /** The text of the user message to show in the sticky header, or null if hidden */
  userMessage: string | null
  /** Scrolls the scroll container to bring the original user message into view */
  scrollToMessage: () => void
}

/**
 * Tracks which user messages have scrolled above the viewport and returns the
 * active one for display in a compact sticky header.
 *
 * Uses IntersectionObserver on user message DOM elements with the scroll
 * container as root. When a user message's top crosses above the viewport,
 * it becomes the active sticky context until the user scrolls back to it.
 */
export function useStickyUserMessage(
  messages: Message[],
  scrollContainerRef: React.RefObject<HTMLDivElement | null>,
  activeSessionId: string | null
): UseStickyUserMessageReturn {
  // Tracks user message IDs whose top has scrolled above the viewport.
  // Uses a ref (not state) to avoid re-renders from high-frequency observer callbacks.
  const aboveViewportRef = useRef<Set<string>>(new Set())
  // State counter to trigger re-computation when the set changes.
  const [tick, setTick] = useState(0)

  // Stable set of user message IDs for observer filtering.
  const userIds = useMemo(() => {
    const set = new Set<string>()
    for (const msg of messages) {
      if (msg.role === 'user' && !msg.isSummary) set.add(msg.id)
    }
    return set
  }, [messages])

  // Observe user message elements for viewport intersection.
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container || userIds.size === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false
        for (const entry of entries) {
          const id = entry.target.id.replace('msg-', '')
          if (!userIds.has(id)) continue

          if (!entry.isIntersecting && entry.boundingClientRect.top < 0) {
            // Element's top has scrolled above the viewport
            if (!aboveViewportRef.current.has(id)) {
              aboveViewportRef.current.add(id)
              changed = true
            }
          } else if (entry.isIntersecting) {
            // Element is back in view
            if (aboveViewportRef.current.delete(id)) {
              changed = true
            }
          }
        }
        if (changed) setTick((t) => t + 1)
      },
      {
        root: container,
        // 1px strip at the top of the container — fires reliably when elements
        // cross the top edge, with imperceptible 1px offset.
        rootMargin: '-1px 0px -100% 0px',
        threshold: 0
      }
    )

    // Query all message elements and observe only user messages.
    const elements = container.querySelectorAll('[id^="msg-"][data-role="user"]')
    for (const el of elements) {
      observer.observe(el)
    }

    return () => observer.disconnect()
  }, [messages, scrollContainerRef, activeSessionId, userIds])

  // Reset on session switch.
  useEffect(() => {
    aboveViewportRef.current = new Set()
    setTick(0)
  }, [activeSessionId])

  // Derive the active user message — the last (most recent) user message above viewport.
  const activeUserMsgId = useMemo(() => {
    let lastId: string | null = null
    for (const msg of messages) {
      if (msg.role === 'user' && !msg.isSummary && aboveViewportRef.current.has(msg.id)) {
        lastId = msg.id
      }
    }
    return lastId
    // tick forces re-computation when IntersectionObserver updates aboveViewportRef
  }, [messages, activeSessionId, tick])

  // Find the text of the active user message.
  const userMessage = useMemo(() => {
    if (!activeUserMsgId) return null
    const msg = messages.find((m) => m.id === activeUserMsgId)
    return msg?.content?.trim() || null
  }, [messages, activeUserMsgId])

  // Scroll-to-message callback.
  const scrollToMessage = useCallback(() => {
    if (!activeUserMsgId) return
    const el = document.getElementById(`msg-${activeUserMsgId}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [activeUserMsgId])

  return { userMessage, scrollToMessage }
}
