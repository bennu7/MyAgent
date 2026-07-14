import { ipcMain } from 'electron'
import { mcpServerService } from '../services/mcp-server-service'
import { mcpLogService } from '../services/mcp-log-service'
import { mcpClientManager } from '../mcp/mcp-client-manager'
import { getCachedToolsForServer, upsertCachedToolsForServer } from '../mcp/dynamic-tools'
import type { McpTransportKind } from '../mcp/types'

interface AddServerParams {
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
}

interface UpdateServerParams extends Partial<Omit<AddServerParams, 'id'>> {}

export function registerMcpIpcHandlers(): void {
  ipcMain.handle('mcp:list-servers', async () => {
    try {
      const servers = mcpServerService.listServers()
      const statuses = mcpClientManager.getAllStatuses()
      const statusMap = new Map(statuses.map((s) => [s.serverId, s]))
      return {
        success: true,
        servers: servers.map((s) => ({
          ...s,
          status: statusMap.get(s.id) ?? null
        }))
      }
    } catch (error: unknown) {
      console.error('MCP list servers error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        servers: []
      }
    }
  })

  ipcMain.handle('mcp:get-server', async (_, serverId: string) => {
    try {
      const server = mcpServerService.getServer(serverId)
      if (!server) return { success: false, error: 'Server not found' }
      return { success: true, server }
    } catch (error: unknown) {
      console.error('MCP get server error:', error)
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('mcp:add-server', async (_, params: AddServerParams) => {
    try {
      if (!params.id || !params.name || !params.transport) {
        return { success: false, error: 'Missing required fields: id, name, transport' }
      }
      if (params.transport === 'internal') {
        return {
          success: false,
          error: 'Transport "internal" is reserved for built-in adapters (e.g. Exa)'
        }
      }
      const server = mcpServerService.addServer(params)
      return { success: true, server }
    } catch (error: unknown) {
      console.error('MCP add server error:', error)
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(
    'mcp:update-server',
    async (_, { id, ...patch }: { id: string } & UpdateServerParams) => {
      try {
        const server = mcpServerService.updateServer(id, patch)
        if (!server) return { success: false, error: 'Server not found' }
        await mcpClientManager.disconnect(id)
        return { success: true, server }
      } catch (error: unknown) {
        console.error('MCP update server error:', error)
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('mcp:remove-server', async (_, { id }: { id: string }) => {
    try {
      await mcpClientManager.disconnect(id)
      const success = mcpServerService.removeServer(id)
      return { success }
    } catch (error: unknown) {
      console.error('MCP remove server error:', error)
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(
    'mcp:set-enabled',
    async (_, { id, enabled }: { id: string; enabled: boolean }) => {
      try {
        const success = mcpServerService.setEnabled(id, enabled)
        if (!success) return { success: false, error: 'Server not found' }
        if (!enabled) {
          await mcpClientManager.disconnect(id)
        }
        return { success: true }
      } catch (error: unknown) {
        console.error('MCP set enabled error:', error)
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('mcp:test-connection', async (_, serverId: string) => {
    try {
      const result = await mcpClientManager.testConnection(serverId)
      return result
    } catch (error: unknown) {
      console.error('MCP test connection error:', error)
      return {
        success: false,
        status: mcpClientManager.getStatus(serverId),
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })

  ipcMain.handle('mcp:discover-tools', async (_, serverId: string) => {
    try {
      const tools = await mcpClientManager.discoverTools(serverId)
      return { success: true, tools }
    } catch (error: unknown) {
      console.error('MCP discover tools error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        tools: []
      }
    }
  })

  ipcMain.handle('mcp:get-status', async (_, serverId: string) => {
    return mcpClientManager.getStatus(serverId)
  })

  ipcMain.handle('mcp:get-all-statuses', async () => {
    return mcpClientManager.getAllStatuses()
  })

  ipcMain.handle('mcp:get-cached-tools', async (_, serverId: string) => {
    try {
      const tools = getCachedToolsForServer(serverId)
      return { success: true, tools }
    } catch (error: unknown) {
      console.error('MCP get cached tools error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        tools: []
      }
    }
  })

  ipcMain.handle('mcp:refresh-tools', async (_, serverId: string) => {
    try {
      const tools = await mcpClientManager.discoverTools(serverId)
      upsertCachedToolsForServer(serverId, tools)
      return { success: true, tools }
    } catch (error: unknown) {
      console.error('MCP refresh tools error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        tools: []
      }
    }
  })

  ipcMain.handle(
    'mcp:get-logs',
    async (_, { serverId, limit = 50 }: { serverId: string; limit?: number }) => {
      try {
        const logs = mcpLogService.getLogs(serverId, limit)
        return { success: true, logs }
      } catch (error: unknown) {
        console.error('MCP get logs error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
          logs: []
        }
      }
    }
  )

  ipcMain.handle('mcp:clear-logs', async (_, { serverId }: { serverId: string }) => {
    try {
      const cleared = mcpLogService.clearLogs(serverId)
      return { success: true, cleared }
    } catch (error: unknown) {
      console.error('MCP clear logs error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })

  ipcMain.handle(
    'mcp:update-disabled-tools',
    async (_, { id, disabledTools }: { id: string; disabledTools: string[] }) => {
      try {
        const server = mcpServerService.updateServer(id, { disabledTools })
        if (!server) return { success: false, error: 'Server not found' }
        return { success: true, server }
      } catch (error: unknown) {
        console.error('MCP update disabled tools error:', error)
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )
}
