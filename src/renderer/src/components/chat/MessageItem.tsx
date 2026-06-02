import { memo } from 'react'
import { Message, ToolCall } from '../../types/chat'
import ToolCallsAccordion from '../ToolCallsAccordion'
import MarkdownResponse from '../MarkdownResponse'

interface Props {
  msg: Message
  toolCalls?: ToolCall[]
}

const MessageItem = memo(function MessageItem({ msg, toolCalls }: Props): React.JSX.Element {
  if (msg.isSummary) {
    return (
      <div className="w-full py-2">
        <div className="mx-auto max-w-[95%] sm:max-w-[90%] bg-accent/5 border border-dashed border-accent/25 rounded-xl p-4 shadow-sm relative overflow-hidden backdrop-blur-sm">
          {/* Subtle background glow */}
          <div className="absolute -right-10 -top-10 w-24 h-24 bg-accent/10 rounded-full blur-xl pointer-events-none" />
          
          <div className="flex items-center gap-2 mb-2 text-accent">
            {/* Sparkles Icon */}
            <svg
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m0-12.728l.707.707m11.314 11.314l.707.707M12 7a5 5 0 100 10 5 5 0 000-10z" />
            </svg>
            <span className="text-xs font-bold uppercase tracking-wider">
              Konteks Obrolan Dikompresi
            </span>
          </div>

          <div className="text-[13px] text-foreground/80 leading-relaxed font-normal">
            <MarkdownResponse content={msg.content} />
          </div>

          <div className="flex justify-between items-center text-[10px] text-muted-foreground mt-3 pt-2 border-t border-border/40">
            <span>Pesan lama diarsipkan untuk menghemat token</span>
            <span>{formatDeviceTime(msg.timestamp)}</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      {msg.role === 'tool' ? (
        <div className="max-w-[80%] px-3 py-2 rounded-lg text-xs bg-blue-950/40 border border-blue-900/50 text-blue-300">
          <div className="flex items-center gap-2 mb-1">
            {msg.toolStatus === 'executing' ? (
              <>
                <span className="w-1 h-1 rounded-full bg-blue-400 animate-pulse" />
                <span className="font-mono font-semibold">{msg.toolName}</span>
                <span className="text-blue-500/70">executing...</span>
              </>
            ) : (
              <>
                <span className="w-1 h-1 rounded-full bg-green-400" />
                <span className="font-mono font-semibold">{msg.toolName}</span>
                <span className="text-green-500/70">completed</span>
              </>
            )}
          </div>
          <div className="text-[10px] text-blue-400/80 font-mono mb-1">Step {msg.step}</div>
          {msg.toolArgs && (
            <div className="text-[10px] text-blue-300/60 mb-1">
              Args: {JSON.stringify(msg.toolArgs).substring(0, 100)}...
            </div>
          )}
          {msg.toolStatus === 'completed' && msg.content && (
            <details className="mt-1">
              <summary className="cursor-pointer text-blue-400 hover:text-blue-300">
                Show result
              </summary>
              <pre className="mt-1 text-[9px] bg-black/30 p-1 rounded overflow-auto max-h-32">
                {msg.content}
              </pre>
            </details>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2 max-w-[80%]">
          {msg.role === 'assistant' && toolCalls && toolCalls.length > 0 && (
            <ToolCallsAccordion toolCalls={toolCalls} />
          )}

          <div
            className={`px-4 py-3 rounded-2xl text-sm leading-relaxed break-words [word-break:break-word] ${
              msg.role === 'user'
                ? 'bg-accent/20 text-accent-foreground/90 rounded-br-md border border-accent/20'
                : 'bg-muted/80 text-muted-foreground rounded-bl-md border border-border/50'
            }`}
          >
            {msg.role === 'assistant' && msg.agentName && (
              <p className="text-[10px] uppercase tracking-wider text-accent/70 font-medium mb-2">
                {msg.agentName}
              </p>
            )}
            {msg.role === 'assistant' ? (
              <div className="mb-2">
                <MarkdownResponse content={msg.content} />
              </div>
            ) : (
              <p className="whitespace-pre-wrap">{msg.content}</p>
            )}
            <div className="flex items-center justify-between gap-3 text-[10px] text-muted-foreground mt-2">
              <span>{formatDeviceTime(msg.timestamp)}</span>
              {msg.role === 'assistant' && formatResponseDuration(msg.responseDurationMs) && (
                <span>AI {formatResponseDuration(msg.responseDurationMs)}</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
})

function formatResponseDuration(durationMs?: number): string | null {
  if (durationMs === undefined) return null

  const totalSeconds = Math.max(0, Math.round(durationMs / 100) / 10)
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`
  }

  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Math.round(totalSeconds % 60)
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function formatDeviceTime(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

export default MessageItem
