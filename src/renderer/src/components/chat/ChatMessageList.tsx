import React, { useState, useCallback, useMemo, memo, useRef } from 'react'
import MessageItem from './MessageItem'
import { Message, ToolCall, ImageAttachment } from '../../types/chat'
import { AlertTriangle, Loader2, X } from 'lucide-react'
import { ImagePreviewDialog } from './ImagePreviewDialog'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useChatSearchStore } from '../../stores/chat-search-store'

interface Props {
  messages: Message[]
  toolCallsMap: Record<string, ToolCall[]>
  isLoading: boolean
  isStreaming: boolean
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
  projectPath?: string
}

const ChatMessageList = memo(function ChatMessageList({
  messages,
  toolCallsMap,
  isLoading,
  isStreaming,
  isCompressingContext,
  hasApiKey,
  isSettingsLoaded,
  activeProjectId,
  messagesEndRef,
  scrollContainerRef,
  onScroll,
  onOpenSettings,
  onEditMessage,
  isFetchingMore = false,
  projectPath
}: Props): React.JSX.Element {
  const [previewImage, setPreviewImage] = useState<{ src: string; alt?: string } | null>(null)

  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const queuedMessagesBySession = useChatSessionStore((s) => s.queuedMessagesBySession)
  const setQueuedMessage = useChatSessionStore((s) => s.setQueuedMessage)
  const queuedMessage = activeSessionId ? queuedMessagesBySession[activeSessionId] : undefined
  const isSearchActive = useChatSearchStore((s) => s.isSearchActive)
  const searchKeyword = useChatSearchStore((s) => s.searchKeyword)
  const searchMatches = useChatSearchStore((s) => s.searchMatches)
  const isSearching = useChatSearchStore((s) => s.isSearching)
  const isShowingSearchResults = isSearchActive && !!searchKeyword.trim()
  const displayedMessages = isShowingSearchResults ? searchMatches : messages

  const handlePreviewImage = useCallback((src: string, alt?: string) => {
    setPreviewImage({ src, alt })
  }, [])

  // Cache to store the stable arrays of ToolCall[] per message ID
  const stableToolCallsCacheRef = useRef<Record<string, ToolCall[]>>({})

  const stableToolCallsMap = useMemo(() => {
    const nextMap: Record<string, ToolCall[]> = {}

    for (const [id, calls] of Object.entries(toolCallsMap)) {
      if (!calls) continue
      const prevCalls = stableToolCallsCacheRef.current[id]

      const isIdentical =
        prevCalls &&
        prevCalls.length === calls.length &&
        prevCalls.every((call, idx) => {
          const nextCall = calls[idx]
          return (
            call.id === nextCall.id &&
            call.status === nextCall.status &&
            call.durationMs === nextCall.durationMs &&
            call.step === nextCall.step
          )
        })

      if (isIdentical) {
        nextMap[id] = prevCalls
      } else {
        nextMap[id] = calls
      }
    }

    stableToolCallsCacheRef.current = nextMap
    return nextMap
  }, [toolCallsMap])

  const streamingAssistantId = useMemo(() => {
    if (!isStreaming) return null

    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'assistant') return messages[index].id
    }

    return null
  }, [isStreaming, messages])

  return (
    <div
      key={activeProjectId ?? 'no-project'}
      ref={scrollContainerRef}
      onScroll={onScroll}
      className="flex-1 space-y-4 overflow-y-auto px-3 pt-4 sm:px-5 lg:px-6"
      style={{ willChange: 'transform' }}
    >
      {messages.length === 0 && !isSearchActive && (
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

      {isFetchingMore && !isShowingSearchResults && (
        <div className="flex justify-center py-2" aria-hidden>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-foreground/[0.04] text-[11px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Loading older messages...</span>
          </div>
        </div>
      )}

      {isShowingSearchResults && !isSearching && displayedMessages.length === 0 && (
        <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
          No messages found
        </div>
      )}

      {displayedMessages.map((msg) => (
        <MessageItem
          key={msg.tempId || msg.id}
          msg={msg}
          toolCalls={
            stableToolCallsMap[msg.id] || (msg.tempId ? stableToolCallsMap[msg.tempId] : undefined)
          }
          isLoading={isLoading}
          isStreaming={msg.id === streamingAssistantId}
          onEditMessage={onEditMessage}
          onPreviewImage={handlePreviewImage}
          projectPath={projectPath}
        />
      ))}

      {queuedMessage && !isShowingSearchResults && (
        <div className="flex justify-end max-w-3xl mx-auto w-full px-1">
          <div className="max-w-md w-full px-4 py-3 rounded-2xl rounded-br-md bg-accent/5 text-accent-foreground border border-accent/20 flex flex-col gap-1.5 shadow-sm animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="flex items-center justify-between gap-4 select-none">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold text-accent uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                <span>Queued</span>
              </div>
              <button
                onClick={() => activeSessionId && setQueuedMessage(activeSessionId, undefined)}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 border border-transparent hover:border-destructive/20 transition-all cursor-pointer"
                title="Cancel Queued Message"
              >
                <X className="size-3" />
                <span>Cancel</span>
              </button>
            </div>
            <p className="whitespace-pre-wrap text-sm text-foreground/80 leading-relaxed font-normal">
              {queuedMessage.content}
            </p>
            {queuedMessage.attachments && queuedMessage.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1 select-none">
                {queuedMessage.attachments.map((att) => (
                  <div
                    key={att.id}
                    onClick={() => setPreviewImage({ src: att.dataUrl, alt: att.name })}
                    className="relative size-12 rounded-lg border border-border overflow-hidden bg-background cursor-zoom-in hover:opacity-90 transition-opacity"
                  >
                    <img src={att.dataUrl} alt={att.name} className="size-full object-cover" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {isLoading && !isShowingSearchResults && (
        <div className="flex justify-start max-w-3xl mx-auto w-full px-1">
          <div className="max-w-[40rem] flex items-center gap-1.5 text-muted-foreground">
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
      {/* Bottom spacer: small gap so last message doesn't touch input bar */}
      <div className="h-2 shrink-0" aria-hidden />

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
})

export default ChatMessageList
