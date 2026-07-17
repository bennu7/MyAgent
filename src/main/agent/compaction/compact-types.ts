/**
 * Core types for the Tool Result Compaction layer (Phase 3C-A).
 *
 * Compaction is deterministic and per-tool: a raw tool result is transformed
 * into a shorter "compact" representation for the current-turn LLM context.
 * The raw result is preserved separately for rehydration or audit.
 *
 * Compaction is purely in-memory for the current run — nothing is persisted
 * beyond what tool-dispatch already saves to SQLite.
 */

/**
 * Threshold below which a tool result JSON is passed through without compaction.
 * Measured in characters of `JSON.stringify(result)`.
 */
export const COMPACT_THRESHOLD_CHARS = 1500

/** Maximum number of file paths included in a compacted searchCode summary. */
export const SEARCH_CODE_MAX_FILES_IN_SUMMARY = 15

/** Maximum number of match entries included in a compacted grepFile summary. */
export const GREP_FILE_MAX_MATCHES_IN_SUMMARY = 15

/**
 * Maximum line count for readFileLines to pass through without compaction.
 * Results within this limit are sent as-is because the token cost is bounded.
 */
export const READ_LINES_PASSTHROUGH_LIMIT = 60

/** Maximum characters of readFile content included in a compacted summary. */
export const READ_FILE_MAX_CONTENT_CHARS = 800

/**
 * Default max characters of terminal stdout kept for the model (Phase 13 + 3C-A).
 * Adaptive budgets override this via resolveTerminalOutputBudget().
 *
 * Historical value was 600 (head-only), which forced SQL/schema audit loops.
 */
export const TERMINAL_MAX_OUTPUT_CHARS = 2500

/** Budget for interactive DB/CLI / schema queries (mysql, psql, SHOW, DESCRIBE, …). */
export const TERMINAL_OUTPUT_BUDGET_INTERACTIVE = 8000

/** Budget for noisy families (tests, builds, installs) with head+tail truncation. */
export const TERMINAL_OUTPUT_BUDGET_NOISY = 1500

/** Alias of default budget for callers that want an explicit name. */
export const TERMINAL_OUTPUT_BUDGET_DEFAULT = TERMINAL_MAX_OUTPUT_CHARS

export type TerminalOutputFamily = 'interactive' | 'noisy' | 'default'

/** Maximum ranked files retained in a compacted rankFilesBySize summary. */
export const RANK_FILES_MAX_IN_SUMMARY = 10

/** Maximum symbols retained in a compacted getFileOutline summary. */
export const FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY = 15

/**
 * The output of a compaction operation.
 *
 * `compact` is what gets sent to the LLM in the current turn.
 * `wasCompacted` indicates whether the original result was transformed.
 */
export interface CompactResult {
  /** The compacted result to send to the LLM context. */
  compact: unknown
  /** Whether compaction actually occurred (false when result was below threshold). */
  wasCompacted: boolean
}

/**
 * Entry stored in the per-run raw result store.
 */
export interface RawResultEntry {
  /** The original tool result as returned by the tool handler. */
  raw: unknown
  /** ISO timestamp when the result was stored. */
  storedAt: string
  /** The tool call ID that produced this result. */
  toolCallId: string
  /** The tool name that produced this result. */
  toolName: string
}

/**
 * A per-tool compaction function.
 *
 * Receives the raw tool result and the tool call args, returns a compact form.
 * Must be deterministic and synchronous — no LLM calls, no async I/O.
 */
export type ToolCompactor = (
  result: Record<string, unknown>,
  args: Record<string, unknown>
) => unknown
