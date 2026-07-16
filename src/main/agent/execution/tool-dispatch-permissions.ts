import type { AgentPermissions, ToolDispatchDatabase } from './tool-dispatch-types'

export interface LoadedAgentPermissions {
  safetyMode: string
  permissions: AgentPermissions
}

/**
 * Loads agent safety mode and permission flags from SQLite for the current dispatch batch.
 */
export function loadAgentPermissions(
  db: ToolDispatchDatabase,
  agentId: string
): LoadedAgentPermissions {
  const agentRow = db
    .prepare('SELECT safety_mode, permissions FROM agents WHERE id = ?')
    .get(agentId) as { safety_mode: string; permissions: string } | undefined

  let safetyMode = 'approval'
  // mcp defaults to true when missing so existing agent rows without an explicit
  // "mcp" key keep Context7 available (backward compatible).
  let permissions: AgentPermissions = {
    terminal: false,
    write: false,
    delete: false,
    web: true,
    mcp: true
  }

  if (agentRow) {
    safetyMode = agentRow.safety_mode || 'approval'
    if (agentRow.permissions) {
      try {
        const parsed = JSON.parse(agentRow.permissions) as AgentPermissions
        permissions = {
          terminal: !!parsed.terminal,
          write: !!parsed.write,
          delete: !!parsed.delete,
          web: parsed.web !== false,
          mcp: parsed.mcp !== false
        }
      } catch (e) {
        console.error('Failed to parse agent permissions:', e)
      }
    }
  }

  return { safetyMode, permissions }
}
