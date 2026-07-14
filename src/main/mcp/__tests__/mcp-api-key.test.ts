import { describe, expect, it, vi, beforeEach } from 'vitest'

const { mockGetServer, mockUpdateServer, mockGetApiKey, mockSaveApiKey } = vi.hoisted(() => ({
  mockGetServer: vi.fn(),
  mockUpdateServer: vi.fn(),
  mockGetApiKey: vi.fn(),
  mockSaveApiKey: vi.fn()
}))

vi.mock('../../services/mcp-server-service', () => ({
  mcpServerService: {
    getServer: mockGetServer,
    updateServer: mockUpdateServer
  }
}))

vi.mock('../../safe-storage', () => ({
  getApiKey: mockGetApiKey,
  saveApiKey: mockSaveApiKey
}))

import {
  getMcpApiKeyStatus,
  maskMcpApiKey,
  migratePlaintextMcpApiKey,
  saveMcpApiKey
} from '../mcp-api-key'

describe('mcp-api-key', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('masks API keys for display', () => {
    expect(maskMcpApiKey('fc-abcdefghijklmnop')).toMatch(/^fc-abcde•+mnop$/)
  })

  it('migrates plaintext Firecrawl Authorization headers to safe storage', () => {
    mockGetServer.mockReturnValue({
      id: 'firecrawl',
      headers: { Authorization: 'Bearer fc-plaintext-key' }
    })

    const migrated = migratePlaintextMcpApiKey('firecrawl')

    expect(migrated).toBe(true)
    expect(mockSaveApiKey).toHaveBeenCalledWith('fc-plaintext-key', 'firecrawl-api-key')
    expect(mockUpdateServer).toHaveBeenCalledWith('firecrawl', {
      headers: { Authorization: 'Bearer $FIRECRAWL_API_KEY' }
    })
  })

  it('reports configured status from safe storage', () => {
    mockGetServer.mockReturnValue({
      id: 'firecrawl',
      headers: { Authorization: 'Bearer $FIRECRAWL_API_KEY' }
    })
    mockGetApiKey.mockReturnValue('fc-configured-key')

    const status = getMcpApiKeyStatus('firecrawl')

    expect(status.configured).toBe(true)
    expect(status.masked).toBe(maskMcpApiKey('fc-configured-key'))
  })

  it('saves managed MCP API keys to safe storage with header refs', () => {
    saveMcpApiKey('firecrawl', 'fc-new-key-123')

    expect(mockSaveApiKey).toHaveBeenCalledWith('fc-new-key-123', 'firecrawl-api-key')
    expect(mockUpdateServer).toHaveBeenCalledWith('firecrawl', {
      headers: { Authorization: 'Bearer $FIRECRAWL_API_KEY' }
    })
  })
})
