import React, { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Brain,
  Wrench,
  Check,
  Copy,
  Loader2,
  AlertCircle
} from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { HorizontalOverflow } from '../ui/horizontal-overflow'
import { ReasoningPart, ToolCall } from '@renderer/types/chat'
import {
  formatResponseDuration,
  getReasoningPartAccentClass,
  formatReasoningPartLabel
} from './message-item-utils'
import {
  formatToolDuration,
  formatResultSize,
  getToolErrorSummary,
  getToolChannel,
  getToolChannelBadgeClass,
  extractTerminalToolMeta,
  shortSessionId
} from '@renderer/lib/tool-metadata-utils'

interface AgentTimelineProps {
  reasoningParts: ReasoningPart[]
  toolCalls: ToolCall[]
  isThinking: boolean
  isStreaming: boolean
  responseDurationMs?: number
}

interface TimelineStep {
  step: number
  reasoningParts: ReasoningPart[]
  toolCalls: ToolCall[]
}

/**
 * Status dot for a tool call. Color is the only status signal in collapsed
 * state to keep the timeline quiet.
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

const REASONING_COLLAPSE_LINE_THRESHOLD = 8

const ReasoningPartSection = memo(function ReasoningPartSection({
  part
}: {
  part: ReasoningPart
}): React.JSX.Element {
  const contentRef = useRef<HTMLParagraphElement>(null)
  const [renderedLineCount, setRenderedLineCount] = useState(0)
  const [isExpanded, setIsExpanded] = useState(false)
  const isCollapsible = renderedLineCount > REASONING_COLLAPSE_LINE_THRESHOLD

  useEffect(() => {
    const content = contentRef.current
    if (!content) return

    const updateRenderedLineCount = () => {
      const computedStyle = window.getComputedStyle(content)
      const lineHeight = Number.parseFloat(computedStyle.lineHeight)
      if (!Number.isFinite(lineHeight) || lineHeight <= 0) return
      const verticalPadding =
        Number.parseFloat(computedStyle.paddingTop) + Number.parseFloat(computedStyle.paddingBottom)
      const contentHeight = Math.max(0, content.scrollHeight - verticalPadding)
      setRenderedLineCount(Math.max(1, Math.ceil(contentHeight / lineHeight)))
    }

    updateRenderedLineCount()
    const observer = new ResizeObserver(updateRenderedLineCount)
    observer.observe(content)
    return () => observer.disconnect()
  }, [part.content])

  const label = formatReasoningPartLabel(part)

  if (!isCollapsible) {
    return (
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/60">
          <span
            className={`size-1 shrink-0 rounded-full ${getReasoningPartAccentClass(part.kind)}`}
            aria-hidden
          />
          {label}
        </p>
        <p
          ref={contentRef}
          className="text-[12px] leading-relaxed text-muted-foreground/85 whitespace-pre-wrap [overflow-wrap:normal] italic"
        >
          {part.content}
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-md bg-foreground/[0.02] transition-colors hover:bg-foreground/[0.035]">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="group flex w-full items-center gap-1.5 rounded-t-md px-2 py-1 text-left"
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground/50 transition-transform duration-200 ${
            isExpanded ? 'rotate-90 text-foreground/80' : ''
          }`}
          aria-hidden
        />
        <span
          className={`size-1 shrink-0 rounded-full ${getReasoningPartAccentClass(part.kind)}`}
          aria-hidden
        />
        <span className="min-w-0 truncate font-medium text-muted-foreground/70 text-[10px] uppercase tracking-wide">
          {label}
        </span>
        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/50">
          {renderedLineCount} lines
        </span>
      </button>
      <p
        ref={contentRef}
        className={`px-2 pb-2 pt-0.5 text-[12px] leading-relaxed text-muted-foreground/85 whitespace-pre-wrap [overflow-wrap:normal] italic ${
          !isExpanded ? 'max-h-[140px] overflow-y-auto overflow-x-hidden' : ''
        }`}
      >
        {part.content}
      </p>
    </div>
  )
})

function ToolDetailBlock({ label, value }: { label: string; value: unknown }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const formattedValue = typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)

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

const ToolCallCard = memo(function ToolCallCard({
  toolCall
}: {
  toolCall: ToolCall
}): React.JSX.Element {
  const [isExpanded, setIsExpanded] = useState(false)
  const errorSummary = getToolErrorSummary(toolCall.toolResult)
  const durationLabel = formatToolDuration(toolCall.durationMs)
  const sizeLabel = formatResultSize(toolCall.resultSizeBytes)
  const channel = getToolChannel(toolCall.toolName)
  const ptyMeta = channel === 'PTY' ? extractTerminalToolMeta(toolCall.toolResult) : {}
  const statusLabel =
    toolCall.status === 'executing'
      ? 'running'
      : toolCall.status === 'failed'
        ? 'failed'
        : toolCall.status === 'skipped'
          ? 'skipped'
          : 'completed'

  const channelTitle =
    channel === 'PTY' && ptyMeta.sessionId
      ? `PTY session ${ptyMeta.sessionId}${ptyMeta.currentPrompt ? ` · ${ptyMeta.currentPrompt}` : ''}`
      : channel

  return (
    <div className="rounded-md bg-foreground/[0.03] overflow-hidden transition-colors hover:bg-foreground/[0.05]">
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        className="group flex w-full items-center gap-2 px-2 py-1.5 text-left"
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground/50 transition-transform duration-200 ${
            isExpanded ? 'rotate-90 text-foreground/80' : ''
          }`}
          aria-hidden
        />
        <StatusDot status={toolCall.status} />
        <span className="truncate text-[11.5px] font-mono font-medium text-foreground">
          {toolCall.toolName}
        </span>
        <span
          className={`shrink-0 rounded border px-1 py-px text-[9px] font-semibold uppercase tracking-wide ${getToolChannelBadgeClass(channel)}`}
          title={channelTitle}
        >
          {channel}
          {channel === 'PTY' && ptyMeta.sessionId ? ` · ${shortSessionId(ptyMeta.sessionId)}` : ''}
        </span>
        <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/55">
          {statusLabel}
          {durationLabel ? ` · ${durationLabel}` : ''}
          {sizeLabel ? ` · ${sizeLabel}` : ''}
        </span>
      </button>
      {isExpanded && (
        <div className="space-y-2 border-t border-border/40 bg-background/40 px-2 py-2">
          {errorSummary && (
            <div className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[11px] leading-relaxed text-destructive">
              <AlertCircle className="size-3 shrink-0 mt-0.5" />
              <span className="flex-1 min-w-0">{errorSummary}</span>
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
})

const StepRow = memo(function StepRow({
  step,
  reasoningParts,
  toolCalls,
  isLast
}: {
  step: number
  reasoningParts: ReasoningPart[]
  toolCalls: ToolCall[]
  isLast: boolean
}): React.JSX.Element {
  const hasReasoning = reasoningParts.length > 0
  const hasToolCalls = toolCalls.length > 0

  // Aggregate status from all tool calls in this step
  const isExecuting = toolCalls.some((tc) => tc.status === 'executing')
  const isFailed = toolCalls.some((tc) => tc.status === 'failed')

  // Marker color reflects step status; reasoning-only steps stay muted.
  const markerClass = isExecuting
    ? 'bg-warning ring-warning/30 animate-pulse'
    : isFailed
      ? 'bg-destructive ring-destructive/30'
      : hasToolCalls
        ? 'bg-success/80 ring-success/20'
        : 'bg-muted-foreground/40 ring-muted-foreground/15'

  return (
    <div className="relative flex gap-3 pb-2.5 last:pb-0">
      {/* Slim timeline gutter — dot + thin line, no heavy circles */}
      <div className="relative flex w-2.5 shrink-0 flex-col items-center pt-[7px]">
        <span className={`relative z-10 size-1.5 rounded-full ring-2 ${markerClass}`} aria-hidden />
        {!isLast && <span className="absolute top-3.5 bottom-0 w-px bg-border/60" aria-hidden />}
      </div>

      {/* Step content */}
      <div className="flex-1 min-w-0 space-y-1.5">
        {/* Subtle step label, only visible when meaningful (multi-step or reasoning-only) */}
        {(hasReasoning && !hasToolCalls) || isExecuting ? (
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground/60">
            {hasReasoning && !hasToolCalls && (
              <span className="flex items-center gap-1">
                <Brain className="size-2.5" aria-hidden />
                <span className="font-mono tabular-nums">step {step}</span>
              </span>
            )}
            {isExecuting && (
              <span className="ml-auto flex items-center gap-1 text-warning font-medium">
                <Loader2 className="size-2.5 animate-spin" aria-hidden />
                running
              </span>
            )}
          </div>
        ) : null}

        {hasReasoning && (
          <div className="space-y-1.5">
            {reasoningParts.map((part) => (
              <ReasoningPartSection key={part.id} part={part} />
            ))}
          </div>
        )}
        {hasToolCalls && (
          <div className="space-y-1">
            {toolCalls.map((tc) => (
              <ToolCallCard key={tc.id} toolCall={tc} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
})

/**
 * Unified timeline view that interleaves reasoning parts and tool calls by step.
 * Replaces the separate reasoning accordion and tool calls accordion with one
 * chronological activity log.
 */
function AgentTimelineInner({
  reasoningParts,
  toolCalls,
  isThinking,
  responseDurationMs
}: AgentTimelineProps): React.JSX.Element | null {
  const hasRunningTool = toolCalls.some((tc) => tc.status === 'executing')
  const failedCount = toolCalls.filter((tc) => tc.status === 'failed').length

  const [isOpen, setIsOpen] = useState(isThinking || hasRunningTool)

  const wasThinkingRef = useRef(isThinking)
  useEffect(() => {
    if (isThinking || hasRunningTool) {
      setIsOpen(true)
    } else if (wasThinkingRef.current && !hasRunningTool) {
      // Auto-collapse when thinking/running finishes and no failures
      if (failedCount === 0) setIsOpen(false)
    }
    wasThinkingRef.current = isThinking
  }, [isThinking, hasRunningTool, failedCount])

  // Build unified step timeline. Each step can have reasoning parts and/or a tool call.
  const timelineSteps: TimelineStep[] = useMemo(() => {
    const stepMap = new Map<number, TimelineStep>()
    const ensureStep = (step: number): TimelineStep => {
      let entry = stepMap.get(step)
      if (!entry) {
        entry = { step, reasoningParts: [], toolCalls: [] }
        stepMap.set(step, entry)
      }
      return entry
    }

    for (const part of reasoningParts) {
      ensureStep(part.step).reasoningParts.push(part)
    }
    for (const tc of toolCalls) {
      ensureStep(tc.step).toolCalls.push(tc)
    }

    return [...stepMap.values()].sort((a, b) => a.step - b.step)
  }, [reasoningParts, toolCalls])

  const durationLabel = formatResponseDuration(responseDurationMs)
  const activityCount = timelineSteps.length

  // Auto-scroll to bottom while running, but only when the user is already near
  // the bottom. Uses refs (not state) for scroll tracking to avoid re-rendering
  // parent components such as message list diagrams.
  const listRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)

  const checkNearBottom = useCallback(() => {
    const el = listRef.current
    if (!el) return true
    const thresholdPx = 60
    return el.scrollHeight - el.scrollTop - el.clientHeight < thresholdPx
  }, [])

  const handleScroll = useCallback(() => {
    isNearBottomRef.current = checkNearBottom()
  }, [checkNearBottom])

  useEffect(() => {
    if (!hasRunningTool || !isOpen) return
    if (!isNearBottomRef.current) return

    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [hasRunningTool, isOpen, timelineSteps.length])

  // If nothing to show, render nothing (caller decides what to do)
  if (activityCount === 0) return null

  const headerLabel = isThinking
    ? 'Thinking'
    : hasRunningTool
      ? 'Working'
      : 'Reasoning and activity'
  const skippedCount = toolCalls.filter((tc) => tc.status === 'skipped').length
  const runningCount = toolCalls.filter((tc) => tc.status === 'executing').length

  const isActive = isThinking || hasRunningTool

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="w-full min-w-0 self-start">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={`group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-foreground/[0.05] ${
            isActive ? 'bg-foreground/[0.025]' : ''
          }`}
          aria-label={`${isOpen ? 'Collapse' : 'Expand'} activity`}
        >
          {isThinking ? (
            <Brain
              className="size-3.5 shrink-0 text-muted-foreground/70 animate-pulse"
              aria-hidden
            />
          ) : isActive ? (
            <Loader2 className="size-3.5 shrink-0 text-warning animate-spin" aria-hidden />
          ) : (
            <Wrench className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
          )}
          <span
            className={`text-[11.5px] font-medium ${
              isActive ? 'text-foreground' : 'text-foreground/85'
            }`}
          >
            {headerLabel}
          </span>
          <span className="min-w-0 truncate text-[10px] tabular-nums text-muted-foreground/55">
            · {activityCount} {activityCount === 1 ? 'step' : 'steps'}
            {toolCalls.length > 0 ? ` · ${toolCalls.length} tools` : ''}
            {runningCount > 0 ? ` · ${runningCount} running` : ''}
            {failedCount > 0 ? ` · ${failedCount} failed` : ''}
            {skippedCount > 0 ? ` · ${skippedCount} skipped` : ''}
            {!isThinking && durationLabel ? ` · ${durationLabel}` : ''}
          </span>
          {isThinking ? (
            <span className="ml-auto flex items-center gap-1" aria-hidden>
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
          ) : (
            <ChevronDown
              className={`ml-auto size-3.5 shrink-0 text-muted-foreground/50 transition-transform duration-200 ${
                isOpen ? '' : '-rotate-90'
              }`}
              aria-hidden
            />
          )}
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div ref={listRef} onScroll={handleScroll} className="mt-1.5 ml-2 min-w-0 pl-3 pr-1">
          {timelineSteps.map((entry, idx) => (
            <StepRow
              key={entry.step}
              step={entry.step}
              reasoningParts={entry.reasoningParts}
              toolCalls={entry.toolCalls}
              isLast={idx === timelineSteps.length - 1}
            />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

export const AgentTimeline = memo(AgentTimelineInner)
