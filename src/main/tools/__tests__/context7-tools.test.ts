import { describe, it, expect, vi, beforeEach } from 'vitest'
import { registerContext7Tools } from '../context7-tools'
import { toolRegistry } from '../tool-registry'
import { getApiKey } from '../../safe-storage'

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn()
}))

vi.mock('../../services/mcp-server-service', () => ({
  mcpServerService: {
    isContext7Enabled: vi.fn().mockReturnValue(true),
    getServer: vi.fn().mockReturnValue({
      id: 'context7',
      name: 'Context7',
      enabled: true,
      transport: 'http',
      url: 'https://mcp.context7.com/mcp',
      headers: { CONTEXT7_API_KEY: '$CONTEXT7_API_KEY' },
      timeoutMs: 30000,
      sortOrder: 0,
      isBuiltin: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }),
    isEnabled: vi.fn().mockReturnValue(true)
  }
}))

/**
 * Build a mock fetch that simulates Context7's two-step Streamable HTTP flow:
 *   1. POST initialize  → 200 with mcp-session-id header
 *   2. POST tools/call  → 200 with SSE/JSON body
 */
function makeContext7FetchMock(toolResult: unknown) {
  const sessionId = 'mock-session-id-abc123'

  return vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string) as { method: string }

    if (body.method === 'initialize') {
      return {
        ok: true,
        headers: {
          get: (name: string) => (name === 'mcp-session-id' ? sessionId : null)
        },
        text: async () =>
          `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2024-11-05' } })}\n\n`
      }
    }

    if (body.method === 'tools/call') {
      return {
        ok: true,
        headers: { get: () => null },
        text: async () =>
          `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 2, result: toolResult })}\n\n`
      }
    }

    return { ok: false, status: 400, headers: { get: () => null }, text: async () => 'Bad Request' }
  })
}

describe('Context7 Tools', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getApiKey).mockReturnValue('mock-api-key')
    registerContext7Tools()
  })

  it('should perform two-step flow: initialize then tools/call for context7_resolve_library_id', async () => {
    const mockResult = {
      content: [{ type: 'text', text: 'Available Libraries:\n- /vercel/next.js (Next.js)' }]
    }

    const fetchMock = makeContext7FetchMock(mockResult)
    global.fetch = fetchMock

    const result = await toolRegistry.execute(
      'context7_resolve_library_id',
      { libraryName: 'Next.js', query: 'Routing setup' },
      {}
    )

    // Must call fetch exactly TWICE: initialize + tools/call
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const [initUrl, initInit] = fetchMock.mock.calls[0]
    const [callUrl, callInit] = fetchMock.mock.calls[1]

    expect(initUrl).toBe('https://mcp.context7.com/mcp')
    expect(callUrl).toBe('https://mcp.context7.com/mcp')

    const initBody = JSON.parse(initInit.body as string)
    expect(initBody.method).toBe('initialize')
    expect(initBody.params.protocolVersion).toBe('2024-11-05')
    expect(initInit.headers).toHaveProperty('CONTEXT7_API_KEY', 'mock-api-key')

    const callBody = JSON.parse(callInit.body as string)
    expect(callBody.method).toBe('tools/call')
    expect(callBody.params.name).toBe('resolve-library-id')
    expect(callBody.params.arguments).toEqual({ libraryName: 'Next.js', query: 'Routing setup' })
    expect(callInit.headers).toHaveProperty('MCP-Session-Id', 'mock-session-id-abc123')
    expect(callInit.headers).toHaveProperty('CONTEXT7_API_KEY', 'mock-api-key')

    expect(result).toEqual({ success: true, result: mockResult })
  })

  it('should perform two-step flow for context7_query_docs', async () => {
    const mockResult = {
      content: [{ type: 'text', text: 'App Router docs...' }]
    }

    const fetchMock = makeContext7FetchMock(mockResult)
    global.fetch = fetchMock

    const result = await toolRegistry.execute(
      'context7_query_docs',
      { libraryId: '/vercel/next.js', query: 'App Router setup' },
      {}
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)

    const [, callInit] = fetchMock.mock.calls[1]
    const callBody = JSON.parse(callInit.body as string)
    expect(callBody.method).toBe('tools/call')
    expect(callBody.params.name).toBe('query-docs')
    expect(callBody.params.arguments).toEqual({
      libraryId: '/vercel/next.js',
      query: 'App Router setup'
    })
    expect(callInit.headers).toHaveProperty('MCP-Session-Id', 'mock-session-id-abc123')

    expect(result).toEqual({ success: true, result: mockResult })
  })

  it('should work without API key — no CONTEXT7_API_KEY header', async () => {
    vi.mocked(getApiKey).mockReturnValue(null)

    const fetchMock = makeContext7FetchMock({})
    global.fetch = fetchMock

    await toolRegistry.execute(
      'context7_resolve_library_id',
      { libraryName: 'React', query: 'hooks' },
      {}
    )

    const [, initInit] = fetchMock.mock.calls[0]
    expect(initInit.headers).not.toHaveProperty('CONTEXT7_API_KEY')
  })

  it('should return error when initialize fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: { get: () => null },
      text: async () => 'Unauthorized'
    })
    global.fetch = fetchMock

    const result = await toolRegistry.execute(
      'context7_resolve_library_id',
      { libraryName: 'React', query: 'hooks' },
      {}
    )

    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining('401')
    })
  })

  it('should return error when session ID is missing from initialize response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      text: async () => 'event: message\ndata: {}\n\n'
    })
    global.fetch = fetchMock

    const result = await toolRegistry.execute(
      'context7_resolve_library_id',
      { libraryName: 'React', query: 'hooks' },
      {}
    )

    expect(result).toMatchObject({
      success: false,
      error: expect.stringContaining('session ID')
    })
  })
})
