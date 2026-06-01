import { useState } from 'react'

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

export default function ToolCallsAccordion({ toolCalls }: Props): React.JSX.Element {
  const [expandedSteps, setExpandedSteps] = useState<Set<number>>(new Set())

  const toggleStep = (step: number) => {
    const newExpanded = new Set(expandedSteps)
    if (newExpanded.has(step)) {
      newExpanded.delete(step)
    } else {
      newExpanded.add(step)
    }
    setExpandedSteps(newExpanded)
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'text-green-400'
      case 'executing':
        return 'text-yellow-400'
      case 'failed':
        return 'text-red-400'
      default:
        return 'text-muted-foreground'
    }
  }

  const getStatusBgColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'bg-green-500/10 border-green-500/20'
      case 'executing':
        return 'bg-yellow-500/10 border-yellow-500/20'
      case 'failed':
        return 'bg-red-500/10 border-red-500/20'
      default:
        return 'bg-muted-foreground/10 border-muted-foreground/20'
    }
  }

  // Generate summary when all collapsed
  const allCollapsed = expandedSteps.size === 0
  const summaryText = allCollapsed
    ? `Tool Calls (${toolCalls.length} steps): ${toolCalls.map((tc) => tc.toolName).join(', ')}`
    : null

  return (
    <div className="mt-3 space-y-1.5 border-l-2 border-border/50 pl-3">
      {/* Summary when all collapsed */}
      {summaryText && (
        <div className="text-[11px] text-muted-foreground italic py-1.5">{summaryText}</div>
      )}

      {/* Accordion items */}
      {toolCalls.map((toolCall) => {
        const isExpanded = expandedSteps.has(toolCall.step)

        return (
          <div
            key={toolCall.id}
            className={`border rounded-md transition-all duration-200 ${getStatusBgColor(toolCall.status)}`}
          >
            {/* Header */}
            <button
              onClick={() => toggleStep(toolCall.step)}
              className="w-full px-3 py-2 flex items-center justify-between hover:bg-foreground/5 transition-colors"
            >
              <div className="flex items-center gap-2 flex-1 text-left">
                {/* Chevron */}
                <svg
                  className={`w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 ${
                    isExpanded ? 'rotate-90' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>

                {/* Step number and tool name */}
                <span className="text-[11px] font-mono text-muted-foreground">
                  Step {toolCall.step}
                </span>
                <span className="text-[11px] font-semibold text-foreground">
                  {toolCall.toolName}
                </span>

                {/* Status badge */}
                <span className={`text-[10px] font-medium ${getStatusColor(toolCall.status)}`}>
                  {toolCall.status}
                </span>
              </div>
            </button>

            {/* Content */}
            {isExpanded && (
              <div className="px-3 py-2 border-t border-foreground/5 space-y-2 bg-background/20">
                {/* Tool Args */}
                <div>
                  <p className="text-[10px] text-muted-foreground mb-1">Arguments:</p>
                  <pre className="text-[9px] bg-background/40 p-2 rounded border border-border/30 overflow-auto max-h-24 text-foreground">
                    {JSON.stringify(toolCall.toolArgs, null, 2)}
                  </pre>
                </div>

                {/* Tool Result */}
                {toolCall.toolResult !== undefined && (
                  <div>
                    <p className="text-[10px] text-muted-foreground mb-1">Result:</p>
                    <pre className="text-[9px] bg-background/40 p-2 rounded border border-border/30 overflow-auto max-h-24 text-foreground">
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
  )
}
