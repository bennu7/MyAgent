import React, { useMemo, useState } from 'react'
import { Message } from '../../types/chat'
import MarkdownResponse from '../MarkdownResponse'
import { highlightReactNode } from '../../lib/highlight'
import { formatDeviceTime, formatResponseDuration } from './message-item-utils'
import { useChatSearchStore } from '../../stores/chat-search-store'
import { ChevronDown, ChevronUp } from 'lucide-react'

interface ContentBlockProps {
  msg: Message
  isLoading?: boolean
  isEditing: boolean
  editText: string
  setEditText: (text: string) => void
  handleCancelEdit: () => void
  handleSaveEdit: () => void
  onPreviewImage?: (src: string, alt?: string) => void
}

export function MessageContentBlock({
  msg,
  isLoading = false,
  isEditing,
  editText,
  setEditText,
  handleCancelEdit,
  handleSaveEdit,
  onPreviewImage
}: ContentBlockProps): React.JSX.Element {
  const searchKeyword = useChatSearchStore((s) => (s.isSearchActive ? s.searchKeyword : ''))
  const [isExpanded, setIsExpanded] = useState(false)

  const activeKeyword = useMemo(() => {
    if (!searchKeyword || !msg.content) return ''
    const hasMatch = msg.content.toLowerCase().includes(searchKeyword.toLowerCase())
    return hasMatch ? searchKeyword : ''
  }, [searchKeyword, msg.content])

  const lines = useMemo(() => msg.content.split('\n'), [msg.content])
  const hasMoreThan10Lines = msg.role === 'user' && lines.length > 10

  const displayText = useMemo(() => {
    if (hasMoreThan10Lines && !isExpanded) {
      return lines.slice(0, 10).join('\n')
    }
    return msg.content
  }, [hasMoreThan10Lines, isExpanded, lines, msg.content])

  const images = useMemo(() => {
    if (msg.attachments && msg.attachments.length > 0) {
      return msg.attachments.map((att) => ({ src: att.dataUrl, name: att.name }))
    }
    if (msg.contentParts && msg.contentParts.length > 0) {
      return msg.contentParts
        .filter((p) => p.type === 'image')
        .map((p: any, idx) => ({
          src: p.data.startsWith('data:')
            ? p.data
            : `data:${p.mimeType || 'image/png'};base64,${p.data}`,
          name: p.fileName || `Image ${idx + 1}`
        }))
    }
    return []
  }, [msg.attachments, msg.contentParts])

  if (msg.role === 'user' && isEditing) {
    return (
      <div className="flex flex-col gap-2 w-full">
        <textarea
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              handleSaveEdit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              handleCancelEdit()
            }
          }}
          disabled={isLoading}
          className="w-full min-h-[80px] px-4 py-3 rounded-2xl text-sm leading-relaxed bg-panel text-foreground border border-border resize-y focus:outline-none focus:ring-1 focus:ring-accent/50"
          autoFocus
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCancelEdit}
            disabled={isLoading}
            className="px-3 py-1.5 text-xs rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveEdit}
            disabled={isLoading || !editText.trim()}
            className="px-3 py-1.5 text-xs rounded-lg bg-accent text-accent-foreground hover:bg-accent/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Save & Re-send
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className={`text-sm leading-relaxed break-words [word-break:break-word] ${
        msg.role === 'user'
          ? 'w-full px-4 py-3 rounded-2xl rounded-br-md bg-foreground/[0.05] text-foreground border border-border/60'
          : 'w-full text-foreground'
      } ${msg.isCompacted ? 'opacity-75' : ''} ${
        msg.role === 'user' && msg.isCompacted ? 'border-dashed' : ''
      }`}
    >
      {msg.role === 'assistant' && msg.agentName && (
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground/70 font-medium mb-2">
          {msg.agentName}
        </p>
      )}
      {msg.role === 'assistant' ? (
        <div>
          <MarkdownResponse content={msg.content} searchKeyword={activeKeyword} />
        </div>
      ) : (
        <div>
          <p className="whitespace-pre-wrap">
            {activeKeyword ? highlightReactNode(displayText, activeKeyword) : displayText}
            {hasMoreThan10Lines && !isExpanded && '...'}
          </p>
          {hasMoreThan10Lines && (
            <button
              type="button"
              onClick={() => setIsExpanded(!isExpanded)}
              className="mt-2 text-xs font-semibold text-accent hover:text-accent/80 hover:underline flex items-center gap-1 cursor-pointer"
            >
              {isExpanded ? (
                <>
                  Show less <ChevronUp className="size-3.5" />
                </>
              ) : (
                <>
                  Show more ({lines.length - 10} more lines) <ChevronDown className="size-3.5" />
                </>
              )}
            </button>
          )}

          {/* Render image attachments if any */}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3 mb-1">
              {images.map((img, idx) => (
                <div
                  key={idx}
                  className="relative group w-24 h-24 rounded-lg overflow-hidden border border-border bg-background shadow-sm hover:border-muted-foreground/30 transition-colors cursor-pointer"
                  onClick={() => {
                    if (onPreviewImage) {
                      onPreviewImage(img.src, img.name)
                    }
                  }}
                >
                  <img
                    src={img.src}
                    alt={img.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <svg
                      className="w-5 h-5 text-white"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v6m3-3H7"
                      />
                    </svg>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div
        className={`flex items-center gap-3 text-[10px] text-muted-foreground/70 mt-1.5 ${
          msg.role === 'user' ? 'justify-between' : 'justify-start'
        }`}
      >
        <div className="flex items-center gap-1.5">
          <span>{formatDeviceTime(msg.timestamp)}</span>
          {msg.isCompacted && (
            <span className="text-[9px] font-medium text-muted-foreground uppercase tracking-wider">
              · compacted
            </span>
          )}
        </div>
        {msg.role === 'assistant' && formatResponseDuration(msg.responseDurationMs) && (
          <span>{formatResponseDuration(msg.responseDurationMs)}</span>
        )}
      </div>
    </div>
  )
}
