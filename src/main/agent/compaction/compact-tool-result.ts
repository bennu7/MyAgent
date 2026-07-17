/**
 * Deterministic per-tool compaction for large tool results (Phase 3C-A).
 *
 * Each formatter receives the raw tool result and produces a shorter "compact"
 * representation that preserves the information the LLM needs to continue its
 * task. Raw results are never modified — compaction is a read-only transform.
 *
 * Design rules:
 * - No LLM calls — all formatters are synchronous and deterministic.
 * - No async I/O — pure in-memory transforms.
 * - Compact form always includes a `compacted: true` marker so downstream
 *   consumers can distinguish compacted from raw results.
 * - Results below COMPACT_THRESHOLD_CHARS pass through unchanged.
 */

import {
  COMPACT_THRESHOLD_CHARS,
  SEARCH_CODE_MAX_FILES_IN_SUMMARY,
  GREP_FILE_MAX_MATCHES_IN_SUMMARY,
  READ_LINES_PASSTHROUGH_LIMIT,
  READ_FILE_MAX_CONTENT_CHARS,
  RANK_FILES_MAX_IN_SUMMARY,
  FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY
} from './compact-types'
import type { CompactResult, ToolCompactor } from './compact-types'
import { resolveTerminalOutputBudget, truncateHeadTail } from './terminal-output-budget'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Returns the serialized size of a result in characters.
 */
function resultChars(result: unknown): number {
  return JSON.stringify(result).length
}

// ---------------------------------------------------------------------------
// Per-tool compactors
// ---------------------------------------------------------------------------

/**
 * Compacts searchCode results.
 *
 * Keeps: pattern, count, a truncated file list, and guidance.
 * Drops: nothing critical — just limits the file list length.
 *
 * Typical savings: 80-95% when the search matches many files.
 */
const compactSearchCode: ToolCompactor = (result) => {
  const files = Array.isArray(result.files) ? result.files : []
  const pattern = String(result.pattern ?? '')
  const count = Number(result.count ?? files.length)
  const guidance = result.guidance ? String(result.guidance) : undefined

  const truncatedFiles = files.slice(0, SEARCH_CODE_MAX_FILES_IN_SUMMARY)
  const remaining = files.length - truncatedFiles.length

  const compact: Record<string, unknown> = {
    pattern,
    count,
    files: truncatedFiles,
    compacted: true
  }

  if (remaining > 0) {
    compact.note = `${remaining} more files omitted from this summary. The full file list has ${count} entries.`
  }

  if (guidance) {
    compact.guidance = guidance
  }

  if (result.resultIntent) {
    compact.resultIntent = result.resultIntent
  }

  return compact
}

/**
 * Compacts grepFile results.
 *
 * Keeps: pattern, path, count, totalMatchCount, truncated flag, and the
 * first N matches with their content lines.
 *
 * Typical savings: 70-90% when many matches exist or context lines are large.
 */
const compactGrepFile: ToolCompactor = (result) => {
  const matches = Array.isArray(result.matches) ? result.matches : []
  const pattern = String(result.pattern ?? '')
  const path = String(result.path ?? '')
  const count = Number(result.count ?? matches.filter((m: any) => m.is_match).length)
  const totalMatchCount = Number(result.totalMatchCount ?? count)
  const wasAlreadyTruncated = Boolean(result.truncated)

  // Keep only the first N matches (preserving both match and context lines)
  const compactMatches: typeof matches = []
  let matchCount = 0
  for (const m of matches) {
    if (compactMatches.length >= GREP_FILE_MAX_MATCHES_IN_SUMMARY * 3) break
    compactMatches.push(m)
    if ((m as any).is_match) matchCount++
    if (matchCount >= GREP_FILE_MAX_MATCHES_IN_SUMMARY) break
  }

  const remainingMatches = totalMatchCount - matchCount

  const compact: Record<string, unknown> = {
    pattern,
    path,
    count,
    totalMatchCount,
    matches: compactMatches,
    compacted: true
  }

  if (remainingMatches > 0 || wasAlreadyTruncated) {
    compact.note = `${remainingMatches} more matches omitted. Use readFileLines to inspect specific line ranges.`
  }

  if (result.truncated) {
    compact.truncated = true
  }

  return compact
}

/**
 * Compacts readFileLines results.
 *
 * For small ranges (<= READ_LINES_PASSTHROUGH_LIMIT lines), passes through.
 * For larger ranges, truncates the content while preserving the line range metadata.
 *
 * Typical savings: 60-80% for large range reads.
 */
const compactReadFileLines: ToolCompactor = (result) => {
  const content = String(result.content ?? '')
  const requestedLines = Number(result.requestedLines ?? 0)
  const startLine = Number(result.startLine ?? 1)
  const endLine = Number(result.endLine ?? startLine)
  const totalLines = Number(result.totalLines ?? 0)

  // Small ranges pass through
  if (requestedLines <= READ_LINES_PASSTHROUGH_LIMIT) {
    return result
  }

  // For larger ranges, truncate the content
  const lines = content.split('\n')
  const keptLines = lines.slice(0, READ_LINES_PASSTHROUGH_LIMIT)
  const omittedLines = lines.length - keptLines.length

  return {
    content: keptLines.join('\n'),
    path: result.path,
    startLine,
    endLine,
    totalLines,
    requestedLines,
    compacted: true,
    note: `${omittedLines} lines omitted from this summary. Use readFileLines with a narrower range to read the rest.`
  }
}

/**
 * Compacts readFile results.
 *
 * Truncates the file content to READ_FILE_MAX_CONTENT_CHARS while
 * preserving the path and adding a line count estimate.
 *
 * Typical savings: 70-95% for large source files.
 */
const compactReadFile: ToolCompactor = (result) => {
  const content = String(result.content ?? '')
  const path = String(result.path ?? '')

  if (content.length <= READ_FILE_MAX_CONTENT_CHARS) {
    return result
  }

  const truncatedContent = content.slice(0, READ_FILE_MAX_CONTENT_CHARS)
  const totalLines = content.split('\n').length
  const keptLines = truncatedContent.split('\n').length

  return {
    content: truncatedContent,
    path,
    compacted: true,
    note: `File has ${totalLines} lines, showing first ${keptLines}. Use readFileLines for specific ranges.`
  }
}

/**
 * Compacts terminal_exec results with adaptive budgets (Phase 13 opt-1).
 *
 * - interactive/SQL: larger cap so schema audits do not loop
 * - noisy (test/build): smaller cap
 * - always head+tail so footers (errors, mysql>, last rows) survive
 *
 * Preserves command, exitCode, sessionId, and prompt metadata.
 */
const compactTerminalExec: ToolCompactor = (result, args) => {
  const output = String(result.output ?? '')
  const command = String(args.command ?? result.command ?? '')
  const budget = resolveTerminalOutputBudget({
    command,
    currentPrompt: String(result.currentPrompt ?? ''),
    isInteractivePrompt: result.isInteractivePrompt === true
  })

  if (output.length <= budget.maxChars) {
    return result
  }

  const truncatedOutput = truncateHeadTail(output, budget.maxChars)
  const totalLines = output.split('\n').length

  return {
    ...result,
    output: truncatedOutput,
    compacted: true,
    outputTruncated: true,
    truncationFamily: budget.family,
    note:
      `Terminal output had ${totalLines} lines (~${output.length} chars). ` +
      `Kept head+tail within ${budget.maxChars} chars (${budget.family}/${budget.reason}). ` +
      `Full output remains in the PTY UI. Prefer LIMIT/WHERE or a narrower query instead of re-running the same dump.`
  }
}

/**
 * Compacts rankFilesBySize results by keeping the top-ranked entries only.
 */
const compactRankFilesBySize: ToolCompactor = (result) => {
  const largeFiles = Array.isArray(result.large_files) ? result.large_files : []
  const keptFiles = largeFiles.slice(0, RANK_FILES_MAX_IN_SUMMARY)
  const omitted = largeFiles.length - keptFiles.length

  const compact: Record<string, unknown> = {
    directory: result.directory,
    scanned_files: result.scanned_files,
    threshold_lines: result.threshold_lines,
    total_large_files: result.total_large_files,
    large_files: keptFiles,
    compacted: true,
    guidance: result.guidance
  }

  if (omitted > 0) {
    compact.note = `${omitted} more ranked files omitted from this summary.`
  }

  if (result.scan_truncated) {
    compact.scan_truncated = true
  }

  return compact
}

/**
 * Compacts getFileOutline results by capping symbol lists while keeping totals.
 */
const compactGetFileOutline: ToolCompactor = (result) => {
  const symbols = Array.isArray(result.symbols) ? result.symbols : []
  if (symbols.length <= FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY) {
    return result
  }

  const keptSymbols = symbols.slice(0, FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY)
  const omitted = symbols.length - keptSymbols.length

  return {
    path: result.path,
    total_lines: result.total_lines,
    symbols: keptSymbols,
    symbol_count: symbols.length,
    compacted: true,
    note: `${omitted} symbols omitted from this summary. Use readFileLines for specific regions if needed.`
  }
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const COMPACTORS: Record<string, ToolCompactor> = {
  searchCode: compactSearchCode,
  grepFile: compactGrepFile,
  readFileLines: compactReadFileLines,
  readFile: compactReadFile,
  terminal_exec: compactTerminalExec,
  rankFilesBySize: compactRankFilesBySize,
  getFileOutline: compactGetFileOutline
}

/**
 * Returns true if the tool has a registered compactor.
 */
export function hasCompactor(toolName: string): boolean {
  return toolName in COMPACTORS
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Builds a compact representation of a tool result for the current-turn
 * LLM context.
 *
 * If the tool has no registered compactor or the result is below the
 * COMPACT_THRESHOLD_CHARS threshold, the original result is returned as-is.
 *
 * @param toolName - The name of the tool that produced the result.
 * @param result - The raw tool result from the handler.
 * @param args - The tool call arguments (available for context-aware compaction).
 * @returns A CompactResult with the compact form and a wasCompacted flag.
 */
export function compactToolResult(
  toolName: string,
  result: unknown,
  args?: Record<string, unknown>
): CompactResult {
  // Only compact object results — strings, errors, and primitives pass through
  if (!result || typeof result !== 'object') {
    return { compact: result, wasCompacted: false }
  }

  const resultObj = result as Record<string, unknown>

  // Error results always pass through — the LLM needs the full error message
  if (resultObj.error) {
    return { compact: result, wasCompacted: false }
  }

  // Results with skipped flag pass through
  if (resultObj.skipped) {
    return { compact: result, wasCompacted: false }
  }

  // Check if result has already been compacted (idempotency guard)
  if (resultObj.compacted) {
    return { compact: result, wasCompacted: false }
  }

  // Check serialized size — small results pass through
  const size = resultChars(result)
  if (size <= COMPACT_THRESHOLD_CHARS) {
    return { compact: result, wasCompacted: false }
  }

  // Look up the compactor for this tool
  const compactor = COMPACTORS[toolName]
  if (!compactor) {
    // No compactor registered — pass through (will be handled by existing
    // tokenManager.trimToolResult as a fallback for very large results)
    return { compact: result, wasCompacted: false }
  }

  try {
    const compact = compactor(resultObj, args ?? {})
    const compactSize = resultChars(compact)

    // Only use compact form if it actually saves meaningful space
    // (at least 20% reduction)
    if (compactSize >= size * 0.8) {
      return { compact: result, wasCompacted: false }
    }

    return { compact, wasCompacted: true }
  } catch (err) {
    // If compaction fails for any reason, fall back to the raw result.
    // The existing trimToolResult will handle oversized results.
    console.warn(`[COMPACTION] Failed to compact ${toolName} result:`, err)
    return { compact: result, wasCompacted: false }
  }
}
