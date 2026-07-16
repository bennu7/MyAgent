import { normalizePathValue } from '../runtime/model-routing'
import type { AgentExecutionContext } from '../runtime/context'
import type { ToolCall } from '../../providers/types'
import { skipDecision, type ToolGovernorDecision } from './tool-governor'

/** Outlines allowed only for this many top-ranked files per run. */
export const LARGE_FILE_AUDIT_OUTLINE_LIMIT = 5

/** Full readFile is blocked at or above this line count when ranking metadata exists. */
export const LARGE_FILE_READ_BLOCK_LINE_THRESHOLD = 600

const RANK_FIRST_TOOLS = new Set([
  'readFile',
  'readFileLines',
  'grepFile',
  'getFileOutline',
  'getProjectTree',
  'listFiles',
  'searchCode'
])

export function getLargeFileAuditTopPaths(context: AgentExecutionContext): string[] {
  return context.toolGovernor.largeFileAuditRankedFiles
    .slice(0, LARGE_FILE_AUDIT_OUTLINE_LIMIT)
    .map((entry) => normalizePathValue(entry.path))
}

export function recordLargeFileAuditRanking({
  context,
  largeFiles
}: {
  context: AgentExecutionContext
  largeFiles: Array<{ path?: string; lines?: number }>
}): void {
  context.toolGovernor.largeFileAuditRankingComplete = true
  context.toolGovernor.largeFileAuditRankedFiles = largeFiles
    .map((entry) => ({
      path: normalizePathValue(String(entry.path ?? '')),
      lines: Number(entry.lines ?? 0)
    }))
    .filter((entry) => entry.path && entry.lines > 0)
}

export function recordLargeFileAuditOutline({
  context,
  path
}: {
  context: AgentExecutionContext
  path: string
}): void {
  const normalized = normalizePathValue(path)
  if (normalized) {
    context.toolGovernor.largeFileAuditOutlinedPaths.add(normalized)
  }
}

function getRankedLineCount(context: AgentExecutionContext, path: string): number | undefined {
  const normalized = normalizePathValue(path)
  const match = context.toolGovernor.largeFileAuditRankedFiles.find(
    (entry) => entry.path === normalized
  )
  return match?.lines
}

/**
 * Enforces the large-file audit workflow: rank first, outline top candidates only,
 * and block full reads of very large ranked files.
 */
export function evaluateLargeFileAuditWorkflow({
  toolCall,
  context
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
}): ToolGovernorDecision | undefined {
  if (context.toolGovernor.taskType !== 'large_file_audit') {
    return undefined
  }

  if (toolCall.name === 'rankFilesBySize') {
    return undefined
  }

  const path = normalizePathValue(String((toolCall.args as Record<string, unknown>).path || ''))

  if (!context.toolGovernor.largeFileAuditRankingComplete) {
    if (RANK_FIRST_TOOLS.has(toolCall.name)) {
      return skipDecision({
        reason: 'large_file_audit_rank_first',
        message: context.useEnglishPrompt
          ? 'Run rankFilesBySize first to rank large files before other inspection tools. One ranking call replaces dozens of exploratory reads.'
          : 'Jalankan rankFilesBySize terlebih dahulu untuk meranking file besar sebelum tool inspeksi lain. Satu call ranking menggantikan banyak pembacaan eksplorasi.'
      })
    }
    return undefined
  }

  if (toolCall.name === 'readFile' && path) {
    const lines = getRankedLineCount(context, path)
    if (lines !== undefined && lines >= LARGE_FILE_READ_BLOCK_LINE_THRESHOLD) {
      return skipDecision({
        reason: 'large_file_audit_read_blocked',
        message: context.useEnglishPrompt
          ? `"${path}" has ${lines} lines. Do not readFile the entire file — use getFileOutline or readFileLines for a specific region.`
          : `"${path}" memiliki ${lines} baris. Jangan readFile seluruh file — gunakan getFileOutline atau readFileLines untuk region spesifik.`
      })
    }
  }

  if (toolCall.name === 'getFileOutline' && path) {
    const topPaths = getLargeFileAuditTopPaths(context)
    if (topPaths.length > 0 && !topPaths.includes(path)) {
      return skipDecision({
        reason: 'large_file_audit_outline_scope',
        message: context.useEnglishPrompt
          ? `getFileOutline is limited to the top ${LARGE_FILE_AUDIT_OUTLINE_LIMIT} ranked files in this audit. Synthesize refactor advice for "${path}" from ranking metadata instead.`
          : `getFileOutline dibatasi pada ${LARGE_FILE_AUDIT_OUTLINE_LIMIT} file peringkat teratas dalam audit ini. Susun saran refactor untuk "${path}" dari metadata ranking saja.`
      })
    }
  }

  return undefined
}
