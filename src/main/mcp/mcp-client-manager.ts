import { mcpServerService } from '../services/mcp-server-service'
import { resolveSecretMap } from './secret-resolve'
import { HttpStreamableTransport } from './transports/http-streamable-transport'
import { StdioTransport } from './transports/stdio-transport'
import { upsertCachedToolsForServer } from './dynamic-tools'
import type {
  McpConnectResult,
  McpServerConfig,
  McpServerStatus,
  McpTestResult,
  McpToolInfo,
  McpTransport,
  McpRuntimeState
} from './types'

interface RuntimeEntry {
  transport: McpTransport | null
  state: McpRuntimeState
  lastError: string | null
  toolCount: number | null
  lastCheckedAt: string | null
  tools: McpToolInfo[] | null
}

function emptyEntry(): RuntimeEntry {
  return {
    transport: null,
    state: 'idle',
    lastError: null,
    toolCount: null,
    lastCheckedAt: null,
    tools: null
  }
}

/**
 * Process-lifetime manager for MCP server connections.
 *
 * Reads config from `mcp_servers`. Does not mutate toolRegistry — enable/disable
 * is enforced at tools-resolver / tool-dispatch time.
 */
export class McpClientManager {
  private readonly runtime = new Map<string, RuntimeEntry>()

  getStatus(serverId: string): McpServerStatus {
    const entry = this.runtime.get(serverId) ?? emptyEntry()
    return {
      serverId,
      state: entry.state,
      connected: entry.state === 'connected',
      lastError: entry.lastError,
      toolCount: entry.toolCount,
      lastCheckedAt: entry.lastCheckedAt
    }
  }

  getAllStatuses(): McpServerStatus[] {
    const servers = mcpServerService.listServers()
    return servers.map((s) => this.getStatus(s.id))
  }

  async connect(serverId: string): Promise<McpConnectResult> {
    const config = mcpServerService.getServer(serverId)
    if (!config) {
      return { success: false, error: `MCP server not found: ${serverId}` }
    }
    if (!config.enabled) {
      return { success: false, error: `MCP server is disabled: ${serverId}` }
    }

    const entry = this.ensureEntry(serverId)
    entry.state = 'connecting'
    entry.lastError = null

    try {
      const transport = this.createTransport(config)
      await transport.connect()
      const tools = await transport.listTools()
      entry.transport = transport
      entry.tools = tools
      entry.toolCount = tools.length
      entry.state = 'connected'
      entry.lastCheckedAt = new Date().toISOString()
      return { success: true, toolCount: tools.length }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      entry.state = 'error'
      entry.lastError = message
      entry.transport = null
      entry.lastCheckedAt = new Date().toISOString()
      return { success: false, error: message }
    }
  }

  async disconnect(serverId: string): Promise<void> {
    const entry = this.runtime.get(serverId)
    if (!entry) return
    try {
      await entry.transport?.close()
    } catch {
      /* ignore close errors */
    }
    entry.transport = null
    entry.state = 'idle'
  }

  /**
   * Connects (if needed), lists tools, and updates runtime status.
   * Safe for Settings "Test Connection" — does not throw.
   */
  async testConnection(serverId: string): Promise<McpTestResult> {
    const result = await this.connect(serverId)
    const status = this.getStatus(serverId)
    if (!result.success) {
      return { success: false, status, error: result.error }
    }
    const entry = this.runtime.get(serverId)

    // Sync tools to SQLite cache database immediately
    try {
      if (entry?.tools) {
        upsertCachedToolsForServer(serverId, entry.tools)
      }
    } catch (cacheErr) {
      console.warn(`[MCP Client Manager] Failed to update SQLite cache during test:`, cacheErr)
    }

    return {
      success: true,
      status,
      tools: entry?.tools ?? []
    }
  }

  async discoverTools(serverId: string): Promise<McpToolInfo[]> {
    const config = mcpServerService.getServer(serverId)
    if (!config) {
      throw new Error(`MCP server not found: ${serverId}`)
    }
    if (!config.enabled) {
      throw new Error(`MCP server is disabled: ${serverId}`)
    }

    const transport = this.createTransport(config)
    try {
      await transport.connect()
      const tools = await transport.listTools()
      const entry = this.ensureEntry(serverId)
      entry.tools = tools
      entry.toolCount = tools.length
      entry.state = 'connected'
      entry.lastError = null
      entry.lastCheckedAt = new Date().toISOString()
      entry.transport = transport
      return tools
    } catch (err: unknown) {
      const entry = this.ensureEntry(serverId)
      entry.state = 'error'
      entry.lastError = err instanceof Error ? err.message : String(err)
      entry.lastCheckedAt = new Date().toISOString()
      throw err
    }
  }

  /**
   * Invokes a tool on the given server.
   *
   * HTTP transports are created per call so secrets re-resolve from safe
   * storage and short-lived sessions stay isolated (Context7 pattern).
   */
  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const config = mcpServerService.getServer(serverId)
    if (!config) {
      throw new Error(`MCP server not found: ${serverId}`)
    }
    if (!config.enabled) {
      throw new Error(`MCP server is disabled: ${serverId}`)
    }

    // Always build a fresh transport for callTool so API keys resolve at call
    // time and we never reuse a transport that was created with a previous key.
    const transport = this.createTransport(config)

    try {
      const result = await transport.callTool(toolName, args)
      const entry = this.ensureEntry(serverId)
      entry.state = 'connected'
      entry.lastError = null
      entry.lastCheckedAt = new Date().toISOString()
      return result
    } catch (err: unknown) {
      const entry = this.ensureEntry(serverId)
      entry.state = 'error'
      entry.lastError = err instanceof Error ? err.message : String(err)
      entry.lastCheckedAt = new Date().toISOString()
      throw err
    }
  }

  private ensureEntry(serverId: string): RuntimeEntry {
    let entry = this.runtime.get(serverId)
    if (!entry) {
      entry = emptyEntry()
      this.runtime.set(serverId, entry)
    }
    return entry
  }

  private createTransport(config: McpServerConfig): McpTransport {
    if (config.transport === 'http' || config.transport === 'sse') {
      if (!config.url) {
        throw new Error(`MCP server "${config.id}" is missing url for HTTP transport`)
      }
      const headers = resolveSecretMap(config.headers)
      return new HttpStreamableTransport({
        url: config.url,
        headers,
        timeoutMs: config.timeoutMs,
        perCallSession: true
      })
    }

    if (config.transport === 'stdio') {
      if (!config.command) {
        throw new Error(`MCP server "${config.id}" is missing command for stdio transport`)
      }
      const env = resolveSecretMap(config.env)
      return new StdioTransport({
        command: config.command,
        args: config.args,
        cwd: config.cwd,
        env,
        timeoutMs: config.timeoutMs
      })
    }

    throw new Error(
      `MCP transport "${config.transport}" is not implemented yet (server: ${config.id})`
    )
  }
}

export const mcpClientManager = new McpClientManager()
