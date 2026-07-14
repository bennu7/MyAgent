import { useState, useEffect, useRef, useCallback } from 'react'
import { Terminal, Trash2, Download, Maximize2, Plus, Loader2 } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Button } from '../ui/button'
import { useChatSessionStore, type ChatSession } from '../../stores/chat-session-store'

interface Props {
  sessions: ChatSession[]
  activeSessionId: string | null
  onSelectSession: (sessionId: string) => void
  onCreateSession: () => void
  onClearHistory: () => void
  showTerminal: boolean
  onToggleTerminal: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

/**
 * Workspace header with horizontal session tabs and workspace actions.
 * Replaces the single-session ChatTopBar with a multi-tab workspace chrome.
 */
export default function WorkspaceTopBar({
  sessions,
  activeSessionId,
  onSelectSession,
  onCreateSession,
  onClearHistory,
  showTerminal,
  onToggleTerminal,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const [showClearConfirm, setShowClearConfirm] = useState(false)
  const tabsContainerRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef<HTMLButtonElement>(null)
  const runningSessionIds = useChatSessionStore((s) => s.runningSessionIds)

  const scrollActiveTabIntoView = useCallback(() => {
    activeTabRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest'
    })
  }, [])

  useEffect(() => {
    scrollActiveTabIntoView()
  }, [activeSessionId, scrollActiveTabIntoView])

  useEffect(() => {
    if (!showClearConfirm) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowClearConfirm(false)
      }
    }

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      const popover = document.getElementById('workspace-clear-confirm-popover')
      const trashBtn = document.getElementById('workspace-trash-icon-btn')
      if (popover && !popover.contains(target) && trashBtn && !trashBtn.contains(target)) {
        setShowClearConfirm(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [showClearConfirm])

  const isMac = typeof window !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac')

  return (
    <div
      className="shell-topbar flex items-center gap-2 px-3 py-2 border-b border-border shrink-0 h-[53px] select-none"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* Left: sidebar expand + session tabs */}
      <div
        className={`flex items-center gap-1.5 min-w-0 flex-1 ${
          isMac && isSidebarCollapsed ? 'pl-[62px]' : ''
        }`}
      >
        {isSidebarCollapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onExpandSidebar}
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                className="flex items-center justify-center size-7 rounded-lg border border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/80 hover:border-border transition-all cursor-pointer shrink-0 animate-in fade-in duration-200"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <path d="M9 3v18" />
                  <path d="M14 9l3 3-3 3" />
                </svg>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              Show Sidebar
            </TooltipContent>
          </Tooltip>
        )}

        <div
          ref={tabsContainerRef}
          className="flex items-center gap-0.5 min-w-0 overflow-x-auto scrollbar-none"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId
            const isRunning = !!runningSessionIds[session.id]

            return (
              <button
                key={session.id}
                ref={isActive ? activeTabRef : undefined}
                type="button"
                onClick={() => onSelectSession(session.id)}
                className={`group relative flex items-center gap-1.5 max-w-[160px] px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-muted/90 text-foreground shadow-sm border border-border/60'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent'
                }`}
              >
                {isRunning && (
                  <Loader2 className="size-3 shrink-0 animate-spin text-accent" aria-hidden />
                )}
                <span className="truncate">{session.title}</span>
                {isActive && (
                  <span className="absolute inset-x-2 -bottom-[9px] h-0.5 rounded-full bg-accent" />
                )}
              </button>
            )
          })}

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onCreateSession}
                className="flex items-center justify-center size-7 rounded-lg border border-dashed border-border/70 text-muted-foreground hover:text-foreground hover:bg-muted/50 hover:border-border transition-all cursor-pointer shrink-0"
                aria-label="New chat session"
              >
                <Plus className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              New session{' '}
              <span className="text-[10px] text-muted-foreground">({isMac ? '⌘T' : 'Ctrl+T'})</span>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Right: workspace actions */}
      <div
        className="flex items-center gap-1.5 shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onToggleTerminal}
              className={`flex items-center justify-center size-7 rounded-lg border transition-all cursor-pointer ${
                showTerminal
                  ? 'bg-accent border-accent text-accent-foreground shadow-sm shadow-accent/25'
                  : 'bg-transparent border-border/80 text-muted-foreground hover:text-foreground hover:bg-muted/80'
              }`}
            >
              <Terminal className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="center">
            {showTerminal ? 'Hide Terminal' : 'Show Terminal'} ({isMac ? '⌘J' : 'Ctrl+J'})
          </TooltipContent>
        </Tooltip>

        <div className="relative">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                id="workspace-trash-icon-btn"
                onClick={() => setShowClearConfirm(true)}
                className={`flex items-center justify-center size-7 rounded-lg bg-transparent border transition-all cursor-pointer ${
                  showClearConfirm
                    ? 'border-destructive/40 text-destructive bg-destructive/10'
                    : 'border-border/80 text-muted-foreground hover:text-destructive hover:bg-destructive/10 hover:border-destructive/20'
                }`}
              >
                <Trash2 className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="center">
              Clear Chat History
            </TooltipContent>
          </Tooltip>

          {showClearConfirm && (
            <div
              id="workspace-clear-confirm-popover"
              className="absolute top-full right-0 mt-2 bg-panel border border-border/85 rounded-xl p-3.5 z-50 shadow-xl min-w-[240px] animate-in fade-in zoom-in-95 duration-150"
            >
              <p className="text-[12px] font-semibold text-foreground mb-3">
                Clear all message history?
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    onClearHistory()
                    setShowClearConfirm(false)
                  }}
                  className="flex-1 h-7.5 text-xs font-semibold cursor-pointer"
                >
                  Clear
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowClearConfirm(false)}
                  className="flex-1 h-7.5 text-xs font-semibold cursor-pointer hover:bg-muted hover:text-foreground transition-colors"
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className="flex items-center justify-center size-7 rounded-lg bg-transparent border border-border/40 text-muted-foreground/45 cursor-not-allowed transition-all"
              disabled
            >
              <Download className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="center">
            Download logs <span className="text-[10px] text-muted-foreground">(Coming soon)</span>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className="flex items-center justify-center size-7 rounded-lg bg-transparent border border-border/40 text-muted-foreground/45 cursor-not-allowed transition-all"
              disabled
            >
              <Maximize2 className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end">
            Maximize workspace{' '}
            <span className="text-[10px] text-muted-foreground">(Coming soon)</span>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
