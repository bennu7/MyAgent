import { useState, useEffect } from 'react'
import { Terminal, Info, Trash2, Download, Maximize2 } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Button } from '../ui/button'

interface Props {
  sessionName: string
  modelName: string
  projectPath?: string
  onClearHistory: () => void
  showTerminal: boolean
  onToggleTerminal: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

/**
 * Premium top bar for the active chat session.
 * Features consistent Radix tooltips, Lucide icons, and Escape-key dismissible confirm dialogs.
 */
export default function ChatTopBar({
  sessionName,
  modelName,
  projectPath,
  onClearHistory,
  showTerminal,
  onToggleTerminal,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const [showClearConfirm, setShowClearConfirm] = useState(false)

  // Listen for Escape key and clicks outside to dismiss clear confirmation popover
  useEffect(() => {
    if (!showClearConfirm) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowClearConfirm(false)
      }
    }

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      const popover = document.getElementById('clear-confirm-popover')
      const trashBtn = document.getElementById('trash-icon-btn')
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
      className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-panel/30 shrink-0 h-[53px] select-none"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Left: session name + subtitle */}
      <div
        className={`flex items-center gap-2.5 min-w-0 ${
          isMac && isSidebarCollapsed ? 'pl-[75px]' : ''
        }`}
      >
        {isSidebarCollapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onExpandSidebar}
                style={{ WebkitAppRegion: 'no-drag' } as any}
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
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-foreground leading-snug truncate max-w-[200px] sm:max-w-[300px]">
            {sessionName}
          </p>
          <p className="text-[10px] font-medium text-muted-foreground/85 leading-none mt-1 uppercase tracking-wider">
            {modelName.split('/')[1] || modelName}
          </p>
        </div>
      </div>

      {/* Right: Clear + Download + Maximize icon buttons */}
      <div className="flex items-center gap-1.5" style={{ WebkitAppRegion: 'no-drag' } as any}>
        {/* Toggle Terminal Sidebar */}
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
            {showTerminal ? 'Hide Terminal' : 'Show Terminal'}
          </TooltipContent>
        </Tooltip>

        {/* Project Path Tooltip Info */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button className="flex items-center justify-center size-7 rounded-lg bg-transparent border border-border/80 text-muted-foreground cursor-pointer hover:text-foreground hover:bg-muted/80 transition-all">
              <Info className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent
            side="bottom"
            align="center"
            className="max-w-[450px] whitespace-nowrap overflow-hidden text-ellipsis"
          >
            <span className="font-mono text-[10px]">{projectPath || 'No project selected'}</span>
          </TooltipContent>
        </Tooltip>

        {/* Clear history */}
        <div className="relative">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                id="trash-icon-btn"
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

          {/* Clear confirmation dialog */}
          {showClearConfirm && (
            <div
              id="clear-confirm-popover"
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

        {/* Download */}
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

        {/* Maximize */}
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
