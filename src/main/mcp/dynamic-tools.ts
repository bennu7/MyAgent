import db from '../db'
import { mcpClientManager } from './mcp-client-manager'
import { mcpServerService } from '../services/mcp-server-service'
import { MCP_DISCOVERY_TTL_MS, shouldRediscoverMcpServer } from './discovery-cache'
import { buildMcpToolName, isDynamicMcpTool, parseMcpToolName } from './tool-name'
import type { McpToolInfo } from './types'
import type { ToolDefinition } from '../providers/types'

export interface DiscoverAndCacheMcpToolsInput {
  prompt?: string
  force?: boolean
  ttlMs?: number
}

export { MCP_DISCOVERY_TTL_MS, invalidateServerDiscoveryCache } from './discovery-cache'

interface CachedToolRow {
  server_id: string
  tool_name: string
  description: string | null
  input_schema: string | null
}

/**
 * Servers whose tools are injected dynamically via cache (not static registry).
 * Context7 keeps stable `context7_*` static tools; Exa internal + user servers
 * use `mcp_<id>_<tool>` names from cache.
 */
function isDynamicMcpServer(server: { id: string; enabled: boolean }): boolean {
  return server.enabled && server.id !== 'context7'
}

/**
 * Discovers tools from enabled dynamic MCP servers and persists them to
 * `mcp_tools_cache`.
 *
 * Skips live connect/discover when cache is fresh (< TTL) unless the prompt
 * has MCP intent or `force` is set. Settings refresh and server mutations
 * invalidate cache explicitly.
 */
export async function discoverAndCacheMcpTools({
  prompt,
  force = false,
  ttlMs = MCP_DISCOVERY_TTL_MS
}: DiscoverAndCacheMcpToolsInput = {}): Promise<void> {
  const servers = mcpServerService.listServers().filter(isDynamicMcpServer)

  for (const server of servers) {
    if (
      !shouldRediscoverMcpServer({
        serverId: server.id,
        prompt,
        force,
        ttlMs
      })
    ) {
      continue
    }

    try {
      const tools = await mcpClientManager.discoverTools(server.id)
      upsertCachedToolsForServer(server.id, tools)
    } catch (err) {
      console.warn(
        `[MCP dynamic] Failed to discover tools for "${server.id}":`,
        err instanceof Error ? err.message : String(err)
      )
    }
  }
}

/**
 * Persists discovered tools for a single server, replacing the previous cache.
 * Exported so IPC handlers can re-cache after a manual refresh.
 */
export function upsertCachedToolsForServer(serverId: string, tools: McpToolInfo[]): void {
  const discoveredAt = new Date().toISOString()
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM mcp_tools_cache WHERE server_id = ?').run(serverId)
    const insert = db.prepare(
      `INSERT INTO mcp_tools_cache (server_id, tool_name, description, input_schema, discovered_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const tool of tools) {
      insert.run(
        serverId,
        tool.name,
        tool.description ?? null,
        tool.inputSchema ? JSON.stringify(tool.inputSchema) : null,
        discoveredAt
      )
    }
  })
  tx()
}

/**
 * Reads cached tools for a specific server and converts them to ToolDefinitions.
 *
 * Filters through the server's `allowedTools` (allowlist) and `disabledTools`
 * (blocklist) when present.
 */
export function getCachedToolDefinitionsForServer(serverId: string): ToolDefinition[] {
  const config = mcpServerService.getServer(serverId)
  if (!config || !config.enabled) return []

  const rows = db
    .prepare(
      `SELECT tool_name, description, input_schema
       FROM mcp_tools_cache
       WHERE server_id = ?
       ORDER BY tool_name ASC`
    )
    .all(serverId) as CachedToolRow[]

  const allowed = config.allowedTools ? new Set(config.allowedTools) : null
  const disabled = config.disabledTools ? new Set(config.disabledTools) : null

  return rows
    .filter((row) => {
      if (disabled?.has(row.tool_name)) return false
      if (allowed && !allowed.has(row.tool_name)) return false
      return true
    })
    .map((row) => buildToolDefinition(serverId, row))
}

/**
 * Reads cached tools for ALL enabled dynamic MCP servers (user-added + Exa
 * internal adapter) and returns merged ToolDefinitions. Used by tools-resolver
 * to inject dynamic MCP tools into the agent's available tool list.
 */
export function getAllCachedMcpToolDefinitions(): ToolDefinition[] {
  const servers = mcpServerService.listServers().filter(isDynamicMcpServer)

  const defs: ToolDefinition[] = []
  for (const server of servers) {
    defs.push(...getCachedToolDefinitionsForServer(server.id))
  }
  return defs
}

function buildToolDefinition(serverId: string, row: CachedToolRow): ToolDefinition {
  let parameters: Record<string, unknown> = { type: 'object', properties: {} }
  if (row.input_schema) {
    try {
      const parsed = JSON.parse(row.input_schema)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        parameters = parsed as Record<string, unknown>
      }
    } catch {
      // keep default empty schema
    }
  }

  return {
    name: buildMcpToolName(serverId, row.tool_name),
    description: row.description ?? `MCP tool ${row.tool_name} from server ${serverId}`,
    parameters
  }
}

/**
 * Reads cached tools for a server and returns raw tool info (for UI display).
 */
export function getCachedToolsForServer(
  serverId: string
): Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> {
  const rows = db
    .prepare(
      `SELECT tool_name, description, input_schema
       FROM mcp_tools_cache
       WHERE server_id = ?
       ORDER BY tool_name ASC`
    )
    .all(serverId) as CachedToolRow[]

  return rows.map((row) => ({
    name: row.tool_name,
    description: row.description ?? undefined,
    inputSchema: row.input_schema ? safeParseSchema(row.input_schema) : undefined
  }))
}

function safeParseSchema(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // ignore
  }
  return undefined
}

export { isDynamicMcpTool, parseMcpToolName }
