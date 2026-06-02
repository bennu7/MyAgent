/** Embedded in summary message content; parsed by UI for compact boundary display. */
export const COMPACT_HEADER_REGEX = /^\[\[COMPACT:count=(\d+);at=([^\]]+)\]\]\n?/

const LEGACY_SUMMARY_PREFIX = '[Summary of previous conversation history]'

export interface CompactBoundary {
  archivedCount: number
  compactedAt: Date
}

export function buildCompactSummaryContent(summary: string, archivedCount: number): string {
  const at = new Date().toISOString()
  return `[[COMPACT:count=${archivedCount};at=${at}]]\n${summary.trim()}`
}

export function parseCompactSummaryContent(content: string): {
  summaryBody: string
  compactBoundary?: CompactBoundary
} {
  const match = content.match(COMPACT_HEADER_REGEX)
  if (match) {
    return {
      summaryBody: content.slice(match[0].length),
      compactBoundary: {
        archivedCount: Number.parseInt(match[1], 10),
        compactedAt: new Date(match[2])
      }
    }
  }

  if (content.startsWith(LEGACY_SUMMARY_PREFIX)) {
    return {
      summaryBody: content.slice(LEGACY_SUMMARY_PREFIX.length).replace(/^\n/, '')
    }
  }

  return { summaryBody: content }
}
