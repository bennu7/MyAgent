import { formatLogTime, parseLogTimestamp } from '@renderer/lib/log-timestamp'
import type { McpLogEntry } from '@renderer/stores/mcp-store'

export function sortLogsChronological(logs: McpLogEntry[]): McpLogEntry[] {
  return [...logs].sort(
    (a, b) => parseLogTimestamp(a.createdAt).getTime() - parseLogTimestamp(b.createdAt).getTime()
  )
}

export function formatLogsForCopy(logs: McpLogEntry[]): string {
  return logs
    .map((entry) => {
      const meta = formatLogMetadata(entry)
      return meta
        ? `${formatLogTime(entry.createdAt)} ${entry.level.toUpperCase()} ${entry.message}\n  ${meta}`
        : `${formatLogTime(entry.createdAt)} ${entry.level.toUpperCase()} ${entry.message}`
    })
    .join('\n')
}

export function formatLogMetadata(entry: McpLogEntry): string | null {
  if (!entry.metadata) return null
  const parts: string[] = []
  if (typeof entry.metadata.toolName === 'string') {
    parts.push(`tool: ${entry.metadata.toolName}`)
  }
  if (typeof entry.metadata.error === 'string') {
    parts.push(`error: ${entry.metadata.error}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}
