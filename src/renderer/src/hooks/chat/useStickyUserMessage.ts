import { useState, useEffect, useCallback, useRef } from 'react'
import type { Message } from '../../types/chat'

interface UseStickyUserMessageReturn {
  userMessage: string | null
  scrollToMessage: () => void
}

const TOP_HIDE_THRESHOLD = 80

/**
 * Tracks which user message is "active context" for the current scroll position.
 *
 * Instead of IntersectionObserver (unreliable on fast scroll due to skipped
 * callbacks), we scan the DOM on each scroll frame: find the last user message
 * whose top edge is above the container's visible area. This is always accurate
 * regardless of scroll speed.
 */
export function useStickyUserMessage(
  messages: Message[],
  scrollContainerRef: React.RefObject<HTMLDivElement | null>,
  activeSessionId: string | null
): UseStickyUserMessageReturn {
  const activeMsgIdRef = useRef<string | null>(null)
  const [userMessage, setUserMessage] = useState<string | null>(null)

  // Keep a stable ref to messages so the scroll handler always sees latest
  const messagesRef = useRef(messages)
  messagesRef.current = messages

  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return

    const check = () => {
      if (container.scrollTop <= TOP_HIDE_THRESHOLD) {
        if (activeMsgIdRef.current !== null) {
          activeMsgIdRef.current = null
          setUserMessage(null)
        }
        return
      }

      // Scan user message elements directly — last one whose top is above viewport top
      const containerTop = container.getBoundingClientRect().top
      let newActiveId: string | null = null

      for (const msg of messagesRef.current) {
        if (msg.role !== 'user' || msg.isSummary) continue
        const el = document.getElementById(`msg-${msg.id}`)
        if (!el) continue
        const rect = el.getBoundingClientRect()
        // Element top is above the container's visible area
        if (rect.top < containerTop) {
          newActiveId = msg.id
        }
      }

      if (newActiveId !== activeMsgIdRef.current) {
        activeMsgIdRef.current = newActiveId
        if (newActiveId) {
          const msg = messagesRef.current.find((m) => m.id === newActiveId)
          setUserMessage(msg?.content?.trim() || null)
        } else {
          setUserMessage(null)
        }
      }
    }

    let raf: number | null = null
    const onScroll = () => {
      if (raf !== null) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(check)
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    check()

    return () => {
      container.removeEventListener('scroll', onScroll)
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [scrollContainerRef, activeSessionId])

  // Reset on session switch
  useEffect(() => {
    activeMsgIdRef.current = null
    setUserMessage(null)
  }, [activeSessionId])

  const scrollToMessage = useCallback(() => {
    if (!activeMsgIdRef.current) return
    const el = document.getElementById(`msg-${activeMsgIdRef.current}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  return { userMessage, scrollToMessage }
}
