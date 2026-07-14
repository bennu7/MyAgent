import db from '../db'
import { saveApiKey } from '../safe-storage'
import { getMcpAuthProfile } from '../mcp/auth-profiles'
import { migratePlaintextMcpApiKey } from '../mcp/mcp-api-key'
import { normalizeMcpServerRegistration } from '../mcp/server-config-normalize'
import type { McpServerConfig, McpServerRow, McpTransportKind } from '../mcp/types'

function parseJsonArray(raw: string | null): string[] | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String) : undefined
  } catch {
    return undefined
  }
}

function parseJsonObject(raw: string | null): Record<string, string> | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return undefined
  }
}

function rowToConfig(row: McpServerRow): McpServerConfig {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    enabled: row.enabled === 1,
    transport: row.transport as McpTransportKind,
    url: row.url ?? undefined,
    command: row.command ?? undefined,
    args: parseJsonArray(row.args),
    cwd: row.cwd ?? undefined,
    headers: parseJsonObject(row.headers),
    env: parseJsonObject(row.env),
    allowedTools: parseJsonArray(row.allowed_tools),
    disabledTools: parseJsonArray(row.disabled_tools),
    timeoutMs: row.timeout_ms ?? 30000,
    sortOrder: row.sort_order ?? 0,
    isBuiltin: row.is_builtin === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * Persistence layer for the global MCP server registry.
 *
 * Single source of truth for enable/disable of first-party MCP servers
 * (Context7, Exa) and user-added servers.
 */
export class McpServerService {
  listServers(): McpServerConfig[] {
    const rows = db
      .prepare(
        `SELECT id, name, description, enabled, transport, url, command, args, cwd,
                headers, env, allowed_tools, disabled_tools, timeout_ms, sort_order,
                is_builtin, created_at, updated_at
         FROM mcp_servers
         ORDER BY sort_order ASC, name ASC`
      )
      .all() as McpServerRow[]
    return rows.map(rowToConfig)
  }

  getServer(serverId: string): McpServerConfig | undefined {
    const row = db
      .prepare(
        `SELECT id, name, description, enabled, transport, url, command, args, cwd,
                headers, env, allowed_tools, disabled_tools, timeout_ms, sort_order,
                is_builtin, created_at, updated_at
         FROM mcp_servers
         WHERE id = ?`
      )
      .get(serverId) as McpServerRow | undefined
    return row ? rowToConfig(row) : undefined
  }

  /**
   * Returns whether a server is enabled. Missing server defaults to false.
   * Context7 is seeded at migration time so it should always exist after init.
   */
  isEnabled(serverId: string): boolean {
    try {
      const row = db.prepare('SELECT enabled FROM mcp_servers WHERE id = ?').get(serverId) as
        | { enabled: number }
        | undefined
      if (!row) return false
      return row.enabled === 1
    } catch {
      // Table may not exist yet during early boot/tests — fail open for builtins
      // that historically defaulted to enabled.
      return serverId === 'context7' || serverId === 'exa'
    }
  }

  isExaEnabled(): boolean {
    return this.isEnabled('exa')
  }

  setEnabled(serverId: string, enabled: boolean): boolean {
    const result = db
      .prepare(
        `UPDATE mcp_servers
         SET enabled = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .run(enabled ? 1 : 0, serverId)
    return result.changes > 0
  }

  /**
   * Inserts a new user-added MCP server. Rejects IDs that already exist.
   * Built-in servers (is_builtin = 1) cannot be created through this method;
   * they are seeded by migrations only.
   */
  addServer(config: {
    id: string
    name: string
    description?: string
    transport: McpTransportKind
    url?: string
    command?: string
    args?: string[]
    cwd?: string
    headers?: Record<string, string>
    env?: Record<string, string>
    allowedTools?: string[]
    disabledTools?: string[]
    timeoutMs?: number
  }): McpServerConfig {
    const existing = this.getServer(config.id)
    if (existing) {
      throw new Error(`MCP server with id "${config.id}" already exists`)
    }

    const {
      config: normalized,
      corrections,
      extractedApiKey
    } = normalizeMcpServerRegistration(config)
    if (corrections.length > 0) {
      console.log(
        `[MCP Server Service] Auto-corrected "${normalized.id}" registration: ${corrections.join(' ')}`
      )
    }

    if (extractedApiKey && normalized.id) {
      const profile = getMcpAuthProfile(normalized.id)
      if (profile) {
        saveApiKey(extractedApiKey, profile.storageKey)
      }
    }

    db.prepare(
      `INSERT INTO mcp_servers (
        id, name, description, enabled, transport, url, command, args, cwd,
        headers, env, allowed_tools, disabled_tools, timeout_ms, sort_order,
        is_builtin, created_at, updated_at
      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, datetime('now'), datetime('now'))`
    ).run(
      normalized.id,
      normalized.name,
      normalized.description ?? null,
      normalized.transport,
      normalized.url ?? null,
      normalized.command ?? null,
      normalized.args ? JSON.stringify(normalized.args) : null,
      normalized.cwd ?? null,
      normalized.headers ? JSON.stringify(normalized.headers) : null,
      normalized.env ? JSON.stringify(normalized.env) : null,
      normalized.allowedTools ? JSON.stringify(normalized.allowedTools) : null,
      normalized.disabledTools ? JSON.stringify(normalized.disabledTools) : null,
      normalized.timeoutMs ?? 30000,
      this.nextSortOrder()
    )

    const created = this.getServer(normalized.id!)!
    migratePlaintextMcpApiKey(created.id)
    return this.getServer(normalized.id!)!
  }

  /**
   * Updates an existing MCP server's mutable fields. Built-in servers can be
   * updated (e.g., change Context7 URL) but their id and is_builtin flag
   * cannot be changed. Returns null if the server does not exist.
   */
  updateServer(
    serverId: string,
    patch: {
      name?: string
      description?: string
      transport?: McpTransportKind
      url?: string
      command?: string
      args?: string[]
      cwd?: string
      headers?: Record<string, string>
      env?: Record<string, string>
      allowedTools?: string[]
      disabledTools?: string[]
      timeoutMs?: number
    }
  ): McpServerConfig | null {
    const current = this.getServer(serverId)
    if (!current) return null

    const merged = {
      id: serverId,
      name: patch.name ?? current.name,
      description: patch.description ?? current.description,
      transport: patch.transport ?? current.transport,
      url: patch.url ?? current.url,
      command: patch.command ?? current.command,
      args: patch.args ?? current.args,
      cwd: patch.cwd ?? current.cwd,
      headers: patch.headers ?? current.headers,
      env: patch.env ?? current.env,
      timeoutMs: patch.timeoutMs ?? current.timeoutMs
    }
    const {
      config: normalized,
      corrections,
      extractedApiKey
    } = normalizeMcpServerRegistration(merged)
    let effectivePatch = { ...patch }
    if (corrections.length > 0) {
      console.log(
        `[MCP Server Service] Auto-corrected "${serverId}" update: ${corrections.join(' ')}`
      )
      effectivePatch = {
        ...effectivePatch,
        transport: normalized.transport,
        url: normalized.url,
        headers: normalized.headers,
        env: normalized.env
      }
    }

    if (extractedApiKey) {
      const profile = getMcpAuthProfile(serverId)
      if (profile) {
        saveApiKey(extractedApiKey, profile.storageKey)
        effectivePatch = {
          ...effectivePatch,
          headers: normalized.headers ?? profile.headerTemplate
        }
      }
    }

    const sets: string[] = ["updated_at = datetime('now')"]
    const values: unknown[] = []

    if (effectivePatch.name !== undefined) {
      sets.push('name = ?')
      values.push(effectivePatch.name)
    }
    if (effectivePatch.description !== undefined) {
      sets.push('description = ?')
      values.push(effectivePatch.description)
    }
    if (effectivePatch.transport !== undefined) {
      sets.push('transport = ?')
      values.push(effectivePatch.transport)
    }
    if (effectivePatch.url !== undefined) {
      sets.push('url = ?')
      values.push(effectivePatch.url)
    }
    if (effectivePatch.command !== undefined) {
      sets.push('command = ?')
      values.push(effectivePatch.command)
    }
    if (effectivePatch.args !== undefined) {
      sets.push('args = ?')
      values.push(JSON.stringify(effectivePatch.args))
    }
    if (effectivePatch.cwd !== undefined) {
      sets.push('cwd = ?')
      values.push(effectivePatch.cwd)
    }
    if (effectivePatch.headers !== undefined) {
      sets.push('headers = ?')
      values.push(JSON.stringify(effectivePatch.headers))
    }
    if (effectivePatch.env !== undefined) {
      sets.push('env = ?')
      values.push(JSON.stringify(effectivePatch.env))
    }
    if (effectivePatch.allowedTools !== undefined) {
      sets.push('allowed_tools = ?')
      values.push(JSON.stringify(effectivePatch.allowedTools))
    }
    if (effectivePatch.disabledTools !== undefined) {
      sets.push('disabled_tools = ?')
      values.push(JSON.stringify(effectivePatch.disabledTools))
    }
    if (effectivePatch.timeoutMs !== undefined) {
      sets.push('timeout_ms = ?')
      values.push(effectivePatch.timeoutMs)
    }

    db.prepare(`UPDATE mcp_servers SET ${sets.join(', ')} WHERE id = ?`).run(...values, serverId)

    migratePlaintextMcpApiKey(serverId)
    return this.getServer(serverId) ?? null
  }

  /**
   * Removes an MCP server. Built-in servers (is_builtin = 1) cannot be
   * removed — they are managed by migrations. Returns true if a row was
   * deleted, false otherwise.
   */
  removeServer(serverId: string): boolean {
    const current = this.getServer(serverId)
    if (!current) return false
    if (current.isBuiltin) {
      throw new Error(`Cannot remove built-in MCP server "${serverId}"`)
    }
    const result = db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(serverId)
    return result.changes > 0
  }

  /**
   * Reads Context7 enable state with a safe fallback for environments where
   * the migration has not run yet.
   */
  isContext7Enabled(): boolean {
    return this.isEnabled('context7')
  }

  private nextSortOrder(): number {
    const row = db.prepare('SELECT MAX(sort_order) as max_sort FROM mcp_servers').get() as
      | { max_sort: number | null }
      | undefined
    return (row?.max_sort ?? -1) + 1
  }
}

export const mcpServerService = new McpServerService()
