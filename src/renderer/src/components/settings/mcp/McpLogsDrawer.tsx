import { Copy, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import type { McpLogEntry } from '@renderer/stores/mcp-store'
import { formatLogTime } from '@renderer/lib/log-timestamp'
import { MAX_LOGS_PER_SERVER } from './mcp-constants'
import { formatLogMetadata, sortLogsChronological } from './mcp-log-utils'
import type { LogLevelFilter } from './mcp-types'
import { McpLogLevelBadge } from './McpStatusBadge'

interface McpLogsDrawerProps {
  serverName: string
  logs: McpLogEntry[] | undefined
  loading: boolean
  error: string | null
  filter: LogLevelFilter
  onFilterChange: (filter: LogLevelFilter) => void
  copyFeedback: boolean
  logsEndRef: React.RefObject<HTMLDivElement | null>
  onRefresh: () => void
  onCopy: () => void | Promise<void>
  onClear: () => void | Promise<void>
}

export default function McpLogsDrawer({
  serverName,
  logs,
  loading,
  error,
  filter,
  onFilterChange,
  copyFeedback,
  logsEndRef,
  onRefresh,
  onCopy,
  onClear
}: McpLogsDrawerProps): React.JSX.Element {
  const chronological = sortLogsChronological(logs ?? [])
  const filtered =
    filter === 'all' ? chronological : chronological.filter((entry) => entry.level === filter)
  const lastErrorId =
    filtered.length > 0
      ? [...filtered].reverse().find((entry) => entry.level === 'error')?.id
      : undefined

  return (
    <div className="rounded-lg border border-border/60 bg-background/40 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/60 bg-muted/20">
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            Event Log
          </span>
          {logs !== undefined && (
            <span className="ml-2 text-[9px] text-muted-foreground/80">
              {filtered.length} of {chronological.length} · max {MAX_LOGS_PER_SERVER}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={filter}
            onChange={(e) => onFilterChange(e.target.value as LogLevelFilter)}
            className="text-[9px] px-1.5 py-0.5 rounded border border-border bg-background text-muted-foreground cursor-pointer"
            aria-label={`Filter logs for ${serverName}`}
          >
            <option value="all">All</option>
            <option value="info">Info</option>
            <option value="warn">Warn</option>
            <option value="error">Error</option>
          </select>
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Refresh logs"
          >
            {loading ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <RefreshCw className="size-3" />
            )}
          </button>
          <button
            onClick={() => void onCopy()}
            disabled={loading || filtered.length === 0}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Copy logs"
          >
            <Copy className="size-3" />
            {copyFeedback ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => void onClear()}
            disabled={loading || chronological.length === 0}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Clear logs"
          >
            <Trash2 className="size-3" />
            Clear
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-1.5 text-[10px] text-destructive bg-destructive/5 border-b border-border/40">
          {error}
        </div>
      )}

      {loading && logs === undefined ? (
        <div className="flex items-center justify-center gap-2 px-3 py-4 text-[11px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading logs...
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-3 py-4 text-[11px] text-muted-foreground text-center">
          {chronological.length === 0
            ? 'No events yet. Test connection or run an agent tool to generate logs.'
            : 'No log entries match this filter.'}
        </div>
      ) : (
        <div className="max-h-48 overflow-y-auto font-mono text-[10px] leading-relaxed">
          {filtered.map((entry) => {
            const metadata = formatLogMetadata(entry)
            const isLatestError = entry.id === lastErrorId
            return (
              <div
                key={entry.id}
                className={`px-3 py-1 border-b border-border/30 last:border-b-0 ${
                  entry.level === 'error'
                    ? isLatestError
                      ? 'bg-destructive/10'
                      : 'bg-destructive/5'
                    : entry.level === 'warn'
                      ? 'bg-amber-500/5'
                      : 'hover:bg-muted/15'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatLogTime(entry.createdAt)}
                  </span>
                  <McpLogLevelBadge level={entry.level} />
                  <span
                    className={`min-w-0 flex-1 break-words ${
                      entry.level === 'error'
                        ? 'text-destructive'
                        : entry.level === 'warn'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-foreground/85'
                    }`}
                  >
                    {entry.message}
                  </span>
                </div>
                {metadata && (
                  <div className="pl-[4.75rem] pt-0.5 text-[9px] text-muted-foreground break-words">
                    └ {metadata}
                  </div>
                )}
              </div>
            )
          })}
          <div ref={logsEndRef} />
        </div>
      )}
    </div>
  )
}
