/**
 * Maps tool names to permission categories and provides helpers to determine
 * whether a given tool category requires user permission under the current
 * agent safety mode.
 *
 * Categories:
 * - `read`     — No permission needed; read-only filesystem, git queries
 * - `write`    — Requires permission in approval mode; file mutations
 * - `terminal` — Requires permission in approval mode; shell execution
 * - `delete`   — Requires permission in all modes except autonomous; destructive FS ops
 * - `web`      — No permission needed; web search/fetch
 * - `mcp`      — No permission needed; MCP-based external tools
 */

export type ToolCategory = 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'

const TOOL_CATEGORY_MAP: Record<string, ToolCategory> = {
  // Filesystem — read-only
  readFile: 'read',
  listFiles: 'read',
  searchCode: 'read',

  // Filesystem — write/edit
  createFile: 'write',
  editFile: 'write',
  patchFile: 'write',
  moveFile: 'write',
  createFolder: 'write',
  createFolders: 'write',
  createFiles: 'write',

  // Filesystem — destructive
  deleteFile: 'delete',
  deleteFolder: 'delete',

  // Filesystem — read-only extras
  grepFile: 'read',
  getFileOutline: 'read',
  getProjectTree: 'read',
  rankFilesBySize: 'read',

  // Git — read-only
  gitStatus: 'read',
  gitLog: 'read',
  gitDiff: 'read',
  gitBranch: 'read',
  gitRemote: 'read',
  gitShow: 'read',
  gitCompare: 'read',

  // Git — write operations
  gitAdd: 'write',
  gitCommit: 'write',

  // Terminal — execution
  terminal_exec: 'terminal',
  terminal_send_input: 'terminal',

  // Terminal — read-only session inspection
  terminal_list_sessions: 'read',
  terminal_read_output: 'read',
  terminal_read_session_history: 'read',

  // Web — external search/fetch
  webResearch: 'web',
  webFetch: 'web',

  // MCP administration
  mcp_list_servers: 'read',
  mcp_list_tools: 'read',
  mcp_setup_from_recipe: 'write',
  mcp_add_server: 'write',
  mcp_update_server: 'write',
  mcp_enable_server: 'write',
  mcp_disable_server: 'write',
  mcp_remove_server: 'write',
  mcp_call_tool: 'mcp',
  mcp_create_python_server: 'write'
}

/**
 * Resolves the permission category for a given tool name.
 *
 * Falls back to `'mcp'` for any unrecognized tool (e.g. context7_* MCP tools)
 * since those are externally provided and don't require user permission.
 */
export function getToolCategory(toolName: string): ToolCategory {
  if (TOOL_CATEGORY_MAP[toolName]) {
    return TOOL_CATEGORY_MAP[toolName]
  }

  // First-party Context7 and user-added MCP tools (mcp_<server>_<tool>)
  if (toolName.startsWith('context7_') || toolName.startsWith('mcp_')) {
    return 'mcp'
  }

  // Unknown tools default to 'write' to be safe — require permission
  return 'write'
}

/** Categories that may require user permission depending on safety mode. */
const PERMISSION_REQUIRED_CATEGORIES: Set<ToolCategory> = new Set(['write', 'terminal', 'delete'])

/**
 * Determines whether a tool category requires user permission under the
 * given safety mode.
 *
 * - `safe`       — blocks terminal entirely; write/delete require permission
 * - `approval`   — write/terminal/delete all require permission
 * - `autonomous` — no permission needed (except destructive terminal, handled separately)
 */
export function requiresPermission(category: ToolCategory, safetyMode: string): boolean {
  if (!PERMISSION_REQUIRED_CATEGORIES.has(category)) {
    return false
  }

  if (safetyMode === 'autonomous') {
    return false
  }

  // Both 'safe' and 'approval' modes require permission for write/terminal/delete
  return true
}

/**
 * Builds a concise human-readable description of what a tool call does,
 * suitable for display in the permission dialog.
 */
export function describeToolAction(toolName: string, toolArgs: Record<string, unknown>): string {
  switch (toolName) {
    case 'terminal_exec':
      return `Execute shell command: ${String(toolArgs.command || '')}`
    case 'terminal_send_input':
      return `Send input to terminal session: ${String(toolArgs.input || '').slice(0, 80)}`
    case 'createFile':
      return `Create file: ${String(toolArgs.path || '')}`
    case 'createFolder':
      return `Create folder: ${String(toolArgs.path || '')}`
    case 'createFolders':
      return `Create folders: ${Array.isArray(toolArgs.folders) ? toolArgs.folders.length : 0} item(s)`
    case 'createFiles':
      return `Create files: ${Array.isArray(toolArgs.files) ? toolArgs.files.length : 0} item(s)`
    case 'editFile':
      return `Edit file: ${String(toolArgs.path || '')}`
    case 'moveFile':
      return `Move: ${String(toolArgs.source || '')} -> ${String(toolArgs.destination || '')}`
    case 'deleteFile':
      return `Delete file or empty directory: ${String(toolArgs.path || '')}`
    case 'deleteFolder':
      return `Delete folder${toolArgs.recursive === true ? ' recursively' : ''}: ${String(toolArgs.path || '')}`
    case 'gitAdd':
      return `Stage files: ${Array.isArray(toolArgs.files) ? toolArgs.files.join(', ') : String(toolArgs.files || '')}`
    case 'gitCommit':
      return `Commit changes: ${String(toolArgs.message || '').slice(0, 120)}`
    case 'mcp_setup_from_recipe':
      return `Set up MCP server from recipe: ${String(toolArgs.recipe || '')}`
    case 'mcp_add_server':
      return `Add MCP server: ${String(toolArgs.name || toolArgs.id || '')}`
    case 'mcp_update_server':
      return `Update MCP server: ${String(toolArgs.id || '')}`
    case 'mcp_enable_server':
      return `Enable MCP server: ${String(toolArgs.id || '')}`
    case 'mcp_disable_server':
      return `Disable MCP server: ${String(toolArgs.id || '')}`
    case 'mcp_remove_server':
      return `Remove MCP server: ${String(toolArgs.id || '')}`
    case 'mcp_call_tool':
      return `Call MCP tool: ${String(toolArgs.serverId || '')}/${String(toolArgs.toolName || '')}`
    case 'mcp_create_python_server':
      return `Create Python MCP server: ${String(toolArgs.serverId || toolArgs.id || '')}`
    default: {
      // Generic description using tool name and first string arg
      const firstArg = Object.entries(toolArgs).find(([, v]) => typeof v === 'string')
      return firstArg
        ? `${toolName}: ${String(firstArg[1]).slice(0, 120)}`
        : `Execute tool: ${toolName}`
    }
  }
}
