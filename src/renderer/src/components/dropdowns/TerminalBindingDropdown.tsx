import { useCallback, useEffect, useRef, useState } from 'react'
import { Terminal, Unplug } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useProjectStore } from '../../stores/project-store'
import { cn } from '@renderer/lib/utils'

interface TerminalSessionRow {
  id: string
  title?: string
  status?: string
  cwd?: string
}

interface Props {
  onOpen?: () => void
  compact?: boolean
  /**
   * Called when the user picks a terminal so the right dock can switch to it.
   * Parent should open the Terminal tab and set the embedded session.
   */
  onSelectTerminal?: (terminalSessionId: string) => void
  /** Optional: open the terminal dock / spawn flow when none exist. */
  onRequestTerminalDock?: () => void
}

/**
 * Compact dropdown to bind the active chat session to a project PTY.
 * Bound terminals are used by agent terminal tools (Phase 13 M1).
 */
export default function TerminalBindingDropdown({
  onOpen,
  compact,
  onSelectTerminal,
  onRequestTerminalDock
}: Props): React.JSX.Element {
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const sessions = useChatSessionStore((s) => s.sessions)
  const updateBoundTerminal = useChatSessionStore((s) => s.updateBoundTerminal)

  const activeChat = sessions.find((s) => s.id === activeSessionId)
  const boundId = activeChat?.bound_terminal_session_id ?? null

  const [open, setOpen] = useState(false)
  const [terminals, setTerminals] = useState<TerminalSessionRow[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const loadTerminals = useCallback(async () => {
    if (!activeProject?.id) {
      setTerminals([])
      return
    }
    setIsLoading(true)
    try {
      const list = await window.api.terminal.list(activeProject.id)
      setTerminals(list.filter((s) => s.status === 'active'))
    } catch (err) {
      console.error('Failed to list terminal sessions for binding:', err)
      setTerminals([])
    } finally {
      setIsLoading(false)
    }
  }, [activeProject?.id])

  useEffect(() => {
    void loadTerminals()
  }, [loadTerminals, activeSessionId])

  useEffect(() => {
    if (!open) return
    void loadTerminals()
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, loadTerminals])

  useEffect(() => {
    const handleClose = () => setOpen(false)
    window.addEventListener('settings-modal-opened', handleClose)
    return () => window.removeEventListener('settings-modal-opened', handleClose)
  }, [])

  const handleOpen = () => {
    if (!activeProject?.id || !activeSessionId) return
    setOpen((v) => !v)
    onOpen?.()
  }

  const handleSelect = async (terminalSessionId: string) => {
    if (!activeSessionId) return
    try {
      await updateBoundTerminal(activeSessionId, terminalSessionId)
      onSelectTerminal?.(terminalSessionId)
      setOpen(false)
    } catch (err) {
      console.error('Failed to bind terminal:', err)
    }
  }

  const handleClear = async () => {
    if (!activeSessionId) return
    try {
      await updateBoundTerminal(activeSessionId, null)
      setOpen(false)
    } catch (err) {
      console.error('Failed to clear terminal binding:', err)
    }
  }

  const boundTerminal = terminals.find((t) => t.id === boundId)
  const boundStale = !!boundId && !boundTerminal

  const label = !activeProject?.id
    ? 'No project'
    : !activeSessionId
      ? 'No chat'
      : boundTerminal
        ? (boundTerminal.title || 'Terminal').slice(0, 18)
        : boundStale
          ? 'Stale bind'
          : 'Auto dock'

  const title = boundTerminal
    ? `Agent uses: ${boundTerminal.title || boundTerminal.id}`
    : boundStale
      ? 'Bound terminal is no longer active — pick another'
      : 'Agent uses the terminal open in the right dock (or first active)'

  const disabled = !activeProject?.id || !activeSessionId

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={handleOpen}
        disabled={disabled}
        title={title}
        aria-label="Bind terminal for this chat"
        className={cn(
          'flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border bg-transparent text-muted-foreground text-[11px] whitespace-nowrap cursor-pointer hover:border-foreground/20 hover:text-foreground transition-colors max-w-[160px]',
          disabled && 'opacity-50 cursor-not-allowed',
          boundStale && 'border-amber-500/50 text-amber-600 dark:text-amber-400',
          boundTerminal && 'border-accent/30 text-foreground'
        )}
      >
        <Terminal className="size-3 shrink-0 opacity-80" />
        <span className={cn('font-medium', compact && 'truncate')}>{label}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="shrink-0 opacity-70"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="absolute bottom-[calc(100%+4px)] right-0 z-[200] w-[min(240px,calc(100vw-2rem))] max-h-[min(280px,50vh)] overflow-y-auto overflow-x-hidden bg-panel border border-border rounded-lg p-1 shadow-lg">
          <p className="text-[10px] text-muted-foreground tracking-widest uppercase px-2 py-1">
            Terminal for this chat
          </p>

          {isLoading && <p className="px-2 py-1.5 text-[11px] text-muted-foreground">Loading…</p>}

          {!isLoading && terminals.length === 0 && (
            <div className="px-2 py-2 space-y-2">
              <p className="text-[11px] text-muted-foreground">
                No active terminals in this project.
              </p>
              {onRequestTerminalDock && (
                <button
                  type="button"
                  onClick={() => {
                    onRequestTerminalDock()
                    setOpen(false)
                  }}
                  className="w-full px-2 py-1.5 text-xs rounded-md border border-border hover:bg-muted/60 text-foreground cursor-pointer text-left"
                >
                  Open terminal dock
                </button>
              )}
            </div>
          )}

          {!isLoading &&
            terminals.map((terminal, index) => {
              const isSelected = boundId === terminal.id
              return (
                <button
                  key={terminal.id}
                  type="button"
                  onClick={() => void handleSelect(terminal.id)}
                  className={cn(
                    'flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors',
                    isSelected ? 'bg-muted/60' : 'bg-transparent hover:bg-muted/60'
                  )}
                  title={terminal.cwd || terminal.id}
                >
                  <span className="text-[10px] tabular-nums text-muted-foreground w-4 shrink-0">
                    {index + 1}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs text-foreground truncate">
                      {terminal.title || `Terminal ${index + 1}`}
                    </span>
                  </span>
                  {isSelected && (
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#4ade80"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </button>
              )
            })}

          {terminals.length > 0 && (
            <>
              <div className="h-px bg-border my-1" />
              <button
                type="button"
                onClick={() => void handleClear()}
                className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md bg-transparent text-left cursor-pointer hover:bg-muted/60 transition-colors"
              >
                <Unplug className="size-3 text-muted-foreground shrink-0" />
                <span className="flex-1 text-xs text-muted-foreground">
                  Auto (follow dock / first active)
                </span>
                {!boundId && (
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#4ade80"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
