import MessageItem from './MessageItem'
import { Message, ToolCall } from '../../types/chat'

interface Props {
  messages: Message[]
  toolCallsMap: Record<string, ToolCall[]>
  isLoading: boolean
  isCompressingContext: boolean
  hasApiKey: boolean
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  onOpenSettings: () => void
}

export default function ChatMessageList({
  messages,
  toolCallsMap,
  isLoading,
  isCompressingContext,
  hasApiKey,
  messagesEndRef,
  onOpenSettings
}: Props): React.JSX.Element {
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {messages.length === 0 && (
        <div className="flex flex-col items-center justify-center h-full text-center">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-700/10 flex items-center justify-center mb-4 border border-emerald-500/10">
            <span className="text-3xl">🤖</span>
          </div>
          <h2 className="text-lg font-semibold text-zinc-300 mb-1">MyAgent</h2>
          <p className="text-sm text-zinc-600 max-w-xs mb-4">
            AI Engineering Workspace — pilih agent dan mulai berikan perintah.
          </p>
          {!hasApiKey && (
            <button
              onClick={onOpenSettings}
              className="px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-medium hover:bg-amber-500/15 transition-colors"
            >
              ⚠ Konfigurasi API Key untuk mulai
            </button>
          )}
        </div>
      )}

      {messages.map((msg) => (
        <MessageItem key={msg.id} msg={msg} toolCalls={toolCallsMap[msg.id]} />
      ))}

      {isLoading && (
        <div className="flex justify-start">
          <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-zinc-800/80 border border-zinc-700/50">
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                style={{ animationDelay: '0.15s' }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                style={{ animationDelay: '0.3s' }}
              />
              <span className="text-xs text-zinc-500 ml-2">
                {isCompressingContext ? 'Mengompresi sejarah percakapan...' : 'Thinking...'}
              </span>
            </div>
          </div>
        </div>
      )}
      <div ref={messagesEndRef} />
    </div>
  )
}
