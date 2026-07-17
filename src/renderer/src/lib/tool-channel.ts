/**
 * Classifies agent tools into UI channels (PTY vs filesystem vs git, etc.)
 * for Phase 13 status badges.
 */

export type ToolChannel = 'PTY' | 'FS' | 'Git' | 'Web' | 'MCP' | 'Other'

const TERMINAL_TOOLS = new Set([
  'terminal_exec',
  'terminal_send_input',
  'terminal_read_output',
  'terminal_list_sessions',
  'terminal_read_session_history'
])

const FS_TOOLS = new Set([
  'readFile',
  'readFileLines',
  'listFiles',
  'getProjectTree',
  'getFileOutline',
  'searchCode',
  'grepFile',
  'rankFilesBySize',
  'writeFile',
  'createFile',
  'createFiles',
  'createFolder',
  'createFolders',
  'moveFile',
  'deleteFile',
  'deleteFolder',
  'applyPatch',
  'editFile'
])

/**
 * Maps a tool name to a coarse channel for timeline badges.
 */
export function getToolChannel(toolName: string): ToolChannel {
  if (TERMINAL_TOOLS.has(toolName)) return 'PTY'
  if (toolName.startsWith('git') || toolName.startsWith('git_')) return 'Git'
  if (
    toolName.startsWith('web') ||
    toolName === 'webResearch' ||
    toolName === 'webFetch' ||
    toolName.includes('web_search') ||
    toolName.includes('web_fetch')
  ) {
    return 'Web'
  }
  if (toolName.startsWith('mcp_') || toolName.includes('context7') || toolName.includes('exa')) {
    return 'MCP'
  }
  if (FS_TOOLS.has(toolName)) return 'FS'
  return 'Other'
}

export interface TerminalToolMeta {
  sessionId?: string
  currentPrompt?: string
  isInteractivePrompt?: boolean
}

/**
 * Pulls terminal session metadata from a tool result when present.
 */
export function extractTerminalToolMeta(result: unknown): TerminalToolMeta {
  if (!result || typeof result !== 'object') return {}
  const r = result as Record<string, unknown>
  return {
    sessionId: typeof r.sessionId === 'string' ? r.sessionId : undefined,
    currentPrompt: typeof r.currentPrompt === 'string' ? r.currentPrompt : undefined,
    isInteractivePrompt:
      typeof r.isInteractivePrompt === 'boolean' ? r.isInteractivePrompt : undefined
  }
}

/**
 * Shorten a UUID-like session id for compact UI (tooltip still has full id).
 */
export function shortSessionId(sessionId: string): string {
  if (sessionId.length <= 10) return sessionId
  return `${sessionId.slice(0, 6)}…`
}

/**
 * Badge styling tokens per channel (semantic-ish status colors allowed).
 */
export function getToolChannelBadgeClass(channel: ToolChannel): string {
  switch (channel) {
    case 'PTY':
      return 'border-sky-500/35 bg-sky-500/10 text-sky-600 dark:text-sky-400'
    case 'FS':
      return 'border-border bg-muted/60 text-muted-foreground'
    case 'Git':
      return 'border-orange-500/35 bg-orange-500/10 text-orange-700 dark:text-orange-400'
    case 'Web':
      return 'border-violet-500/35 bg-violet-500/10 text-violet-600 dark:text-violet-400'
    case 'MCP':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
    default:
      return 'border-border bg-muted/40 text-muted-foreground'
  }
}
