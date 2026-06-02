import { useState, useEffect, useRef } from 'react'

export interface SessionItemProps {
  session: any
  isActive: boolean
  onSelect: () => void
  onDelete: () => void
  onRename: (title: string) => void
}

export default function SessionItem({
  session,
  isActive,
  onSelect,
  onDelete,
  onRename
}: SessionItemProps) {
  const [isEditing, setIsEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(session.title)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [isEditing])

  useEffect(() => {
    setEditTitle(session.title)
  }, [session.title])

  const handleSave = () => {
    if (editTitle.trim() && editTitle.trim() !== session.title) {
      onRename(editTitle.trim())
    }
    setIsEditing(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSave()
    } else if (e.key === 'Escape') {
      setEditTitle(session.title)
      setIsEditing(false)
    }
  }

  return (
    <div
      onClick={() => !isEditing && onSelect()}
      className={`group flex items-center justify-between px-2.5 py-1.5 rounded-md transition-all cursor-pointer text-xs ${
        isActive
          ? 'bg-accent/10 text-accent-foreground font-semibold border-l-2 border-accent'
          : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
      }`}
    >
      <div className="flex items-center min-w-0 flex-1 mr-1">
        {isEditing ? (
          <input
            ref={inputRef}
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={handleSave}
            onKeyDown={handleKeyDown}
            className="w-full bg-background text-foreground border border-border rounded px-1 py-0.5 text-[11px] focus:outline-none focus:ring-1 focus:ring-accent font-normal"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="truncate pr-1 select-none">{session.title}</span>
        )}
      </div>

      {!isEditing && (
        <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 shrink-0 transition-opacity">
          <button
            onClick={(e) => {
              e.stopPropagation()
              setIsEditing(true)
            }}
            className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Edit"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
            </svg>
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (
                confirm(
                  'Archive this chat session? Messages in this session will be preserved but hidden.'
                )
              ) {
                onDelete()
              }
            }}
            className="p-0.5 rounded hover:bg-muted text-destructive hover:text-destructive/80 transition-colors cursor-pointer"
            title="Archive"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
          </button>
        </div>
      )}
    </div>
  )
}
