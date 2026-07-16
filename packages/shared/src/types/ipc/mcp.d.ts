export interface McpIpc {
  mcp: {
    listServers: () => Promise<{
      success: boolean
      servers: Array<{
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
      }>
      error?: string
    }>
    getServer: (id: string) => Promise<{ success: boolean; server?: unknown; error?: string }>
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
    }) => Promise<{ success: boolean; server?: unknown; error?: string }>
    updateServer: (params: {
      id: string
      name?: string
      description?: string
      transport?: 'http' | 'stdio' | 'sse' | 'internal'
      url?: string
      command?: string
      args?: string[]
      cwd?: string
      headers?: Record<string, string>
      env?: Record<string, string>
      allowedTools?: string[]
      disabledTools?: string[]
      timeoutMs?: number
    }) => Promise<{ success: boolean; server?: unknown; error?: string }>
    removeServer: (id: string) => Promise<{ success: boolean; error?: string }>
    setEnabled: (id: string, enabled: boolean) => Promise<{ success: boolean; error?: string }>
    testConnection: (id: string) => Promise<{
      success: boolean
      status: {
        serverId: string
        state: 'idle' | 'connecting' | 'connected' | 'error'
        connected: boolean
        lastError: string | null
        toolCount: number | null
        lastCheckedAt: string | null
      }
      tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    discoverTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    getStatus: (id: string) => Promise<{
      serverId: string
      state: 'idle' | 'connecting' | 'connected' | 'error'
      connected: boolean
      lastError: string | null
      toolCount: number | null
      lastCheckedAt: string | null
    }>
    getAllStatuses: () => Promise<
      Array<{
        serverId: string
        state: 'idle' | 'connecting' | 'connected' | 'error'
        connected: boolean
        lastError: string | null
        toolCount: number | null
        lastCheckedAt: string | null
      }>
    >
    getCachedTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    refreshTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    getLogs: (
      serverId: string,
      limit?: number
    ) => Promise<{
      success: boolean
      logs: Array<{
        id: string
        serverId: string
        level: 'info' | 'warn' | 'error'
        message: string
        metadata?: Record<string, unknown>
        createdAt: string
      }>
      error?: string
    }>
    clearLogs: (serverId: string) => Promise<{ success: boolean; cleared?: number; error?: string }>
    updateDisabledTools: (
      id: string,
      disabledTools: string[]
    ) => Promise<{
      success: boolean
      error?: string
    }>
    getApiKeyStatus: (serverId: string) => Promise<{
      success: boolean
      configured: boolean
      masked: string | null
      error?: string
    }>
    setApiKey: (
      serverId: string,
      apiKey: string
    ) => Promise<{
      success: boolean
      configured: boolean
      masked: string | null
      error?: string
    }>
    listRecipes: () => Promise<{
      success: boolean
      recipes: Array<{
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
      }>
      error?: string
    }>
    setupFromRecipe: (params: { recipeId: string; apiKey: string; force?: boolean }) => Promise<{
      success: boolean
      recipe: string
      serverId: string
      created: boolean
      updated: boolean
      corrections: string[]
      testConnection?: {
        success: boolean
        status: {
          serverId: string
          state: 'idle' | 'connecting' | 'connected' | 'error'
          connected: boolean
          lastError: string | null
          toolCount: number | null
          lastCheckedAt: string | null
        }
        tools?: Array<{ name: string; description?: string }>
        error?: string
      }
      toolsDiscovered: number
      disabledTools: string[]
      preferredTools: string[]
      error?: string
    }>
  }
}
