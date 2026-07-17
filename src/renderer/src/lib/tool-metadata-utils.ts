export {
  getToolChannel,
  extractTerminalToolMeta,
  shortSessionId,
  getToolChannelBadgeClass,
  type ToolChannel,
  type TerminalToolMeta
} from './tool-channel'

export function formatToolDuration(durationMs?: number): string | null {
  if (durationMs === undefined) return null
  if (durationMs < 1000) return `${durationMs} ms`
  return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 1 : 0)} s`
}

export function formatResultSize(sizeBytes?: number): string | null {
  if (sizeBytes === undefined) return null
  if (sizeBytes < 1024) return `${sizeBytes} B`
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
}

export function getToolErrorSummary(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null

  // If result has 'error' field
  if ('error' in result) {
    const error = (result as Record<string, unknown>).error
    return typeof error === 'string' ? error : JSON.stringify(error)
  }

  return null
}
