import { create } from 'zustand'

export interface McpCachedTool {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export type McpLogLevel = 'info' | 'warn' | 'error'

export interface McpLogEntry {
  id: string
  serverId: string
  level: McpLogLevel
  message: string
  metadata?: Record<string, unknown>
  createdAt: string
}

export interface McpRecipeCatalogEntry {
  id: string
  serverId: string
  name: string
  description: string
  transport: 'http' | 'stdio' | 'sse' | 'internal'
  requiresApiKey: boolean
  preferredTools: string[]
  disabledToolsByDefault: string[]
  alreadyInstalled: boolean
  apiKeyConfigured: boolean
  enabled: boolean
}

export interface McpSetupFromRecipeResult {
  success: boolean
  recipe: string
  serverId: string
  created: boolean
  updated: boolean
  corrections: string[]
  toolsDiscovered: number
  disabledTools: string[]
  preferredTools: string[]
  error?: string
}

export interface McpServerEntry {
  id: string
  name: string
  description?: string
  enabled: boolean
  transport: 'http' | 'stdio' | 'sse' | 'internal'
  url?: string
  command?: string
  args?: string[]
  cwd?: string
  headers?: Record<string, string>
  env?: Record<string, string>
  allowedTools?: string[]
  disabledTools?: string[]
  timeoutMs: number
  sortOrder: number
  isBuiltin: boolean
  apiKeyConfigured?: boolean
  createdAt: string
  updatedAt: string
  status: {
    serverId: string
    state: 'idle' | 'connecting' | 'connected' | 'error'
    connected: boolean
    lastError: string | null
    toolCount: number | null
    lastCheckedAt: string | null
  } | null
}

interface McpState {
  servers: McpServerEntry[]
  loading: boolean
  error: string | null
  cachedTools: Record<string, McpCachedTool[]>
  serverLogs: Record<string, McpLogEntry[]>

  loadServers: () => Promise<void>
  addServer: (params: {
    id: string
    name: string
    description?: string
    transport: 'http' | 'stdio' | 'sse' | 'internal'
    url?: string
    command?: string
    args?: string[]
    cwd?: string
    headers?: Record<string, string>
    env?: Record<string, string>
    allowedTools?: string[]
    disabledTools?: string[]
    timeoutMs?: number
  }) => Promise<{ success: boolean; error?: string }>
  updateServer: (
    id: string,
    patch: Record<string, unknown>
  ) => Promise<{ success: boolean; error?: string }>
  removeServer: (id: string) => Promise<{ success: boolean; error?: string }>
  toggleEnabled: (id: string, enabled: boolean) => Promise<void>
  testConnection: (id: string) => Promise<{ success: boolean; error?: string; tools?: unknown[] }>
  refreshStatuses: () => Promise<void>
  loadCachedTools: (serverId: string) => Promise<void>
  refreshTools: (serverId: string) => Promise<{ success: boolean; error?: string }>
  updateDisabledTools: (serverId: string, disabledTools: string[]) => Promise<void>
  loadLogs: (serverId: string, limit?: number) => Promise<{ success: boolean; error?: string }>
  clearLogs: (serverId: string) => Promise<{ success: boolean; error?: string }>
  listRecipes: () => Promise<{ success: boolean; recipes: McpRecipeCatalogEntry[]; error?: string }>
  setupFromRecipe: (params: {
    recipeId: string
    apiKey: string
    force?: boolean
  }) => Promise<McpSetupFromRecipeResult>
}

export const useMcpStore = create<McpState>((set, get) => ({
  servers: [],
  loading: false,
  error: null,
  cachedTools: {},
  serverLogs: {},

  loadServers: async () => {
    set({ loading: true, error: null })
    try {
      const result = await window.api.mcp.listServers()
      if (result.success) {
        set({ servers: result.servers as McpServerEntry[], loading: false })
      } else {
        set({ error: result.error ?? 'Failed to load servers', loading: false })
      }
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err), loading: false })
    }
  },

  addServer: async (params) => {
    try {
      const result = await window.api.mcp.addServer(params)
      if (result.success) {
        await get().loadServers()
      }
      return { success: result.success, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  updateServer: async (id, patch) => {
    try {
      const result = await window.api.mcp.updateServer({ id, ...patch })
      if (result.success) {
        await get().loadServers()
      }
      return { success: result.success, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  removeServer: async (id) => {
    try {
      const result = await window.api.mcp.removeServer(id)
      if (result.success) {
        await get().loadServers()
      }
      return { success: result.success, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  toggleEnabled: async (id, enabled) => {
    try {
      const result = await window.api.mcp.setEnabled(id, enabled)
      if (!result.success) {
        set({ error: result.error ?? 'Failed to toggle server' })
        return
      }
      set((state) => ({
        servers: state.servers.map((s) =>
          s.id === id ? { ...s, enabled, status: enabled ? s.status : null } : s
        )
      }))
    } catch (err: unknown) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  testConnection: async (id) => {
    try {
      const result = await window.api.mcp.testConnection(id)
      set((state) => ({
        servers: state.servers.map((s) => (s.id === id ? { ...s, status: result.status } : s))
      }))
      return { success: result.success, error: result.error, tools: result.tools }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  refreshStatuses: async () => {
    try {
      const statuses = await window.api.mcp.getAllStatuses()
      const statusMap = new Map(statuses.map((s) => [s.serverId, s]))
      set((state) => ({
        servers: state.servers.map((s) => ({
          ...s,
          status: statusMap.get(s.id) ?? s.status
        }))
      }))
    } catch {
      // Silent fail — status refresh is best-effort
    }
  },

  loadCachedTools: async (serverId: string) => {
    try {
      const result = await window.api.mcp.getCachedTools(serverId)
      if (result.success) {
        set((state) => ({
          cachedTools: {
            ...state.cachedTools,
            [serverId]: result.tools as McpCachedTool[]
          }
        }))
      }
    } catch {
      // Silent fail — cached tools are best-effort
    }
  },

  refreshTools: async (serverId: string) => {
    try {
      const result = await window.api.mcp.refreshTools(serverId)
      if (result.success) {
        set((state) => ({
          cachedTools: {
            ...state.cachedTools,
            [serverId]: result.tools as McpCachedTool[]
          }
        }))
      }
      return { success: result.success, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  updateDisabledTools: async (serverId: string, disabledTools: string[]) => {
    try {
      const result = await window.api.mcp.updateDisabledTools(serverId, disabledTools)
      if (result.success) {
        await get().loadServers()
      }
    } catch {
      // best-effort
    }
  },

  loadLogs: async (serverId: string, limit = 50) => {
    try {
      const result = await window.api.mcp.getLogs(serverId, limit)
      if (result.success) {
        set((state) => ({
          serverLogs: {
            ...state.serverLogs,
            [serverId]: result.logs as McpLogEntry[]
          }
        }))
        return { success: true }
      }
      return { success: false, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  clearLogs: async (serverId: string) => {
    try {
      const result = await window.api.mcp.clearLogs(serverId)
      if (result.success) {
        set((state) => ({
          serverLogs: {
            ...state.serverLogs,
            [serverId]: []
          }
        }))
      }
      return { success: result.success, error: result.error }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  listRecipes: async () => {
    try {
      const result = await window.api.mcp.listRecipes()
      if (!result.success) {
        return {
          success: false,
          recipes: [],
          error: result.error ?? 'Failed to load MCP recipes'
        }
      }
      return {
        success: true,
        recipes: result.recipes as McpRecipeCatalogEntry[]
      }
    } catch (err: unknown) {
      return {
        success: false,
        recipes: [],
        error: err instanceof Error ? err.message : String(err)
      }
    }
  },

  setupFromRecipe: async (params) => {
    try {
      const result = await window.api.mcp.setupFromRecipe(params)
      if (result.success) {
        await get().loadServers()
        await get().loadCachedTools(result.serverId)
      }
      return result as McpSetupFromRecipeResult
    } catch (err: unknown) {
      return {
        success: false,
        recipe: params.recipeId,
        serverId: params.recipeId,
        created: false,
        updated: false,
        corrections: [],
        toolsDiscovered: 0,
        disabledTools: [],
        preferredTools: [],
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }
}))
