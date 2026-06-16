import React, { useState } from 'react'
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Search,
  Code,
  PlayCircle
} from 'lucide-react'
import type { SubtaskInfo } from '../../types/chat'

interface Props {
  subtasks: SubtaskInfo[]
}

export default function SubtaskProgress({ subtasks }: Props): React.JSX.Element {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const toggleExpand = (id: string) => {
    setExpandedId(expandedId === id ? null : id)
  }

  if (!subtasks || subtasks.length === 0) {
    return <></>
  }

  return (
    <div className="w-full rounded-xl border border-border bg-panel/30 overflow-hidden my-4 shadow-sm">
      <div className="flex items-center justify-between px-4 py-3 bg-muted/20 border-b border-border/80">
        <span className="text-xs font-semibold text-foreground tracking-wide flex items-center gap-1.5">
          <PlayCircle className="size-4 text-accent" />
          Sequential Execution Plan
        </span>
        <span className="text-[10px] text-muted-foreground font-mono">
          {subtasks.filter((s) => s.status === 'completed').length} / {subtasks.length} Done
        </span>
      </div>

      <div className="divide-y divide-border/60">
        {subtasks.map((st, idx) => {
          const isExpanded = expandedId === st.id
          const hasContent = st.result || st.streamChunks

          // Status icon selection
          let StatusIcon = (
            <div className="size-4 rounded-full border border-muted-foreground/30 bg-muted/10" />
          )
          if (st.status === 'executing') {
            StatusIcon = <Loader2 className="size-4 text-accent animate-spin" />
          } else if (st.status === 'completed') {
            StatusIcon = <CheckCircle2 className="size-4 text-emerald-500 fill-emerald-500/10" />
          } else if (st.status === 'failed') {
            StatusIcon = <AlertTriangle className="size-4 text-destructive fill-destructive/10" />
          }

          // Worker icon & label selection
          const isCoder = st.workerType === 'coder'
          const WorkerIcon = isCoder ? Code : Search
          const workerLabel = isCoder ? 'Coder Worker' : 'Research Worker'
          const workerBadgeColor = isCoder
            ? 'bg-blue-500/10 text-blue-500 border-blue-500/20'
            : 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20'

          return (
            <div
              key={st.id}
              className={`transition-colors duration-150 ${
                st.status === 'executing' ? 'bg-accent/5' : 'hover:bg-foreground/[0.01]'
              }`}
            >
              {/* Header Row */}
              <div
                onClick={() => hasContent && toggleExpand(st.id)}
                className={`flex items-center justify-between px-4 py-3 text-left ${
                  hasContent ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="shrink-0">{StatusIcon}</div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-muted-foreground/60">
                        #{idx + 1}
                      </span>
                      <h4 className="text-xs font-semibold text-foreground truncate">{st.title}</h4>
                      <span
                        className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full border flex items-center gap-1 ${workerBadgeColor}`}
                      >
                        <WorkerIcon className="size-2.5" />
                        {workerLabel}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-0.5 truncate max-w-lg">
                      {st.description}
                    </p>
                  </div>
                </div>

                {hasContent && (
                  <button className="text-muted-foreground/60 hover:text-foreground transition-colors">
                    {isExpanded ? (
                      <ChevronUp className="size-4" />
                    ) : (
                      <ChevronDown className="size-4" />
                    )}
                  </button>
                )}
              </div>

              {/* Expandable Details Container */}
              {isExpanded && hasContent && (
                <div className="px-4 pb-3 pt-0 border-t border-border/40 bg-foreground/[0.01] animate-in fade-in duration-100">
                  <div className="mt-2 text-[10px] font-mono rounded-lg border border-border/80 bg-background/55 p-3 text-foreground/90 max-h-56 overflow-y-auto whitespace-pre-wrap select-text scrollbar-thin">
                    {st.streamChunks && (
                      <div className="text-accent/90">
                        {st.streamChunks}
                        {st.status === 'executing' && (
                          <span className="inline-block w-1 h-3 ml-0.5 bg-accent animate-pulse" />
                        )}
                      </div>
                    )}
                    {!st.streamChunks && st.result && (
                      <div className="text-foreground/80">{st.result}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
