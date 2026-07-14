import { describe, expect, it, vi, beforeEach } from 'vitest'

const {
  mockGetServer,
  mockAddServer,
  mockUpdateServer,
  mockSetEnabled,
  mockSaveMcpApiKey,
  mockDisconnect,
  mockTestConnection
} = vi.hoisted(() => ({
  mockGetServer: vi.fn(),
  mockAddServer: vi.fn(),
  mockUpdateServer: vi.fn(),
  mockSetEnabled: vi.fn(),
  mockDisconnect: vi.fn(),
  mockTestConnection: vi.fn(),
  mockSaveMcpApiKey: vi.fn()
}))

vi.mock('../../services/mcp-server-service', () => ({
  mcpServerService: {
    getServer: mockGetServer,
    addServer: mockAddServer,
    updateServer: mockUpdateServer,
    setEnabled: mockSetEnabled
  }
}))

vi.mock('../mcp-api-key', () => ({
  saveMcpApiKey: mockSaveMcpApiKey
}))

vi.mock('../mcp-client-manager', () => ({
  mcpClientManager: {
    disconnect: mockDisconnect,
    testConnection: mockTestConnection
  }
}))

vi.mock('../discovery-cache', () => ({
  invalidateServerDiscoveryCache: vi.fn()
}))

import { setupMcpFromRecipe } from '../setup-from-recipe'

describe('setupMcpFromRecipe', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTestConnection.mockResolvedValue({
      success: true,
      status: { serverId: 'firecrawl', state: 'connected', connected: true },
      tools: [{ name: 'firecrawl_search' }, { name: 'firecrawl_scrape' }]
    })
  })

  it('creates a new Firecrawl server from recipe', async () => {
    mockGetServer.mockReturnValue(undefined)
    mockAddServer.mockReturnValue({ id: 'firecrawl' })

    const result = await setupMcpFromRecipe({
      recipeId: 'firecrawl',
      apiKey: 'fc-test-key-123'
    })

    expect(result.success).toBe(true)
    expect(result.created).toBe(true)
    expect(mockAddServer).toHaveBeenCalled()
    expect(mockSaveMcpApiKey).toHaveBeenCalledWith('firecrawl', 'fc-test-key-123')
    expect(result.disabledTools).toContain('firecrawl_agent')
    expect(result.toolsDiscovered).toBe(2)
  })

  it('updates drifted Firecrawl config when server already exists', async () => {
    mockGetServer.mockReturnValue({
      id: 'firecrawl',
      enabled: true,
      transport: 'sse',
      url: 'https://mcp.firecrawl.dev/fc-bad/sse',
      name: 'Firecrawl',
      description: 'old',
      disabledTools: []
    })
    mockUpdateServer.mockReturnValue({ id: 'firecrawl' })

    const result = await setupMcpFromRecipe({
      recipeId: 'firecrawl',
      apiKey: 'fc-test-key-456'
    })

    expect(result.updated).toBe(true)
    expect(mockUpdateServer).toHaveBeenCalled()
    expect(result.corrections.some((line) => line.includes('recipe'))).toBe(true)
  })

  it('rejects unknown recipes', async () => {
    const result = await setupMcpFromRecipe({
      recipeId: 'unknown',
      apiKey: 'fc-test'
    })

    expect(result.success).toBe(false)
    expect(result.error).toMatch(/Unknown MCP recipe/)
  })
})
