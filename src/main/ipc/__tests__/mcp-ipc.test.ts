import { describe, it, expect, vi, beforeEach } from 'vitest'

// Shared DB mock functions — used by mcpServerService (which reads/writes via better-sqlite3)
const mockGet = vi.fn()
const mockAll = vi.fn()
const mockRun = vi.fn()

// Handler capture — electron's ipcMain.handle stores handlers here for test inspection
const handlers: Record<string, (...args: unknown[]) => unknown> = {}

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
      handlers[channel] = handler
    }
  },
  safeStorage: {
    isEncryptionAvailable: vi.fn().mockReturnValue(true),
    encryptString: vi.fn().mockReturnValue(Buffer.from('encrypted')),
    decryptString: vi.fn().mockReturnValue('decrypted')
  },
  app: {
    on: vi.fn(),
    getPath: vi.fn().mockReturnValue('/mock/path'),
    getAppPath: vi.fn().mockReturnValue('/mock/app-path'),
    whenReady: vi.fn().mockResolvedValue(true)
  },
  BrowserWindow: { getAllWindows: vi.fn().mockReturnValue([]) }
}))

vi.mock('better-sqlite3', () => ({
  default: class {
    prepare() {
      return { get: mockGet, all: mockAll, run: mockRun }
    }
    pragma(): void {
      // mock sqlite pragma
    }
  }
}))

const CONNECTED_STATUS = {
  serverId: 'c7',
  state: 'connected' as const,
  connected: true,
  lastError: null,
  toolCount: 2,
  lastCheckedAt: 'now'
}

describe('mcp:list-servers', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('merges server configs with runtime statuses', async () => {
    // Real mcpServerService.listServers() reads from DB via mockAll
    mockAll.mockReturnValue([
      {
        id: 'c7',
        name: 'Context7',
        description: null,
        enabled: 1,
        transport: 'http',
        url: 'https://example.com/mcp',
        command: null,
        args: null,
        cwd: null,
        headers: null,
        env: null,
        allowed_tools: null,
        disabled_tools: null,
        timeout_ms: 30000,
        sort_order: 0,
        is_builtin: 1,
        created_at: 'now',
        updated_at: 'now'
      }
    ])
    // Stub mcpClientManager.getAllStatuses via prototype mutation
    const cmMod = await import('../../mcp/mcp-client-manager')
    const orig = cmMod.mcpClientManager.getAllStatuses
    cmMod.mcpClientManager.getAllStatuses = vi.fn().mockReturnValue([CONNECTED_STATUS])

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:list-servers'](null)) as {
      success: boolean
      servers: Array<{ status: typeof CONNECTED_STATUS | null }>
    }
    expect(result.success).toBe(true)
    expect(result.servers[0].status?.toolCount).toBe(2)

    cmMod.mcpClientManager.getAllStatuses = orig
  })

  it('returns error on exception', async () => {
    mockAll.mockImplementation(() => {
      throw new Error('boom')
    })
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:list-servers'](null)) as {
      success: boolean
      error: string
    }
    expect(result.success).toBe(false)
    expect(result.error).toBe('boom')
  })
})

describe('mcp:add-server', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('delegates to service with params', async () => {
    // addServer does: existence check (get) → max_sort query (get) → insert (run) → readback (get)
    mockGet.mockReturnValueOnce(undefined) // existence check — server doesn't exist
    mockGet.mockReturnValueOnce({ max_sort: 0 }) // nextSortOrder
    mockGet.mockReturnValueOnce(
      // readback after insert
      {
        id: 'new',
        name: 'New',
        description: null,
        enabled: 1,
        transport: 'http',
        url: 'https://new.com/mcp',
        command: null,
        args: null,
        cwd: null,
        headers: null,
        env: null,
        allowed_tools: null,
        disabled_tools: null,
        timeout_ms: 30000,
        sort_order: 1,
        is_builtin: 0,
        created_at: 'now',
        updated_at: 'now'
      }
    )
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:add-server'](null, {
      id: 'new',
      name: 'New',
      transport: 'http',
      url: 'https://new.com/mcp'
    })) as { success: boolean; server: { id: string } }
    expect(result.success).toBe(true)
    expect(result.server.id).toBe('new')
    expect(mockRun).toHaveBeenCalled()
  })

  it('validates required fields', async () => {
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:add-server'](null, {
      name: 'No Id'
    } as never)) as { success: boolean; error: string }
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Missing required/)
  })

  it('returns error when service throws', async () => {
    // Make existence check return a row → addServer throws "already exists"
    mockGet.mockReturnValueOnce({
      id: 'dup',
      name: 'Dup Server',
      enabled: 1,
      transport: 'http',
      url: null,
      command: null,
      args: null,
      cwd: null,
      headers: null,
      env: null,
      allowed_tools: null,
      disabled_tools: null,
      timeout_ms: 30000,
      sort_order: 0,
      is_builtin: 0,
      created_at: 'now',
      updated_at: 'now'
    })
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:add-server'](null, {
      id: 'dup',
      name: 'Dup',
      transport: 'http'
    })) as { success: boolean; error: string }
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/already exists/)
  })
})

describe('mcp:update-server', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('delegates to service and disconnects', async () => {
    // updateServer does: getServer (get) → update (run) → getServer (get)
    mockGet.mockReturnValueOnce(
      // existence check
      {
        id: 'x',
        name: 'X',
        description: null,
        enabled: 1,
        transport: 'http',
        url: null,
        command: null,
        args: null,
        cwd: null,
        headers: null,
        env: null,
        allowed_tools: null,
        disabled_tools: null,
        timeout_ms: 30000,
        sort_order: 0,
        is_builtin: 0,
        created_at: 'now',
        updated_at: 'now'
      }
    )
    mockGet.mockReturnValueOnce(
      // readback
      {
        id: 'x',
        name: 'Updated',
        description: null,
        enabled: 1,
        transport: 'http',
        url: null,
        command: null,
        args: null,
        cwd: null,
        headers: null,
        env: null,
        allowed_tools: null,
        disabled_tools: null,
        timeout_ms: 30000,
        sort_order: 0,
        is_builtin: 0,
        created_at: 'now',
        updated_at: 'now'
      }
    )
    // Stub disconnect on the real manager instance
    const cmMod = await import('../../mcp/mcp-client-manager')
    const origDisconnect = cmMod.mcpClientManager.disconnect
    cmMod.mcpClientManager.disconnect = vi.fn().mockResolvedValue(undefined)

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:update-server'](null, {
      id: 'x',
      name: 'Updated'
    })) as { success: boolean }
    expect(result.success).toBe(true)
    expect(cmMod.mcpClientManager.disconnect).toHaveBeenCalledWith('x')

    cmMod.mcpClientManager.disconnect = origDisconnect
  })

  it('returns error when server missing', async () => {
    // getServer returns undefined → updateServer returns null
    mockGet.mockReturnValue(undefined)
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:update-server'](null, {
      id: 'nope'
    })) as { success: boolean; error: string }
    expect(result.success).toBe(false)
    expect(result.error).toBe('Server not found')
  })
})

describe('mcp:remove-server', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('disconnects then removes', async () => {
    // getServer returns row → removeServer proceeds
    mockGet.mockReturnValueOnce({
      id: 'x',
      name: 'X',
      description: null,
      enabled: 1,
      transport: 'http',
      url: null,
      command: null,
      args: null,
      cwd: null,
      headers: null,
      env: null,
      allowed_tools: null,
      disabled_tools: null,
      timeout_ms: 30000,
      sort_order: 0,
      is_builtin: 0,
      created_at: 'now',
      updated_at: 'now'
    })
    const cmMod = await import('../../mcp/mcp-client-manager')
    const origDisconnect = cmMod.mcpClientManager.disconnect
    cmMod.mcpClientManager.disconnect = vi.fn().mockResolvedValue(undefined)

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:remove-server'](null, {
      id: 'x'
    })) as { success: boolean }
    expect(result.success).toBe(true)
    expect(cmMod.mcpClientManager.disconnect).toHaveBeenCalledWith('x')

    cmMod.mcpClientManager.disconnect = origDisconnect
  })
})

describe('mcp:set-enabled', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('updates enabled flag and disconnects when disabled', async () => {
    const cmMod = await import('../../mcp/mcp-client-manager')
    const origDisconnect = cmMod.mcpClientManager.disconnect
    cmMod.mcpClientManager.disconnect = vi.fn().mockResolvedValue(undefined)

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:set-enabled'](null, {
      id: 'x',
      enabled: false
    })) as { success: boolean }
    expect(result.success).toBe(true)
    expect(cmMod.mcpClientManager.disconnect).toHaveBeenCalledWith('x')

    cmMod.mcpClientManager.disconnect = origDisconnect
  })

  it('does not disconnect when enabled', async () => {
    const cmMod = await import('../../mcp/mcp-client-manager')
    const origDisconnect = cmMod.mcpClientManager.disconnect
    cmMod.mcpClientManager.disconnect = vi.fn().mockResolvedValue(undefined)

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    await handlers['mcp:set-enabled'](null, { id: 'x', enabled: true })
    expect(cmMod.mcpClientManager.disconnect).not.toHaveBeenCalled()

    cmMod.mcpClientManager.disconnect = origDisconnect
  })
})

describe('mcp:test-connection', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('delegates to manager', async () => {
    const cmMod = await import('../../mcp/mcp-client-manager')
    const orig = cmMod.mcpClientManager.testConnection
    cmMod.mcpClientManager.testConnection = vi.fn().mockResolvedValue({
      success: true,
      status: CONNECTED_STATUS,
      tools: []
    })

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:test-connection'](null, 'c7')) as {
      success: boolean
      status: typeof CONNECTED_STATUS
    }
    expect(result.success).toBe(true)
    expect(result.status.toolCount).toBe(2)

    cmMod.mcpClientManager.testConnection = orig
  })
})

describe('mcp:discover-tools', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('delegates to manager', async () => {
    const cmMod = await import('../../mcp/mcp-client-manager')
    const orig = cmMod.mcpClientManager.discoverTools
    cmMod.mcpClientManager.discoverTools = vi
      .fn()
      .mockResolvedValue([{ name: 'resolve-library-id', description: 'x' }])

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:discover-tools'](null, 'c7')) as {
      success: boolean
      tools: Array<{ name: string }>
    }
    expect(result.success).toBe(true)
    expect(result.tools).toHaveLength(1)

    cmMod.mcpClientManager.discoverTools = orig
  })
})

describe('mcp:list-recipes', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('returns catalog entries with install status', async () => {
    mockGet.mockReturnValueOnce({
      id: 'firecrawl',
      name: 'Firecrawl',
      description: 'Firecrawl hosted MCP',
      enabled: 1,
      transport: 'http',
      url: 'https://mcp.firecrawl.dev/v2/mcp',
      command: null,
      args: null,
      cwd: null,
      headers: { Authorization: 'Bearer $FIRECRAWL_API_KEY' },
      env: null,
      allowed_tools: null,
      disabled_tools: JSON.stringify(['firecrawl_agent']),
      timeout_ms: 30000,
      sort_order: 0,
      is_builtin: 0,
      created_at: 'now',
      updated_at: 'now'
    })

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:list-recipes'](null)) as {
      success: boolean
      recipes: Array<{ id: string; alreadyInstalled: boolean; preferredTools: string[] }>
    }

    expect(result.success).toBe(true)
    expect(result.recipes.some((r) => r.id === 'firecrawl')).toBe(true)
    const firecrawl = result.recipes.find((r) => r.id === 'firecrawl')
    expect(firecrawl?.alreadyInstalled).toBe(true)
    expect(firecrawl?.preferredTools).toContain('firecrawl_search')
  })
})

describe('mcp:setup-from-recipe', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('delegates to setupMcpFromRecipe', async () => {
    const setupMod = await import('../../mcp/setup-from-recipe')
    const spy = vi.spyOn(setupMod, 'setupMcpFromRecipe').mockResolvedValue({
      success: true,
      recipe: 'firecrawl',
      serverId: 'firecrawl',
      created: true,
      updated: false,
      corrections: ['Registered MCP server from recipe.'],
      toolsDiscovered: 26,
      disabledTools: ['firecrawl_agent'],
      preferredTools: ['firecrawl_search']
    })

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:setup-from-recipe'](null, {
      recipeId: 'firecrawl',
      apiKey: 'fc-test-key'
    })) as { success: boolean; toolsDiscovered: number }

    expect(result.success).toBe(true)
    expect(result.toolsDiscovered).toBe(26)
    expect(spy).toHaveBeenCalledWith({
      recipeId: 'firecrawl',
      apiKey: 'fc-test-key',
      force: false
    })

    spy.mockRestore()
  })

  it('validates required fields', async () => {
    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:setup-from-recipe'](null, {
      recipeId: 'firecrawl',
      apiKey: ''
    })) as { success: boolean; error: string }
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/API key is required/)
  })
})

describe('mcp:get-status', () => {
  beforeEach(() => {
    for (const k of Object.keys(handlers)) delete handlers[k]
    vi.clearAllMocks()
    mockAll.mockReturnValue([])
    mockGet.mockReturnValue(undefined)
    mockRun.mockReturnValue({ changes: 1 })
  })

  it('returns manager status', async () => {
    const cmMod = await import('../../mcp/mcp-client-manager')
    const orig = cmMod.mcpClientManager.getStatus
    cmMod.mcpClientManager.getStatus = vi.fn().mockReturnValue(CONNECTED_STATUS)

    const register = (await import('../mcp-ipc')).registerMcpIpcHandlers
    register()
    const result = (await handlers['mcp:get-status'](null, 'c7')) as typeof CONNECTED_STATUS
    expect(result.serverId).toBe('c7')

    cmMod.mcpClientManager.getStatus = orig
  })
})
