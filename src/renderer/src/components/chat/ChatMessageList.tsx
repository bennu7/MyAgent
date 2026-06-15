import React, { useState } from 'react'
import MessageItem from './MessageItem'
import { Message, ToolCall, ImageAttachment } from '../../types/chat'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { ImagePreviewDialog } from './ImagePreviewDialog'

interface Props {
  messages: Message[]
  toolCallsMap: Record<string, ToolCall[]>
  isLoading: boolean
  isCompressingContext: boolean
  hasApiKey: boolean
  isSettingsLoaded: boolean
  activeProjectId: string | null
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  onScroll: () => void
  onOpenSettings: () => void
  onEditMessage: (messageId: string, newContent: string, attachments?: ImageAttachment[]) => void
  isFetchingMore?: boolean
}

export default function ChatMessageList({
  messages,
  toolCallsMap,
  isLoading,
  isCompressingContext,
  hasApiKey,
  isSettingsLoaded,
  activeProjectId,
  messagesEndRef,
  scrollContainerRef,
  onScroll,
  onOpenSettings,
  onEditMessage,
  isFetchingMore = false
}: Props): React.JSX.Element {
  const [previewImage, setPreviewImage] = useState<{ src: string; alt?: string } | null>(null)
  return (
    <div
      key={activeProjectId ?? 'no-project'}
      ref={scrollContainerRef}
      onScroll={onScroll}
      className="flex-1 space-y-5 overflow-y-auto px-3 py-4 sm:px-5 lg:px-6"
    >
      {messages.length === 0 && (
        <div className="flex flex-col items-center justify-center h-full text-center">
          <div className="mb-4 flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accent/70 text-base font-bold text-white shadow-sm shadow-accent/20 select-none">
            M
          </div>
          <h2 className="text-base font-semibold text-foreground mb-1 tracking-tight">
            How can I help?
          </h2>
          <p className="text-sm text-muted-foreground max-w-xs mb-4">
            Pick an agent and describe what you want to build.
          </p>
          {!isSettingsLoaded ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground/50">
              <span className="size-1 rounded-full bg-muted-foreground/30 animate-pulse" />
              <span
                className="size-1 rounded-full bg-muted-foreground/30 animate-pulse"
                style={{ animationDelay: '0.2s' }}
              />
              <span
                className="size-1 rounded-full bg-muted-foreground/30 animate-pulse"
                style={{ animationDelay: '0.4s' }}
              />
            </div>
          ) : (
            !hasApiKey && (
              <button
                onClick={onOpenSettings}
                className="flex items-center gap-2 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3.5 py-2 text-xs font-medium text-amber-400 transition-colors hover:bg-amber-500/15"
              >
                <AlertTriangle className="size-3.5" />
                Configure API key to start
              </button>
            )
          )}
        </div>
      )}

      {isFetchingMore && (
        <div className="flex justify-center py-2" aria-hidden>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-foreground/[0.04] text-[11px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Loading older messages...</span>
          </div>
        </div>
      )}

      {messages.map((msg) => (
        <MessageItem
          key={msg.id}
          msg={msg}
          toolCalls={toolCallsMap[msg.id]}
          isLoading={isLoading}
          onEditMessage={onEditMessage}
          onPreviewImage={(src, alt) => setPreviewImage({ src, alt })}
        />
      ))}

      {isLoading && (
        <div className="flex justify-start max-w-[72rem] mx-auto w-full">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-1.5 rounded-full bg-muted-foreground/50 animate-pulse" />
            <span
              className="size-1.5 rounded-full bg-muted-foreground/50 animate-pulse"
              style={{ animationDelay: '0.15s' }}
            />
            <span
              className="size-1.5 rounded-full bg-muted-foreground/50 animate-pulse"
              style={{ animationDelay: '0.3s' }}
            />
            <span className="text-xs ml-1.5">
              {isCompressingContext ? 'Compressing chat history...' : 'Thinking...'}
            </span>
          </div>
        </div>
      )}
      <div ref={messagesEndRef} />

      {previewImage && (
        <ImagePreviewDialog
          isOpen={!!previewImage}
          onClose={() => setPreviewImage(null)}
          src={previewImage.src}
          alt={previewImage.alt}
        />
      )}
    </div>
  )
}
