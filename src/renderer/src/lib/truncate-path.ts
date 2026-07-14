/**
 * Truncates a long filesystem path by eliding the middle segment.
 * Preserves the start and end so users can still recognize root and leaf.
 */
export function truncatePathMiddle(path: string, maxLength = 72): string {
  if (path.length <= maxLength) return path

  const ellipsis = '…'
  const budget = maxLength - ellipsis.length
  const headLength = Math.ceil(budget / 2)
  const tailLength = Math.floor(budget / 2)

  return `${path.slice(0, headLength)}${ellipsis}${path.slice(-tailLength)}`
}
