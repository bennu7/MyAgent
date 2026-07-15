import { CheckCircle2, XCircle } from 'lucide-react'
import type { McpLogLevel } from '@renderer/stores/mcp-store'

export function McpLogLevelBadge({ level }: { level: McpLogLevel }): React.JSX.Element {
  const styles: Record<McpLogLevel, string> = {
    info: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
    warn: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
    error: 'text-destructive bg-destructive/10'
  }
  return (
    <span
      className={`inline-flex shrink-0 w-11 justify-center rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${styles[level]}`}
    >
      {level}
    </span>
  )
}

export function McpConnectionStatusBadge({
  enabled,
  connected,
  hasError
}: {
  enabled: boolean
  connected: boolean
  hasError: boolean
}): React.JSX.Element {
  if (!enabled) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-muted-foreground/70">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
        Disabled
      </span>
    )
  }
  if (hasError) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-destructive">
        <XCircle className="size-3" />
        Error
      </span>
    )
  }
  if (connected) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-green-600">
        <CheckCircle2 className="size-3" />
        Connected
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1 text-[9px] text-muted-foreground">
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
      Idle
    </span>
  )
}
