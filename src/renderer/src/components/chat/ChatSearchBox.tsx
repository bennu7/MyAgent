import { Loader2 } from 'lucide-react'
import React, { useEffect, useRef, useCallback } from 'react'

import type { Message } from '@renderer/types/chat'
import { useChatSearchStore } from '@renderer/stores/chat-search-store'

interface ChatSearchBoxProps {
  activeSessionId: string | null
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  searchHistory: (input: { sessionId: string; query: string; limit?: number }) => Promise<Message[]>
}

export function ChatSearchBox({
  activeSessionId,
  scrollContainerRef,
  searchHistory
}: ChatSearchBoxProps): React.JSX.Element | null {
  const isSearchActive = useChatSearchStore((s) => s.isSearchActive)
  const searchKeyword = useChatSearchStore((s) => s.searchKeyword)
  const searchMatches = useChatSearchStore((s) => s.searchMatches)
  const isSearching = useChatSearchStore((s) => s.isSearching)
  const currentMatchIndex = useChatSearchStore((s) => s.currentMatchIndex)

  const setSearchKeyword = useChatSearchStore((s) => s.setSearchKeyword)
  const setSearchMatches = useChatSearchStore((s) => s.setSearchMatches)
  const setIsSearching = useChatSearchStore((s) => s.setIsSearching)
  const setCurrentMatchIndex = useChatSearchStore((s) => s.setCurrentMatchIndex)
  const closeSearch = useChatSearchStore((s) => s.closeSearch)

  const inputRef = useRef<HTMLInputElement>(null)
  const savedScrollTopRef = useRef(0)
  const searchRequestRef = useRef(0)

  const handleClose = useCallback(() => {
    const el = scrollContainerRef.current
    closeSearch()

    requestAnimationFrame(() => {
      if (el) {
        el.scrollTop = savedScrollTopRef.current
      }
    })
  }, [scrollContainerRef, closeSearch])

  // Focus and select input on mount (when search is activated)
  useEffect(() => {
    if (isSearchActive) {
      savedScrollTopRef.current = scrollContainerRef.current?.scrollTop ?? 0
      const timer = setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 50)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [isSearchActive, scrollContainerRef])

  // Listen for Escape key to close search when active
  useEffect(() => {
    if (!isSearchActive) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isSearchActive, handleClose])

  // Debounce SQLite search so long sessions do not need to be loaded into the DOM.
  useEffect(() => {
    if (!isSearchActive) {
      searchRequestRef.current += 1
      setIsSearching(false)
      return
    }

    const query = searchKeyword.trim()
    if (!query || !activeSessionId) {
      searchRequestRef.current += 1
      setSearchMatches([])
      setIsSearching(false)
      setCurrentMatchIndex(0)
      return
    }

    const requestId = searchRequestRef.current + 1
    searchRequestRef.current = requestId
    setSearchMatches([])
    setIsSearching(true)

    const timer = setTimeout(() => {
      void searchHistory({ sessionId: activeSessionId, query, limit: 200 }).then((matches) => {
        if (searchRequestRef.current !== requestId) return
        setSearchMatches(matches)
        setCurrentMatchIndex(0)
        setIsSearching(false)
        requestAnimationFrame(() => {
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = 0
          }
        })
      })
    }, 200)

    return () => clearTimeout(timer)
  }, [
    activeSessionId,
    isSearchActive,
    searchKeyword,
    searchHistory,
    scrollContainerRef,
    setCurrentMatchIndex,
    setIsSearching,
    setSearchMatches
  ])

  const scrollToMatch = useCallback(
    (index: number, matches = searchMatches) => {
      if (matches.length === 0) return
      const match = matches[index]
      if (!match) return

      const msgElement = document.getElementById(`msg-${match.id}`)
      if (msgElement) {
        const highlightEl = msgElement.querySelector('.search-highlight')
        if (highlightEl) {
          highlightEl.scrollIntoView({ behavior: 'auto', block: 'center' })
          highlightEl.classList.add('search-highlight-flash')
          setTimeout(() => {
            highlightEl.classList.remove('search-highlight-flash')
          }, 2500)
        } else {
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
    const nextIdx = currentMatchIndex <= 0 ? searchMatches.length - 1 : currentMatchIndex - 1
    setCurrentMatchIndex(nextIdx)
    scrollToMatch(nextIdx)
  }, [searchMatches, currentMatchIndex, scrollToMatch, setCurrentMatchIndex])

  const handleNextMatch = useCallback(() => {
    if (searchMatches.length === 0) return
    const nextIdx = currentMatchIndex >= searchMatches.length - 1 ? 0 : currentMatchIndex + 1
    setCurrentMatchIndex(nextIdx)
    scrollToMatch(nextIdx)
  }, [searchMatches, currentMatchIndex, scrollToMatch, setCurrentMatchIndex])

  if (!isSearchActive) return null

  return (
    <div className="absolute top-3 right-3 z-[1000] flex items-center gap-1.5 p-1.5 rounded-lg border border-border/60 bg-panel/95 backdrop-blur-xl shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
      <input
        ref={inputRef}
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
          {isSearching ? (
            <Loader2 className="size-3 animate-spin" />
          ) : searchMatches.length > 0 ? (
            `${currentMatchIndex + 1}/${searchMatches.length}`
          ) : (
            '0/0'
          )}
        </span>
      )}

      <div className="flex items-center gap-0.5 border-l border-border/40 pl-1.5">
        <button
          type="button"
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
          type="button"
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
          type="button"
          onClick={handleClose}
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
  )
}
