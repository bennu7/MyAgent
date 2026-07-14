import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockApi = {
  mcp: {
    listServers: vi.fn(),
    getServer: vi.fn(),
    addServer: vi.fn(),
    updateServer: vi.fn(),
    removeServer: vi.fn(),
    setEnabled: vi.fn(),
    testConnection: vi.fn(),
    discoverTools: vi.fn(),
    getStatus: vi.fn(),
    getAllStatuses: vi.fn(),
    getCachedTools: vi.fn(),
    refreshTools: vi.fn(),
    updateDisabledTools: vi.fn(),
    getLogs: vi.fn(),
    clearLogs: vi.fn()
  }
}

import { useMcpStore } from '../mcp-store'

function baseServer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'c7',
    name: 'Context7',
    enabled: true,
    transport: 'http' as const,
    timeoutMs: 30000,
    sortOrder: 0,
    isBuiltin: true,
    createdAt: 'now',
    updatedAt: 'now',
    status: null,
    ...overrides
  }
}

beforeEach(() => {
  ;(globalThis as unknown as { window: unknown }).window = { api: mockApi }
  vi.clearAllMocks()
  useMcpStore.setState({ servers: [], loading: false, error: null, serverLogs: {} })
})

describe('useMcpStore (P1 renderer store)', () => {
  it('loadServers populates servers on success', async () => {
    mockApi.mcp.listServers.mockResolvedValue({
      success: true,
      servers: [baseServer()]
    })
    await useMcpStore.getState().loadServers()
    const servers = useMcpStore.getState().servers
    expect(servers).toHaveLength(1)
    expect(servers[0].id).toBe('c7')
    expect(useMcpStore.getState().loading).toBe(false)
  })

  it('loadServers records error on failure', async () => {
    mockApi.mcp.listServers.mockResolvedValue({ success: false, error: 'db down', servers: [] })
    await useMcpStore.getState().loadServers()
    expect(useMcpStore.getState().error).toBe('db down')
  })

  it('toggleEnabled updates server state via api', async () => {
    useMcpStore.setState({ servers: [baseServer()] })
    mockApi.mcp.setEnabled.mockResolvedValue({ success: true })
    await useMcpStore.getState().toggleEnabled('c7', false)
    expect(mockApi.mcp.setEnabled).toHaveBeenCalledWith('c7', false)
    expect(useMcpStore.getState().servers[0].enabled).toBe(false)
    expect(useMcpStore.getState().servers[0].status).toBeNull()
  })

  it('testConnection updates status in store', async () => {
    useMcpStore.setState({ servers: [baseServer()] })
    const status = {
      serverId: 'c7',
      state: 'connected' as const,
      connected: true,
      lastError: null,
      toolCount: 2,
      lastCheckedAt: 'now'
    }
    mockApi.mcp.testConnection.mockResolvedValue({ success: true, status, tools: [] })
    const result = await useMcpStore.getState().testConnection('c7')
    expect(result.success).toBe(true)
    expect(useMcpStore.getState().servers[0].status?.toolCount).toBe(2)
  })

  it('addServer calls api then reloads', async () => {
    mockApi.mcp.addServer.mockResolvedValue({ success: true, server: { id: 'new' } })
    mockApi.mcp.listServers.mockResolvedValue({ success: true, servers: [] })
    const result = await useMcpStore
      .getState()
      .addServer({ id: 'new', name: 'New', transport: 'http' })
    expect(result.success).toBe(true)
    expect(mockApi.mcp.addServer).toHaveBeenCalled()
    expect(mockApi.mcp.listServers).toHaveBeenCalled()
  })

  it('addServer propagates error without reload', async () => {
    mockApi.mcp.addServer.mockResolvedValue({ success: false, error: 'bad' })
    const result = await useMcpStore
      .getState()
      .addServer({ id: 'new', name: 'New', transport: 'http' })
    expect(result.success).toBe(false)
    expect(result.error).toBe('bad')
    expect(mockApi.mcp.listServers).not.toHaveBeenCalled()
  })

  it('removeServer calls api then reloads', async () => {
    mockApi.mcp.removeServer.mockResolvedValue({ success: true })
    mockApi.mcp.listServers.mockResolvedValue({ success: true, servers: [] })
    const result = await useMcpStore.getState().removeServer('x')
    expect(result.success).toBe(true)
    expect(mockApi.mcp.removeServer).toHaveBeenCalledWith('x')
    expect(mockApi.mcp.listServers).toHaveBeenCalled()
  })

  it('updateServer calls api then reloads', async () => {
    mockApi.mcp.updateServer.mockResolvedValue({ success: true, server: {} })
    mockApi.mcp.listServers.mockResolvedValue({ success: true, servers: [] })
    const result = await useMcpStore.getState().updateServer('x', { name: 'X' })
    expect(result.success).toBe(true)
    expect(mockApi.mcp.updateServer).toHaveBeenCalledWith({ id: 'x', name: 'X' })
  })

  it('loadLogs stores chronological-ready log entries', async () => {
    mockApi.mcp.getLogs.mockResolvedValue({
      success: true,
      logs: [
        {
          id: '1',
          serverId: 'c7',
          level: 'info',
          message: 'Connected',
          createdAt: '2026-07-13T10:00:00.000Z'
        }
      ]
    })
    const result = await useMcpStore.getState().loadLogs('c7')
    expect(result.success).toBe(true)
    expect(mockApi.mcp.getLogs).toHaveBeenCalledWith('c7', 50)
    expect(useMcpStore.getState().serverLogs.c7).toHaveLength(1)
  })

  it('clearLogs empties cached logs for server', async () => {
    useMcpStore.setState({
      serverLogs: {
        c7: [
          {
            id: '1',
            serverId: 'c7',
            level: 'error',
            message: 'failed',
            createdAt: 'now'
          }
        ]
      }
    })
    mockApi.mcp.clearLogs.mockResolvedValue({ success: true, cleared: 1 })
    const result = await useMcpStore.getState().clearLogs('c7')
    expect(result.success).toBe(true)
    expect(useMcpStore.getState().serverLogs.c7).toEqual([])
  })
})
