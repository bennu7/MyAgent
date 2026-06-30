import React, { useMemo, useState, useRef } from 'react'
import { Message, ImageAttachment } from '@renderer/types/chat'
import MarkdownResponse from '../MarkdownResponse'
import { highlightReactNode } from '@renderer/lib/highlight'
import { formatDeviceTime, formatResponseDuration } from './message-item-utils'
import { useChatSearchStore } from '@renderer/stores/chat-search-store'
import { ChevronDown, ChevronUp, Paperclip, X, AlertCircle } from 'lucide-react'
import { renderFileIcon } from '@renderer/lib/file-icons'
import { compressAndResizeImage } from '@renderer/hooks/chat/useImageAttachments'

interface ContentBlockProps {
  msg: Message
  isLoading?: boolean
  isStreaming?: boolean
  isEditing: boolean
  editText: string
  setEditText: (text: string) => void
  editAttachments?: ImageAttachment[]
  setEditAttachments?: React.Dispatch<React.SetStateAction<ImageAttachment[]>>
  handleCancelEdit: () => void
  handleSaveEdit: () => void
  onPreviewImage?: (src: string, alt?: string) => void
  projectPath?: string
}

import { useMentionPicker } from '../../hooks/chat/useMentionPicker'
import { MentionPickerPopover } from './MentionPickerPopover'
import { renderMentionHighlightOverlayText, isMentionFolder } from '../../lib/mention-highlight'

const MENTION_REGEX = /@\[([^\]]+)\]/g

function renderTextWithMentions(text: string, activeKeyword: string): React.ReactNode {
  const regex = new RegExp(MENTION_REGEX.source, 'g')
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    const matchIndex = match.index
    const path = match[1]

    if (matchIndex > lastIndex) {
      const segment = text.substring(lastIndex, matchIndex)
      parts.push(activeKeyword ? highlightReactNode(segment, activeKeyword) : segment)
    }

    const isFolder = isMentionFolder(path)
    const basename = path.split(/[/\\]/).pop() || path

    parts.push(
      <span
        key={matchIndex}
        title={path}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 mx-0.5 rounded bg-accent/10 border border-accent/20 text-foreground font-mono text-[12px] select-none align-middle font-medium"
      >
        {renderFileIcon({
          path,
          isFolder,
          className: 'w-3.5 h-3.5 shrink-0'
        })}
        <span>{basename}</span>
      </span>
    )

    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    const segment = text.substring(lastIndex)
    parts.push(activeKeyword ? highlightReactNode(segment, activeKeyword) : segment)
  }

  return parts.length > 0 ? <React.Fragment>{parts}</React.Fragment> : text
}

export const MessageContentBlock = React.memo(
  function MessageContentBlock({
    msg,
    isLoading = false,
    isStreaming = false,
    isEditing,
    editText,
    setEditText,
    editAttachments,
    setEditAttachments,
    handleCancelEdit,
    handleSaveEdit,
    onPreviewImage,
    projectPath
  }: ContentBlockProps): React.JSX.Element {
    const textareaRef = useRef<HTMLTextAreaElement>(null)
    const overlayRef = useRef<HTMLDivElement>(null)

    // Sync overlay scroll with edit textarea
    React.useEffect(() => {
      if (overlayRef.current && textareaRef.current) {
        overlayRef.current.scrollTop = textareaRef.current.scrollTop
      }
    }, [editText])

    const mentionPicker = useMentionPicker({
      textareaRef,
      value: editText,
      onChange: setEditText,
      projectPath,
      enabled: isEditing
    })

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

    const [editError, setEditError] = useState<string | null>(null)
    const fileInputRef = useRef<HTMLInputElement | null>(null)

    const handleAttachmentClick = () => {
      fileInputRef.current?.click()
    }

    const handleRemoveEditAttachment = (id: string) => {
      if (setEditAttachments) {
        setEditAttachments((prev) => prev.filter((att) => att.id !== id))
      }
    }

    const handleAddFiles = async (files: File[]) => {
      setEditError(null)
      const imageFiles = files.filter((f) => f.type.startsWith('image/'))
      if (imageFiles.length === 0) return

      const maxAttachments = 10
      const currentCount = editAttachments ? editAttachments.length : 0
      if (currentCount + imageFiles.length > maxAttachments) {
        setEditError(`Maximum ${maxAttachments} images per message`)
        return
      }

      const newAttachments: ImageAttachment[] = []
      for (const file of imageFiles) {
        const maxFileSize = 20 * 1024 * 1024 // 20MB
        if (file.size > maxFileSize) {
          setEditError(`File size of "${file.name}" exceeds the 20MB limit`)
          continue
        }

        try {
          const { dataUrl, mimeType, size } = await compressAndResizeImage(file)
          newAttachments.push({
            id: crypto.randomUUID(),
            name: file.name,
            mimeType,
            size,
            dataUrl
          })
        } catch (err) {
          console.error('Failed to compress image:', err)
          setEditError(`Failed to process "${file.name}"`)
        }
      }

      if (newAttachments.length > 0 && setEditAttachments) {
        setEditAttachments((prev) => [...prev, ...newAttachments])
      }
    }

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files
      if (files && files.length > 0) {
        await handleAddFiles(Array.from(files))
      }
    }

    const handlePasteImage = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData.items
      const files: File[] = []
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) files.push(file)
        }
      }
      if (files.length > 0) {
        e.preventDefault()
        await handleAddFiles(files)
      }
    }

    if (msg.role === 'user' && isEditing) {
      const hasAttachments = editAttachments && editAttachments.length > 0
      return (
        <div className="flex flex-col gap-2 w-full max-w-3xl ml-auto bg-panel p-3.5 rounded-2xl border border-border shadow-sm relative">
          {/* Textarea — edit with custom overlay highlighting */}
          <div className="relative w-full">
            <MentionPickerPopover
              isOpen={mentionPicker.isOpen}
              items={mentionPicker.items}
              selectedIndex={mentionPicker.selectedIndex}
              isLoading={mentionPicker.isLoading}
              caretCoords={mentionPicker.caretCoords}
              onSelectItem={mentionPicker.selectItem}
              textareaRef={textareaRef}
              query={mentionPicker.query}
            />
            <div className="relative w-full rounded-lg border border-border bg-background focus-within:ring-1 focus-within:ring-accent/50 transition-shadow overflow-hidden">
              {/* Visual highlight overlay */}
              <div
                ref={overlayRef}
                className="absolute inset-0 pointer-events-none w-full px-3 py-2 text-sm leading-relaxed text-foreground whitespace-pre-wrap wrap-break-words overflow-y-auto overflow-x-hidden min-h-20"
                aria-hidden="true"
              >
                {renderMentionHighlightOverlayText(editText)}
                {!editText && (
                  <span className="text-muted-foreground/60 select-none pointer-events-none">
                    Edit your message...
                  </span>
                )}
              </div>

              <textarea
                ref={textareaRef}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => {
                  if (mentionPicker.handleKeyDown(e)) {
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSaveEdit()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    handleCancelEdit()
                  }
                }}
                onPaste={handlePasteImage}
                onScroll={(e) => {
                  if (overlayRef.current) {
                    overlayRef.current.scrollTop = e.currentTarget.scrollTop
                  }
                }}
                placeholder=""
                disabled={isLoading}
                style={{ color: 'transparent', caretColor: 'var(--foreground)' }}
                className="w-full bg-transparent border-0 px-3 py-2 text-transparent text-sm leading-relaxed resize-none focus:outline-none min-h-20 overflow-y-auto relative z-10"
                autoFocus
              />
            </div>
          </div>

          {editError && (
            <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-1.5 flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 min-w-0 truncate">{editError}</span>
            </div>
          )}

          {hasAttachments && (
            <div className="flex flex-wrap gap-2 py-1.5 mb-0.5">
              {editAttachments.map((att) => (
                <div
                  key={att.id}
                  className="relative group w-16 h-16 rounded-lg overflow-hidden border border-border bg-background shadow-sm"
                >
                  <img src={att.dataUrl} alt={att.name} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => handleRemoveEditAttachment(att.id)}
                    disabled={isLoading}
                    className="absolute top-1 right-1 flex items-center justify-center w-4.5 h-4.5 rounded-full bg-black/60 text-white hover:bg-black/80 hover:scale-105 transition-all cursor-pointer"
                    title="Remove image"
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 mt-0.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleAttachmentClick}
                disabled={isLoading}
                className="flex items-center justify-center w-7 h-7 rounded-md border border-border/50 bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title="Lampirkan Gambar"
              >
                <Paperclip size={14} />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            <div className="flex items-center gap-2">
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
                disabled={isLoading || (!editText.trim() && !hasAttachments)}
                className="px-3 py-1.5 text-xs rounded-lg bg-accent text-accent-foreground hover:bg-accent/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Save & Re-send
              </button>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div
        className={`text-sm leading-relaxed warp-break-words [word-break:break-word] ${
          msg.role === 'user'
            ? 'w-full px-4 py-3 rounded-2xl rounded-br-md text-foreground border border-user-bubble-border'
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
            <MarkdownResponse
              content={msg.content}
              searchKeyword={activeKeyword}
              isStreaming={isStreaming}
            />
          </div>
        ) : (
          <div>
            <p className="whitespace-pre-wrap">
              {renderTextWithMentions(displayText, activeKeyword)}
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
  },
  (prev, next) => {
    // If streaming, always re-render to display the stream content accurately
    if (prev.isStreaming || next.isStreaming) {
      return false
    }

    return (
      prev.msg.id === next.msg.id &&
      prev.msg.content === next.msg.content &&
      prev.msg.isCompacted === next.msg.isCompacted &&
      prev.isLoading === next.isLoading &&
      prev.isEditing === next.isEditing &&
      prev.editText === next.editText &&
      prev.editAttachments === next.editAttachments &&
      prev.projectPath === next.projectPath &&
      prev.handleSaveEdit === next.handleSaveEdit &&
      prev.handleCancelEdit === next.handleCancelEdit &&
      prev.onPreviewImage === next.onPreviewImage &&
      prev.setEditText === next.setEditText &&
      prev.setEditAttachments === next.setEditAttachments
    )
  }
)
