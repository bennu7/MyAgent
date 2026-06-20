/** Embedded in summary message content; parsed by UI for compact boundary display. */
export const COMPACT_HEADER_REGEX = /^\[\[COMPACT:count=(\d+);at=([^\]]+)\]\]\n?/

const LEGACY_SUMMARY_PREFIX = '[Summary of previous conversation history]'

export interface CompactBoundary {
  archivedCount: number
  compactedAt: Date
}

/**
 * Adds deterministic workspace context that must survive model-generated
 * conversation compaction.
 */
export function addProjectRootToSummary(summary: string, projectRoot?: string | null): string {
  const normalizedRoot = projectRoot?.trim()
  if (!normalizedRoot) return summary.trim()
  return `## Project Context\n- Project root: ${normalizedRoot}\n- Resolve relative file paths from this root. Do not scan from "." or "/".\n\n${summary.trim()}`
}

/**
 * Reads the active-project path from the localized system prompt format.
 */
export function extractProjectRootFromSystemPrompt(systemPrompt: string): string | null {
  const match = systemPrompt.match(/^-\s+Path:\s*(.+)$/m)
  return match?.[1]?.trim() || null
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
