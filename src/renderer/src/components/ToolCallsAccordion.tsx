import { useEffect, useRef, useState, memo } from 'react'
import { Check, ChevronDown, ChevronRight, Copy, Wrench } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible'
import { HorizontalOverflow } from './ui/horizontal-overflow'
import { ToolCall } from '../types/chat'

interface Props {
  toolCalls: ToolCall[]
  isStreaming?: boolean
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
  if (status === 'skipped') {
    return <span className="size-1.5 rounded-full bg-muted-foreground/60" aria-hidden />
  }
  return <span className="size-1.5 rounded-full bg-success" aria-hidden />
}

function formatToolDetail(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)
}

import {
  formatToolDuration,
  formatResultSize,
  getToolErrorSummary
} from '../lib/tool-metadata-utils'

function ToolDetailBlock({ label, value }: { label: string; value: unknown }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const formattedValue = formatToolDetail(value)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedValue)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      console.error('Failed to copy tool detail:', error)
    }
  }

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70">
          {label}
        </p>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy tool ${label.toLowerCase()}`}
          title={`Copy ${label.toLowerCase()}`}
          className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
        >
          {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
        </button>
      </div>
      <HorizontalOverflow
        ariaLabel={`${label} content`}
        className="max-h-40 rounded-md border border-border/40 bg-foreground/[0.03]"
      >
        <pre className="min-w-max p-2 font-mono text-[10px] leading-relaxed whitespace-pre text-foreground/90">
          {formattedValue}
        </pre>
      </HorizontalOverflow>
    </div>
  )
}

const ToolCallsAccordion = memo(function ToolCallsAccordion({
  toolCalls,
  isStreaming = false
}: Props): React.JSX.Element {
  const hasRunningTool = toolCalls.some((toolCall) => toolCall.status === 'executing')
  const isLongList = toolCalls.length > LONG_TOOL_CALL_LIST_THRESHOLD
  // Default collapsed for history (isStreaming never becomes true); open only while streaming
  const [isOpen, setIsOpen] = useState(hasRunningTool)
  const [expandedToolCalls, setExpandedToolCalls] = useState<Set<string>>(new Set())
  const listRef = useRef<HTMLDivElement>(null)
  const autoExpandedFailuresRef = useRef<Set<string>>(new Set())
  const latestToolCallId = toolCalls.at(-1)?.id
  const failedCount = toolCalls.filter((tc) => tc.status === 'failed').length
  const skippedCount = toolCalls.filter((tc) => tc.status === 'skipped').length

  // Open while streaming/running
  useEffect(() => {
    if (!hasRunningTool) return
    setIsOpen(true)
  }, [hasRunningTool])

  // Case A: collapse once streaming is done and no failures
  useEffect(() => {
    if (!isStreaming && !hasRunningTool && failedCount === 0) {
      setIsOpen(false)
    }
  }, [isStreaming, hasRunningTool, failedCount])

  useEffect(() => {
    if (!hasRunningTool || !isOpen || !latestToolCallId) return

    const frame = requestAnimationFrame(() => {
      const list = listRef.current
      list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
    })

    return () => cancelAnimationFrame(frame)
  }, [hasRunningTool, isOpen, latestToolCallId])

  useEffect(() => {
    const failedToolCallIds = toolCalls
      .filter(
        (toolCall) =>
          toolCall.status === 'failed' && !autoExpandedFailuresRef.current.has(toolCall.id)
      )
      .map((toolCall) => toolCall.id)
    if (failedToolCallIds.length === 0) return

    setIsOpen(true)
    failedToolCallIds.forEach((toolCallId) => autoExpandedFailuresRef.current.add(toolCallId))
    setExpandedToolCalls((current) => {
      const next = new Set(current)
      failedToolCallIds.forEach((toolCallId) => next.add(toolCallId))
      return next
    })
  }, [toolCalls])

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

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={setIsOpen}
      className="mt-1 mb-0.5 w-full min-w-0 self-start border-l border-border/70 pl-2.5 xl:w-3/5"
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
          {skippedCount > 0 && (
            <span className="text-muted-foreground">· {skippedCount} skipped</span>
          )}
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
              ? 'max-h-[min(22rem,45vh)] overflow-y-auto overscroll-x-contain [scrollbar-gutter:stable]'
              : ''
          }`}
        >
          {toolCalls.map((toolCall) => {
            const isExpanded = expandedToolCalls.has(toolCall.id)
            const durationLabel = formatToolDuration(toolCall.durationMs)
            const sizeLabel = formatResultSize(toolCall.resultSizeBytes)
            const errorSummary = getToolErrorSummary(toolCall.toolResult)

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
                        : toolCall.status === 'skipped'
                          ? 'skipped'
                          : 'completed'}
                    {durationLabel ? ` · ${durationLabel}` : ''}
                    {sizeLabel ? ` · ${sizeLabel}` : ''}
                  </span>
                </button>

                {isExpanded && (
                  <div className="mb-1 ml-[18px] mt-0.5 min-w-0 space-y-2 border-l border-border/50 pl-3">
                    {errorSummary && (
                      <div className="rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] leading-relaxed text-destructive">
                        {errorSummary}
                      </div>
                    )}
                    <ToolDetailBlock label="Arguments" value={toolCall.toolArgs} />

                    {toolCall.toolResult !== undefined && (
                      <ToolDetailBlock label="Result" value={toolCall.toolResult} />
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
})

export default ToolCallsAccordion
