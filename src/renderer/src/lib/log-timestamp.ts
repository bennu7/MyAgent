/**
 * Parses MCP log timestamps persisted by the main process.
 *
 * SQLite `datetime('now')` stores UTC as `YYYY-MM-DD HH:MM:SS` without a zone
 * suffix. Legacy rows must be interpreted as UTC before local display.
 */
export function parseLogTimestamp(createdAt: string): Date {
  const trimmed = createdAt.trim()
  if (!trimmed) return new Date(Number.NaN)

  if (trimmed.includes('T')) {
    const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)
    return new Date(hasZone ? trimmed : `${trimmed}Z`)
  }

  return new Date(`${trimmed.replace(' ', 'T')}Z`)
}

/** Formats a persisted MCP log timestamp in the user's local timezone. */
export function formatLogTime(createdAt: string): string {
  const date = parseLogTimestamp(createdAt)
  if (Number.isNaN(date.getTime())) return createdAt
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  })
}
