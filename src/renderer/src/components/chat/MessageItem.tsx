import { memo, useState, useCallback } from 'react'
import { Check, Copy, Pencil } from 'lucide-react'
import { Message, ToolCall } from '../../types/chat'
import ToolCallsAccordion from '../ToolCallsAccordion'
import MarkdownResponse from '../MarkdownResponse'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion'
import { highlightReactNode } from '../../lib/highlight'

interface Props {
  msg: Message
  toolCalls?: ToolCall[]
  isLoading?: boolean
  onEditMessage?: (messageId: string, newContent: string) => void
  searchKeyword?: string
}

const MessageItem = memo(function MessageItem({
  msg,
  toolCalls,
  isLoading = false,
  onEditMessage,
  searchKeyword = ''
}: Props): React.JSX.Element {
  const [isEditing, setIsEditing] = useState(false)
  const [editText, setEditText] = useState(msg.content)

  const handleStartEdit = () => {
    if (isLoading || !onEditMessage) return
    setEditText(msg.content)
    setIsEditing(true)
  }

  const handleCancelEdit = () => {
    setEditText(msg.content)
    setIsEditing(false)
  }

  const handleSaveEdit = () => {
    const trimmed = editText.trim()
    if (!trimmed || !onEditMessage) return
    onEditMessage(msg.id, trimmed)
    setIsEditing(false)
  }
  if (msg.isSummary) {
    const archivedLabel = msg.compactBoundary
      ? `${msg.compactBoundary.archivedCount} message${msg.compactBoundary.archivedCount === 1 ? '' : 's'} summarized`
      : 'Earlier messages summarized'
    const compactedAtLabel = formatCompactTime(msg.timestamp)

    return (
      <div id={`msg-${msg.id}`} className="w-full py-2 space-y-2">
        <div className="group mx-auto max-w-[95%] sm:max-w-[90%] bg-accent/5 border border-dashed border-accent/25 rounded-xl p-4 shadow-sm relative overflow-hidden backdrop-blur-sm">
          <div className="absolute -right-10 -top-10 w-24 h-24 bg-accent/10 rounded-full blur-xl pointer-events-none" />

          <Accordion type="single" collapsible defaultValue={undefined}>
            <AccordionItem value={`compact-${msg.id}`} className="border-0">
              <AccordionTrigger className="py-0 hover:no-underline">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1 text-accent">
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
                    <span className="text-xs font-bold uppercase tracking-wider">Compacted</span>
                  </div>

                  <p className="text-[11px] text-muted-foreground text-left">
                    {archivedLabel} · {compactedAtLabel}. Chat at and below this line is after the
                    compact boundary.
                  </p>
                </div>
              </AccordionTrigger>
              <AccordionContent className="pt-2 pb-0">
                <div className="text-[13px] text-foreground/80 leading-relaxed font-normal">
                  <MarkdownResponse content={msg.content} searchKeyword={searchKeyword} />
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>

          <div className="flex justify-between items-center gap-2 text-[10px] text-muted-foreground mt-3 pt-2 border-t border-border/40">
            <span>Archived from active history to save tokens</span>
            <div className="flex items-center gap-2 shrink-0">
              <CopyMessageButton content={msg.content} />
              <span>{formatDeviceTime(msg.timestamp)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 px-2" aria-hidden>
          <div className="flex-1 h-px bg-border" />
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground shrink-0">
            New messages below
          </span>
          <div className="flex-1 h-px bg-border" />
        </div>
      </div>
    )
  }

  if (msg.role === 'user' && isEditing) {
    return (
      <div className="flex justify-end">
        <div className="flex flex-col gap-2 max-w-[80%] w-full">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSaveEdit()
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
      </div>
    )
  }

  return (
    <div
      id={`msg-${msg.id}`}
      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} w-full`}
    >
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
        <div
          className={`group flex flex-col gap-1 max-w-[80%] min-w-0 ${
            msg.role === 'user' ? 'items-end' : 'items-start'
          }`}
        >
          {msg.role === 'assistant' && toolCalls && toolCalls.length > 0 && (
            <ToolCallsAccordion toolCalls={toolCalls} />
          )}

          <div
            className={`w-full px-4 py-3 rounded-2xl text-sm leading-relaxed break-words [word-break:break-word] ${
              msg.role === 'user'
                ? 'bg-accent/20 text-accent-foreground/90 rounded-br-md border border-accent/20'
                : 'bg-muted/80 text-muted-foreground rounded-bl-md border border-border/50'
            } ${msg.isCompacted ? 'opacity-75 border-dashed' : ''}`}
          >
            {msg.role === 'assistant' && msg.agentName && (
              <p className="text-[10px] uppercase tracking-wider text-accent/70 font-medium mb-2">
                {msg.agentName}
              </p>
            )}
            {msg.role === 'assistant' ? (
              <div className="mb-2">
                <MarkdownResponse content={msg.content} searchKeyword={searchKeyword} />
              </div>
            ) : (
              <p className="whitespace-pre-wrap">
                {highlightReactNode(msg.content, searchKeyword)}
              </p>
            )}
            <div className="flex items-center justify-between gap-3 text-[10px] text-muted-foreground mt-2">
              <div className="flex items-center gap-1.5">
                <span>{formatDeviceTime(msg.timestamp)}</span>
                {msg.isCompacted && (
                  <span className="text-[9px] font-semibold text-accent/75 uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent/10 border border-accent/20">
                    Compacted
                  </span>
                )}
              </div>
              {msg.role === 'assistant' && formatResponseDuration(msg.responseDurationMs) && (
                <span>AI {formatResponseDuration(msg.responseDurationMs)}</span>
              )}
            </div>
          </div>

          <div
            className={`flex items-center gap-1 w-full ${
              msg.role === 'user' ? 'justify-start' : 'justify-end'
            }`}
          >
            {msg.role === 'user' && onEditMessage && !msg.isCompacted && (
              <button
                type="button"
                onClick={handleStartEdit}
                disabled={isLoading}
                title="Edit message"
                aria-label="Edit message"
                className={MESSAGE_ACTION_BTN_CLASS}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {(msg.role === 'user' || msg.role === 'assistant') && (
              <CopyMessageButton content={msg.content} />
            )}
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
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

const MESSAGE_ACTION_BTN_CLASS =
  'p-1.5 rounded-lg border border-border text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-muted transition-all disabled:opacity-0 disabled:cursor-not-allowed shrink-0'

function formatCompactTime(date: Date): string {
  return date.toLocaleString(undefined, {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function CopyMessageButton({
  content,
  className = ''
}: {
  content: string
  className?: string
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const canCopy = content.trim().length > 0

  const handleCopy = useCallback(async () => {
    if (!canCopy) return
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      console.error('Failed to copy message:', error)
    }
  }, [canCopy, content])

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!canCopy}
      title={copied ? 'Copied' : 'Copy message'}
      aria-label={copied ? 'Copied' : 'Copy message'}
      className={`${MESSAGE_ACTION_BTN_CLASS} ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}

export default MessageItem
