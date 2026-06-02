import { useState, useRef, useEffect } from 'react'
import type { TerminalTab } from '../../types/terminal'

interface Props {
  sessions: TerminalTab[]
  activeSessionId: string | null
  onSelectSession: (id: string) => void
  onCloseSession: (id: string) => void
  onRenameSession: (id: string, title: string) => void
}

export default function TerminalTabs({
  sessions,
  activeSessionId,
  onSelectSession,
  onCloseSession,
  onRenameSession
}: Props): React.JSX.Element {
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const lastClickTimeRef = useRef<{ [key: string]: number }>({})

  useEffect(() => {
    if (editingSessionId && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [editingSessionId])

  if (sessions.length === 0) return <div className="h-0" />

  const handleStartEdit = (e: React.MouseEvent, tab: TerminalTab) => {
    e.stopPropagation()
    setEditingSessionId(tab.id)
    setEditTitle(tab.title)
  }

  const handleSave = (id: string) => {
    const trimmed = editTitle.trim()
    if (trimmed && trimmed !== sessions.find((s) => s.id === id)?.title) {
      onRenameSession(id, trimmed)
    }
    setEditingSessionId(null)
  }

  const handleKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (e.key === 'Enter') {
      handleSave(id)
    } else if (e.key === 'Escape') {
      setEditingSessionId(null)
    }
  }

  const handleTabClick = (e: React.MouseEvent, tab: TerminalTab) => {
    if (editingSessionId === tab.id) return

    const now = Date.now()
    const lastClick = lastClickTimeRef.current[tab.id] || 0
    const delay = now - lastClick

    if (delay < 350) {
      // 2 quick taps/clicks -> rename session
      handleStartEdit(e, tab)
    } else {
      // 1 tap/click -> select session
      onSelectSession(tab.id)
    }
    lastClickTimeRef.current[tab.id] = now
  }

  return (
    <div className="flex border-b border-border bg-panel shrink-0 overflow-x-auto scrollbar-none">
      {sessions.map((tab) => {
        const isActive = activeSessionId === tab.id
        const isEditing = editingSessionId === tab.id
        return (
          <div
            key={tab.id}
            onClick={(e) => handleTabClick(e, tab)}
            className={`group flex items-center gap-2 px-4 py-2 text-xs font-medium border-r border-border transition-all cursor-pointer select-none ${
              isActive
                ? 'bg-background text-accent border-b-2 border-b-accent'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                tab.status === 'active' ? 'bg-accent' : 'bg-muted-foreground'
              }`}
            />
            {isEditing ? (
              <input
                ref={inputRef}
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onBlur={() => handleSave(tab.id)}
                onKeyDown={(e) => handleKeyDown(e, tab.id)}
                onClick={(e) => e.stopPropagation()}
                className="bg-panel border border-border rounded px-1 text-xs text-foreground focus:outline-none focus:border-accent w-24 h-5"
              />
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate max-w-[120px]" title={tab.title}>
                  {tab.title}
                </span>
                <button
                  onClick={(e) => handleStartEdit(e, tab)}
                  className="opacity-0 group-hover:opacity-100 hover:text-accent transition-opacity text-[10px] p-0.5 shrink-0"
                  title="Rename"
                >
                  ✏️
                </button>
              </div>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation()
                onCloseSession(tab.id)
              }}
              className="w-4 h-4 rounded flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors text-[9px] ml-1"
              title="Close session"
            >
              ✕
            </button>
          </div>
        )
      })}
    </div>
  )
}
