import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Plus, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface TerminalSessionRow {
  id: string
  title?: string
  status?: 'active' | 'detached' | 'ended'
}

interface Props {
  sessions: TerminalSessionRow[]
  activeSessionId: string | null
  /** Chat-session bound PTY (Phase 13) — highlighted even if not the focused dock tab. */
  boundSessionId?: string | null
  onSelectSession: (id: string) => void
  onAddSession: () => void
  onKillSession: (id: string) => void
  onRenameSession: (id: string, title: string) => void
  onOpenSessionPicker: () => void
}

function sessionLabel(session: TerminalSessionRow, index: number): string {
  const base = session.title?.trim() || `Terminal ${index + 1}`
  if (session.status === 'detached') return `${base} (restored)`
  return base
}

/**
 * Horizontal terminal session tabs for the workspace dock.
 * Double-click (or double-tap) a tab to rename in place; sibling tabs stay visible.
 */
export default function TerminalDockSessionTabs({
  sessions,
  activeSessionId,
  boundSessionId = null,
  onSelectSession,
  onAddSession,
  onKillSession,
  onRenameSession,
  onOpenSessionPicker
}: Props): React.JSX.Element {
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const lastTapRef = useRef<Record<string, number>>({})

  useEffect(() => {
    if (renamingSessionId && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [renamingSessionId])

  const startRename = (session: TerminalSessionRow, index: number) => {
    setRenamingSessionId(session.id)
    setEditTitle(sessionLabel(session, index))
  }

  const cancelRename = () => {
    setRenamingSessionId(null)
  }

  const saveRename = (session: TerminalSessionRow, index: number) => {
    const trimmed = editTitle.trim()
    const current = sessionLabel(session, index)
    if (trimmed && trimmed !== current) {
      onRenameSession(session.id, trimmed)
    }
    setRenamingSessionId(null)
  }

  const handleTabActivate = (session: TerminalSessionRow, index: number) => {
    if (renamingSessionId === session.id) return

    if (renamingSessionId) {
      const renamingSession = sessions.find((s) => s.id === renamingSessionId)
      const renamingIndex = sessions.findIndex((s) => s.id === renamingSessionId)
      if (renamingSession && renamingIndex >= 0) {
        saveRename(renamingSession, renamingIndex)
      } else {
        cancelRename()
      }
    }

    const now = Date.now()
    const lastTap = lastTapRef.current[session.id] ?? 0
    const isDoubleTap = now - lastTap < 350
    lastTapRef.current[session.id] = now

    if (isDoubleTap) {
      startRename(session, index)
      return
    }

    onSelectSession(session.id)
  }

  const handleRenameKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    session: TerminalSessionRow,
    index: number
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      saveRename(session, index)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      cancelRename()
    }
  }

  return (
    <div className="flex items-center gap-1 min-w-0">
      <div
        className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto scrollbar-none py-0.5"
        role="tablist"
        aria-label="Terminal sessions"
      >
        {sessions.map((session, index) => {
          const isActive = session.id === activeSessionId
          const isBound = !!boundSessionId && session.id === boundSessionId
          const isRenaming = renamingSessionId === session.id
          const label = sessionLabel(session, index)

          return (
            <div
              key={session.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => handleTabActivate(session, index)}
              onDoubleClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                startRename(session, index)
              }}
              title={isBound ? `${label} · bound to active chat` : label}
              className={cn(
                'group flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer select-none',
                // Viewing (active), not bound: strong light border + fill
                !isBound &&
                  isActive &&
                  'border-foreground/80 bg-muted/60 text-foreground shadow-sm',
                // Not viewing, not bound: bright gray border (easier scan, softer than active)
                !isBound &&
                  !isActive &&
                  'border-border bg-transparent text-muted-foreground hover:border-muted-foreground/50 hover:bg-muted/30 hover:text-foreground',
                // Bound + viewing: brighter sky blue + tint
                isBound &&
                  isActive &&
                  'ring-1 ring-sky-400/60 border-sky-400/70 bg-sky-500/15 text-foreground shadow-sm',
                // Bound + not viewing: brighter blue border only (no blue fill)
                isBound &&
                  !isActive &&
                  'ring-0 border-sky-400/55 bg-transparent text-muted-foreground hover:border-sky-400/70 hover:bg-sky-500/5'
              )}
            >
              {isRenaming ? (
                <input
                  ref={inputRef}
                  type="text"
                  value={editTitle}
                  size={Math.max(editTitle.length, label.length, 4)}
                  onChange={(e) => setEditTitle(e.target.value)}
                  onBlur={() => saveRename(session, index)}
                  onKeyDown={(e) => handleRenameKeyDown(e, session, index)}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="max-w-[9rem] min-w-[2.5rem] border-0 bg-transparent p-0 text-[11px] font-medium text-inherit outline-none focus:ring-0"
                  aria-label="Rename terminal session"
                />
              ) : (
                <span className="max-w-[9rem] truncate" title={label}>
                  {label}
                </span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  if (isRenaming) {
                    saveRename(session, index)
                  }
                  onKillSession(session.id)
                }}
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground/60 transition-colors cursor-pointer',
                  'hover:bg-destructive/10 hover:text-destructive',
                  isActive ? 'opacity-90' : 'opacity-0 group-hover:opacity-100',
                  isRenaming && 'opacity-90'
                )}
                aria-label={`Close ${label}`}
              >
                <X className="size-3" />
              </button>
            </div>
          )
        })}

        <button
          type="button"
          onClick={onAddSession}
          className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/60 text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground cursor-pointer"
          aria-label="Add terminal"
        >
          <Plus className="size-3.5" />
        </button>
      </div>

      {sessions.length > 1 && (
        <button
          type="button"
          onClick={onOpenSessionPicker}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground cursor-pointer"
          aria-label="Switch terminal session"
        >
          <ChevronDown className="size-3.5" />
        </button>
      )}
    </div>
  )
}
