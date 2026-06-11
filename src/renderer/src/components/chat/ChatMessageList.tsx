import MessageItem from './MessageItem'
import { Message, ToolCall } from '../../types/chat'

interface Props {
  messages: Message[]
  toolCallsMap: Record<string, ToolCall[]>
  isLoading: boolean
  isCompressingContext: boolean
  hasApiKey: boolean
  activeProjectId: string | null
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  onScroll: () => void
  onOpenSettings: () => void
  onEditMessage: (messageId: string, newContent: string) => void
  isFetchingMore?: boolean
  searchKeyword?: string
}

export default function ChatMessageList({
  messages,
  toolCallsMap,
  isLoading,
  isCompressingContext,
  hasApiKey,
  activeProjectId,
  messagesEndRef,
  scrollContainerRef,
  onScroll,
  onOpenSettings,
  onEditMessage,
  isFetchingMore = false,
  searchKeyword = ''
}: Props): React.JSX.Element {
  return (
    <div
      key={activeProjectId ?? 'no-project'}
      ref={scrollContainerRef}
      onScroll={onScroll}
      className="flex-1 overflow-y-auto p-4 space-y-4"
    >
      {messages.length === 0 && (
        <div className="flex flex-col items-center justify-center h-full text-center">
          <div className="w-16 h-16 rounded-2xl bg-linear-to-br from-accent/20 to-accent/10 flex items-center justify-center mb-4 border border-accent/10">
            <span className="text-3xl">🤖</span>
          </div>
          <h2 className="text-lg font-semibold text-foreground mb-1">MyAgent</h2>
          <p className="text-sm text-muted-foreground max-w-xs mb-4">
            AI Engineering Workspace — select an agent and start giving commands.
          </p>
          {!hasApiKey && (
            <button
              onClick={onOpenSettings}
              className="px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-medium hover:bg-amber-500/15 transition-colors"
            >
              ⚠ Configure API Key to start
            </button>
          )}
        </div>
      )}

      {isFetchingMore && (
        <div className="flex justify-center py-2" aria-hidden>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted/50 border border-border/50 text-[11px] text-muted-foreground">
            <svg
              className="animate-spin h-3.5 w-3.5 text-accent"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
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
          searchKeyword={searchKeyword}
        />
      ))}

      {isLoading && (
        <div className="flex justify-start">
          <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-muted/80 border border-border/50">
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse"
                style={{ animationDelay: '0.15s' }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse"
                style={{ animationDelay: '0.3s' }}
              />
              <span className="text-xs text-muted-foreground ml-2">
                {isCompressingContext ? 'Compressing chat history...' : 'Thinking...'}
              </span>
            </div>
          </div>
        </div>
      )}
      <div ref={messagesEndRef} />
    </div>
  )
}
