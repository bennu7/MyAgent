/**
 * Maximum cumulative duplicate tool calls tolerated within a single run before
 * the loop is force-stopped and the model is told to synthesize a final answer.
 */
export const DUPLICATE_TOOL_CALL_STOP_THRESHOLD = 3

/** Maximum parallel filesystem/read tool calls per batch (prevents context window flood). */
export const MAX_CONCURRENT_READ = 8

/** Maximum parallel web/mcp tool calls per batch (respects external server rate limits). */
export const MAX_CONCURRENT_WEB = 3

/** Maximum write operations (patchFile/editFile/createFile) per file per run. */
export const WRITE_OPS_PER_FILE_LIMIT = 4

/** Write tool names that count toward the per-file budget. */
export const WRITE_TOOL_NAMES = new Set([
  'patchFile',
  'editFile',
  'createFile',
  'createFolder',
  'createFolders',
  'createFiles'
])

/** Local mutation tools must run sequentially to avoid same-path and parent-child races. */
export const LOCAL_MUTATION_TOOL_NAMES = new Set([
  'patchFile',
  'editFile',
  'createFile',
  'createFolder',
  'createFolders',
  'createFiles',
  'moveFile',
  'deleteFile',
  'deleteFolder',
  'gitAdd',
  'gitCommit'
])

/** Maximum tool calls per step (per model response). Prevents runaway tool usage. */
export const MAX_TOOL_CALLS_PER_STEP = 6

/** Raised per-step cap when Disable Quota/Budget Limits is enabled in settings. */
export const MAX_TOOL_CALLS_PER_STEP_QUOTA_DISABLED = 12

/** Dedup-exempt tools (polling/idempotent, safe to call repeatedly). */
export const DEDUP_EXEMPT_TOOLS = new Set([
  'terminal_read_output',
  'terminal_read_session_history',
  'terminal_list_sessions'
])

export const DB_ARG_TRUNCATE_THRESHOLD = 10_000
export const DB_COMPRESSIBLE_KEYS = ['content', 'new_str', 'old_str', 'anchor_str', 'command']
export const DB_COMPRESSIBLE_TOOLS = new Set([
  'editFile',
  'createFile',
  'createFiles',
  'patchFile',
  'terminalExec',
  'terminal_exec'
])

export const SEARCH_READ_TOOL_NAMES = [
  'searchCode',
  'readFile',
  'readFileLines',
  'grepFile',
  'getFileOutline',
  'getProjectTree',
  'listFiles',
  'rankFilesBySize'
] as const
