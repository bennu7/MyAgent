import { memo } from 'react'
import { Message, ToolCall } from '../../types/chat'
import ToolCallsAccordion from '../ToolCallsAccordion'
import MarkdownResponse from '../MarkdownResponse'

interface Props {
  msg: Message
  toolCalls?: ToolCall[]
}

const MessageItem = memo(function MessageItem({ msg, toolCalls }: Props): React.JSX.Element {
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
