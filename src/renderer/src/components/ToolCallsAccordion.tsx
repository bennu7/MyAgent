import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'

interface ToolCall {
  id: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: 'executing' | 'completed' | 'failed'
}

interface Props {
  toolCalls: ToolCall[]
}

const LONG_TOOL_CALL_LIST_THRESHOLD = 12

/**
 * Small status dot. Color carries the only status signal in the collapsed
 * state, keeping the timeline quiet instead of using full colored rows.
 */
function StatusDot({ status }: { status: ToolCall['status'] }): React.JSX.Element {
  if (status === 'executing') {
    return <span className="size-1.5 rounded-full bg-warning animate-pulse" aria-hidden />
  }
  if (status === 'failed') {
    return <span className="size-1.5 rounded-full bg-destructive" aria-hidden />
  }
  return <span className="size-1.5 rounded-full bg-success" aria-hidden />
}

export default function ToolCallsAccordion({ toolCalls }: Props): React.JSX.Element {
  const hasRunningTool = toolCalls.some((toolCall) => toolCall.status === 'executing')
  const isLongList = toolCalls.length > LONG_TOOL_CALL_LIST_THRESHOLD
  const [isOpen, setIsOpen] = useState(hasRunningTool || !isLongList)
  const [expandedToolCalls, setExpandedToolCalls] = useState<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)
  const latestToolCallId = toolCalls.at(-1)?.id

  useEffect(() => {
    if (!hasRunningTool) return

    setIsOpen(true)
  }, [hasRunningTool])

  useEffect(() => {
    if (!hasRunningTool || !isOpen || !latestToolCallId) return

    const frame = requestAnimationFrame(() => {
      const list = listRef.current
      list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
    })

    return () => cancelAnimationFrame(frame)
  }, [hasRunningTool, isOpen, latestToolCallId])

  const toggleToolCall = (toolCallId: string) => {
    setExpandedToolCalls((prev) => {
      const next = new Set(prev)
      if (next.has(toolCallId)) {
        next.delete(toolCallId)
      } else {
        next.add(toolCallId)
      }
      return next
    })
  }

  const runningCount = toolCalls.filter((tc) => tc.status === 'executing').length
  const failedCount = toolCalls.filter((tc) => tc.status === 'failed').length

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="mt-2 mb-1 w-full border-l border-border/70 pl-3"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
          aria-label={`${isOpen ? 'Collapse' : 'Expand'} tool activity`}
        >
          <Wrench className="size-3.5 shrink-0" aria-hidden />
          <span className="font-medium text-foreground">
            {toolCalls.length} tool {toolCalls.length === 1 ? 'call' : 'calls'}
          </span>
          {runningCount > 0 && <span className="text-warning">· {runningCount} running</span>}
          {failedCount > 0 && <span className="text-destructive">· {failedCount} failed</span>}
          <ChevronDown
            className={`ml-auto size-3.5 shrink-0 transition-transform duration-200 ${
              isOpen ? '' : '-rotate-90'
            }`}
            aria-hidden
          />
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div
          ref={listRef}
          className={`mt-1 space-y-0.5 pr-1 ${
            isLongList
              ? 'max-h-[min(22rem,45vh)] overflow-y-auto overscroll-contain [scrollbar-gutter:stable]'
              : ''
          }`}
        >
          {toolCalls.map((toolCall) => {
            const isExpanded = expandedToolCalls.has(toolCall.id)

            return (
              <div key={toolCall.id} data-tool-call-id={toolCall.id}>
                <button
                  type="button"
                  onClick={() => toggleToolCall(toolCall.id)}
                  aria-expanded={isExpanded}
                  className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/[0.04]"
                >
                  <ChevronRight
                    className={`size-3 shrink-0 text-muted-foreground/60 transition-transform duration-200 ${
                      isExpanded ? 'rotate-90' : ''
                    }`}
                  />
                  <StatusDot status={toolCall.status} />
                  <span className="truncate text-[11px] font-medium text-foreground">
                    {toolCall.toolName}
                  </span>
                  <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/60">
                    {toolCall.status === 'executing'
                      ? 'running'
                      : toolCall.status === 'failed'
                        ? 'failed'
                        : `step ${toolCall.step}`}
                  </span>
                </button>

                {isExpanded && (
                  <div className="mb-1 ml-[18px] mt-0.5 space-y-2 border-l border-border/50 pl-3">
                    <div>
                      <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70">
                        Arguments
                      </p>
                      <pre className="max-h-40 overflow-auto rounded-md bg-foreground/[0.03] p-2 text-[10px] leading-relaxed text-foreground/90">
                        {JSON.stringify(toolCall.toolArgs, null, 2)}
                      </pre>
                    </div>

                    {toolCall.toolResult !== undefined && (
                      <div>
                        <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70">
                          Result
                        </p>
                        <pre className="max-h-40 overflow-auto rounded-md bg-foreground/[0.03] p-2 text-[10px] leading-relaxed text-foreground/90">
                          {typeof toolCall.toolResult === 'string'
                            ? toolCall.toolResult
                            : JSON.stringify(toolCall.toolResult ?? null, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
