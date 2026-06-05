import { useState, useEffect, useRef } from 'react'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Pencil, Archive } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'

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

  const runningSessionIds = useChatSessionStore((state) => state.runningSessionIds)
  const isSessionLoading = !!runningSessionIds[session.id]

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
      className={`group flex items-center justify-between px-2.5 py-1 rounded-md transition-all cursor-pointer text-xs min-w-0 h-8 ${
        isActive
          ? 'bg-accent/10 text-accent-foreground font-semibold border-l-2 border-accent'
          : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
      }`}
    >
      <div className="flex-1 min-w-0 mr-1.5 flex items-center gap-1.5">
        {isEditing ? (
          <Input
            ref={inputRef}
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={handleSave}
            onKeyDown={handleKeyDown}
            className="h-6 w-full bg-background text-foreground border-border rounded px-1.5 py-0.5 text-[11px] focus:outline-none focus-visible:ring-1 focus-visible:ring-accent font-normal"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <>
            <span className="truncate select-none py-1 block w-full">{session.title}</span>
            {isSessionLoading && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse shrink-0"
                title="Running agent..."
              />
            )}
          </>
        )}
      </div>

      {!isEditing && (
        <div className="w-0 opacity-0 group-hover:w-auto group-hover:opacity-100 flex items-center gap-1 shrink-0 transition-all duration-200 overflow-hidden ml-auto">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={(e) => {
                  e.stopPropagation()
                  setIsEditing(true)
                }}
                className="text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <Pencil className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-[10px] px-2 py-1">
              Rename
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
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
                className="text-destructive hover:text-destructive/80 hover:bg-destructive/10 cursor-pointer"
              >
                <Archive className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-[10px] px-2 py-1">
              Archive Session
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  )
}
