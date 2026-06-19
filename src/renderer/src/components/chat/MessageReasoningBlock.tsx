import React, { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { ChevronRight, Brain } from 'lucide-react'
import { ReasoningPart } from '../../types/chat'
import {
  getReasoningPartAccentClass,
  formatReasoningPartLabel,
  formatResponseDuration
} from './message-item-utils'

interface ReasoningBlockProps {
  reasoningParts: ReasoningPart[]
  isThinking: boolean
  toolCallCount: number
  responseDurationMs?: number
}

const EARLY_PARTS_THRESHOLD = 5
const EARLY_PARTS_VISIBLE = 3

export function MessageReasoningBlock({
  reasoningParts,
  isThinking,
  toolCallCount,
  responseDurationMs
}: ReasoningBlockProps): React.JSX.Element {
  const [open, setOpen] = useState(isThinking)
  const [partExpansionOverrides, setPartExpansionOverrides] = useState<Record<string, boolean>>({})
  const [longPartIds, setLongPartIds] = useState<Set<string>>(new Set())
  const [showAllParts, setShowAllParts] = useState(false)
  const wasThinkingRef = useRef(isThinking)
  const stepCount = new Set(reasoningParts.map((part) => part.step).filter((step) => step > 0)).size
  const activityCount = stepCount || reasoningParts.length
  const durationLabel = formatResponseDuration(responseDurationMs)

  useEffect(() => {
    if (isThinking) {
      setOpen(true)
      setShowAllParts(false)
    } else if (wasThinkingRef.current) {
      setOpen(false)
    }
    wasThinkingRef.current = isThinking
  }, [isThinking])

  const handlePartToggle = useCallback((partId: string, expanded: boolean) => {
    setPartExpansionOverrides((current) => ({ ...current, [partId]: expanded }))
  }, [])

  const handleCollapsibleChange = useCallback((partId: string, collapsible: boolean) => {
    setLongPartIds((current) => {
      const next = new Set(current)
      if (collapsible) next.add(partId)
      else next.delete(partId)
      return next
    })
  }, [])

  const isPartExpanded = useCallback(
    (partId: string) => partExpansionOverrides[partId] ?? false,
    [partExpansionOverrides]
  )

  const shouldHideEarlyParts =
    isThinking && reasoningParts.length > EARLY_PARTS_THRESHOLD && !showAllParts
  const hiddenCount = shouldHideEarlyParts ? reasoningParts.length - EARLY_PARTS_VISIBLE : 0
  const visibleParts = shouldHideEarlyParts
    ? reasoningParts.slice(-EARLY_PARTS_VISIBLE)
    : reasoningParts

  const allLongPartsExpanded =
    longPartIds.size > 0 && [...longPartIds].every((partId) => isPartExpanded(partId))

  const toggleAllLongParts = () => {
    const nextExpanded = !allLongPartsExpanded
    setPartExpansionOverrides((current) => {
      const next = { ...current }
      longPartIds.forEach((partId) => {
        next[partId] = nextExpanded
      })
      return next
    })
  }

  return (
    <div className="w-full min-w-0 self-start border-l border-border/70 pl-2.5 xl:w-3/5">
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
        <span className="min-w-0 truncate text-[10px] tabular-nums text-muted-foreground/60">
          {activityCount} {activityCount === 1 ? 'step' : 'steps'}
          {toolCallCount > 0 ? ` · ${toolCallCount} tools` : ''}
          {!isThinking && durationLabel ? ` · ${durationLabel}` : ''}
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
        <div className="mb-0.5 ml-[18px] mt-0.5 min-w-0 border-l border-border/50 pl-3">
          {longPartIds.size >= 2 && (
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={toggleAllLongParts}
                className="rounded-md px-2 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
              >
                {allLongPartsExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
          )}
          <div className="space-y-3 text-[11px] leading-relaxed">
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllParts(true)}
                className="w-full rounded-md border border-dashed border-border/60 bg-muted/20 px-2 py-1.5 text-center text-[10px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-foreground"
              >
                Show {hiddenCount} earlier {hiddenCount === 1 ? 'step' : 'steps'}
              </button>
            )}
            {visibleParts.map((part) => (
              <ReasoningPartSection
                key={part.id}
                part={part}
                isExpanded={isPartExpanded(part.id)}
                onExpandedChange={handlePartToggle}
                onCollapsibleChange={handleCollapsibleChange}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const REASONING_COLLAPSE_LINE_THRESHOLD = 8

function ReasoningPartSection({
  part,
  isExpanded,
  onExpandedChange,
  onCollapsibleChange
}: {
  part: ReasoningPart
  isExpanded: boolean
  onExpandedChange: (partId: string, expanded: boolean) => void
  onCollapsibleChange: (partId: string, collapsible: boolean) => void
}): React.JSX.Element {
  const contentRef = useRef<HTMLParagraphElement>(null)
  const [renderedLineCount, setRenderedLineCount] = useState(0)
  const isCollapsible = renderedLineCount > REASONING_COLLAPSE_LINE_THRESHOLD

  useLayoutEffect(() => {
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
  }, [isCollapsible, part.content])

  useEffect(() => {
    onCollapsibleChange(part.id, isCollapsible)
  }, [isCollapsible, onCollapsibleChange, part.id])

  useEffect(() => {
    const content = contentRef.current
    if (content && isCollapsible && !isExpanded) {
      content.scrollTop = content.scrollHeight
    }
  }, [part.content, isExpanded, isCollapsible])

  const label = formatReasoningPartLabel(part)

  return (
    <section>
      {isCollapsible ? (
        <div
          className={`rounded-md border transition-colors ${
            isExpanded ? 'border-border bg-foreground/[0.035]' : 'border-border/60 bg-muted/30'
          }`}
        >
          <button
            type="button"
            onClick={() => onExpandedChange(part.id, !isExpanded)}
            aria-expanded={isExpanded}
            className={`group flex w-full items-center gap-1.5 rounded-t-md px-2 py-1.5 text-left transition-colors hover:bg-foreground/[0.04] ${
              isExpanded ? 'border-b border-border/60' : ''
            }`}
          >
            <ChevronRight
              className={`size-3 shrink-0 transition-transform duration-200 ${
                isExpanded ? 'rotate-90 text-foreground/80' : 'text-muted-foreground/60'
              }`}
              aria-hidden
            />
            <span
              className={`size-1.5 shrink-0 rounded-full ${getReasoningPartAccentClass(part.kind)}`}
              aria-hidden
            />
            <span className="min-w-0 truncate font-medium text-foreground/80">{label}</span>
            <span
              className={`ml-auto shrink-0 rounded-sm px-1.5 py-0.5 text-[9px] font-medium uppercase ${
                isExpanded
                  ? 'bg-accent/15 text-accent-foreground'
                  : 'bg-foreground/[0.06] text-muted-foreground'
              }`}
            >
              {isExpanded ? 'Expanded' : '8-line preview'}
            </span>
            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/60">
              {renderedLineCount} lines
            </span>
          </button>

          <p
            ref={contentRef}
            className={`max-w-full overflow-x-auto overscroll-x-contain overscroll-y-auto px-2 py-2 whitespace-pre-wrap text-muted-foreground/90 [overflow-wrap:normal] [scrollbar-gutter:stable] ${
              isCollapsible && !isExpanded ? 'max-h-[140px] overflow-y-auto overflow-x-hidden' : ''
            }`}
          >
            {part.content}
          </p>
        </div>
      ) : (
        <>
          <p className="mb-1 flex items-center gap-1.5 font-medium text-foreground/80">
            <span
              className={`size-1.5 shrink-0 rounded-full ${getReasoningPartAccentClass(part.kind)}`}
              aria-hidden
            />
            {label}
          </p>
          <p
            ref={contentRef}
            className="max-w-full overflow-x-auto overscroll-x-contain overscroll-y-auto whitespace-pre-wrap text-muted-foreground/90 [overflow-wrap:normal] [scrollbar-gutter:stable]"
          >
            {part.content}
          </p>
        </>
      )}
    </section>
  )
}
