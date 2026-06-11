import { useState } from 'react'
import { ChevronRight } from 'lucide-react'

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
  const [expandedSteps, setExpandedSteps] = useState<Set<number>>(new Set())

  const toggleStep = (step: number) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev)
      if (next.has(step)) {
        next.delete(step)
      } else {
        next.add(step)
      }
      return next
    })
  }

  const runningCount = toolCalls.filter((tc) => tc.status === 'executing').length
  const failedCount = toolCalls.filter((tc) => tc.status === 'failed').length

  return (
    <div className="mt-2 mb-1 w-full border-l border-border/70 pl-3">
      <div className="mb-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-medium">
          {toolCalls.length} tool {toolCalls.length === 1 ? 'call' : 'calls'}
        </span>
        {runningCount > 0 && <span className="text-warning">· {runningCount} running</span>}
        {failedCount > 0 && <span className="text-destructive">· {failedCount} failed</span>}
      </div>

      <div className="space-y-0.5">
        {toolCalls.map((toolCall) => {
          const isExpanded = expandedSteps.has(toolCall.step)

          return (
            <div key={toolCall.id}>
              <button
                onClick={() => toggleStep(toolCall.step)}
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
    </div>
  )
}
