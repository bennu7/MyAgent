import { memo, useState, useCallback, useEffect } from 'react'
import { Check, Copy, Pencil, Layers, Brain, ChevronRight } from 'lucide-react'
import { Message, ReasoningPart, ToolCall } from '../../types/chat'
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
        <div className="group mx-auto max-w-[95%] sm:max-w-[90%] rounded-xl border border-dashed border-border bg-foreground/[0.02] p-4">
          <Accordion type="single" collapsible defaultValue={undefined}>
            <AccordionItem value={`compact-${msg.id}`} className="border-0">
              <AccordionTrigger className="py-0 hover:no-underline">
                <div className="flex-1">
                  <div className="mb-1 flex items-center gap-2 text-muted-foreground">
                    <Layers className="size-3.5 shrink-0" />
                    <span className="text-[11px] font-medium uppercase tracking-wider">
                      Compacted
                    </span>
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

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[10px] text-muted-foreground">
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
        <div className="max-w-[80%] rounded-lg border border-border/60 bg-foreground/[0.03] px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            {msg.toolStatus === 'executing' ? (
              <span className="size-1.5 rounded-full bg-warning animate-pulse" aria-hidden />
            ) : (
              <span className="size-1.5 rounded-full bg-success" aria-hidden />
            )}
            <span className="font-mono font-medium text-foreground">{msg.toolName}</span>
            <span className="text-muted-foreground/80">
              {msg.toolStatus === 'executing' ? 'running' : 'done'}
            </span>
            <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/60">
              step {msg.step}
            </span>
          </div>
          {msg.toolArgs && (
            <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground/70">
              {JSON.stringify(msg.toolArgs)}
            </div>
          )}
          {msg.toolStatus === 'completed' && msg.content && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                Show result
              </summary>
              <pre className="mt-1 max-h-32 overflow-auto rounded-md bg-foreground/[0.04] p-2 text-[10px] text-foreground/90">
                {msg.content}
              </pre>
            </details>
          )}
        </div>
      ) : (
        <div
          className={`group flex flex-col gap-1 min-w-0 ${
            msg.role === 'user' ? 'max-w-[80%] items-end' : 'max-w-[90%] items-start'
          }`}
        >
          {msg.role === 'assistant' && toolCalls && toolCalls.length > 0 && (
            <ToolCallsAccordion toolCalls={toolCalls} />
          )}

          {msg.role === 'assistant' &&
            ((msg.reasoningParts && msg.reasoningParts.length > 0) || msg.reasoning) && (
              <ReasoningBlock
                reasoningParts={
                  msg.reasoningParts || [
                    {
                      id: 'legacy-reasoning',
                      step: 0,
                      kind: 'provider_reasoning',
                      content: msg.reasoning || ''
                    }
                  ]
                }
                isThinking={isLoading && !msg.content.trim()}
              />
            )}

          <div
            className={`w-full text-sm leading-relaxed break-words [word-break:break-word] ${
              msg.role === 'user'
                ? 'px-4 py-3 rounded-2xl rounded-br-md bg-foreground/[0.05] text-foreground border border-border/60'
                : 'text-foreground'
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
                <MarkdownResponse content={msg.content} searchKeyword={searchKeyword} />
              </div>
            ) : (
              <p className="whitespace-pre-wrap">
                {highlightReactNode(msg.content, searchKeyword)}
              </p>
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

/**
 * Minimalist collapsible reasoning ("thinking") block shown above the answer.
 *
 * Auto-expands while the model is still thinking (answer not yet streamed) and
 * collapses once the final answer arrives, after which the user can toggle it
 * freely. Styled as a quiet timeline to match the tool-calls accordion.
 */
function ReasoningBlock({
  reasoningParts,
  isThinking
}: {
  reasoningParts: ReasoningPart[]
  isThinking: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(isThinking)

  // Follow the thinking lifecycle: open while thinking, collapse when done.
  useEffect(() => {
    setOpen(isThinking)
  }, [isThinking])

  return (
    <div className="w-full border-l border-border/70 pl-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/[0.04]"
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground/60 transition-transform duration-200 ${
            open ? 'rotate-90' : ''
          }`}
        />
        <Brain className="size-3.5 shrink-0 text-muted-foreground/70" />
        <span className="text-[11px] font-medium text-foreground">
          {isThinking ? 'Thinking' : 'Reasoning and activity'}
        </span>
        {isThinking && (
          <span className="flex items-center gap-1" aria-hidden>
            <span className="size-1 rounded-full bg-muted-foreground/50 animate-pulse" />
            <span
              className="size-1 rounded-full bg-muted-foreground/50 animate-pulse"
              style={{ animationDelay: '0.15s' }}
            />
            <span
              className="size-1 rounded-full bg-muted-foreground/50 animate-pulse"
              style={{ animationDelay: '0.3s' }}
            />
          </span>
        )}
      </button>

      {open && (
        <div className="mb-1 ml-[18px] mt-0.5 border-l border-border/50 pl-3">
          <div className="max-h-72 space-y-3 overflow-auto text-[11px] leading-relaxed">
            {reasoningParts.map((part) => (
              <section key={part.id}>
                <p className="mb-1 font-medium text-foreground/80">
                  {formatReasoningPartLabel(part)}
                </p>
                <p className="whitespace-pre-wrap text-muted-foreground/90">{part.content}</p>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function formatReasoningPartLabel(part: ReasoningPart): string {
  const prefix = part.step > 0 ? `Step ${part.step}: ` : ''
  if (part.kind === 'assistant_narration') return `${prefix}Agent activity`
  if (part.kind === 'provider_summary') return `${prefix}Model reasoning summary`
  return `${prefix}Model reasoning`
}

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
  'p-1.5 rounded-md text-muted-foreground/70 opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-foreground/[0.06] transition-all disabled:opacity-0 disabled:cursor-not-allowed shrink-0'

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
      {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}

export default MessageItem
