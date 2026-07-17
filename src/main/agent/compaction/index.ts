/**
 * Tool Result Compaction layer (Phase 3C-A).
 *
 * Provides deterministic per-tool formatters that reduce the size of tool
 * results sent to the LLM in the current turn, while preserving the raw
 * result in memory for rehydration or audit.
 *
 * @module compaction
 */

export { compactToolResult, hasCompactor } from './compact-tool-result'
export { RawResultStore, buildRawResultKey } from './raw-result-store'
export type { CompactResult, RawResultEntry, ToolCompactor } from './compact-types'
export {
  COMPACT_THRESHOLD_CHARS,
  SEARCH_CODE_MAX_FILES_IN_SUMMARY,
  GREP_FILE_MAX_MATCHES_IN_SUMMARY,
  READ_LINES_PASSTHROUGH_LIMIT,
  READ_FILE_MAX_CONTENT_CHARS,
  TERMINAL_MAX_OUTPUT_CHARS,
  TERMINAL_OUTPUT_BUDGET_INTERACTIVE,
  TERMINAL_OUTPUT_BUDGET_NOISY,
  TERMINAL_OUTPUT_BUDGET_DEFAULT
} from './compact-types'
export { resolveTerminalOutputBudget, truncateHeadTail } from './terminal-output-budget'
