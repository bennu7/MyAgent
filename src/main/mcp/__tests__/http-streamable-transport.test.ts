import { describe, it, expect, vi, beforeEach } from 'vitest'
import { HttpStreamableTransport, parseMcpResponse } from '../transports/http-streamable-transport'

describe('parseMcpResponse', () => {
  it('parses SSE data lines', () => {
    const raw = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } })}\n\n`
    expect(parseMcpResponse(raw)).toEqual({ ok: true })
  })

  it('parses plain JSON', () => {
    expect(parseMcpResponse(JSON.stringify({ result: { tools: [] } }))).toEqual({ tools: [] })
  })

  it('throws on MCP error payload', () => {
    expect(() => parseMcpResponse(JSON.stringify({ error: { message: 'nope' } }))).toThrow(/nope/)
  })
})

describe('HttpStreamableTransport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('listTools runs initialize then tools/list', async () => {
    const sessionId = 'sess-1'
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { method: string }
      if (body.method === 'initialize') {
        return {
          ok: true,
          headers: { get: (n: string) => (n === 'mcp-session-id' ? sessionId : null) },
          text: async () => JSON.stringify({ result: {} })
        }
      }
      if (body.method === 'tools/list') {
        return {
          ok: true,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              result: {
                tools: [{ name: 'resolve-library-id', description: 'Resolve lib' }]
              }
            })
        }
      }
      return { ok: false, status: 500, headers: { get: () => null }, text: async () => 'err' }
    })
    global.fetch = fetchMock

    const transport = new HttpStreamableTransport({
      url: 'https://mcp.example.com/mcp',
      headers: { CONTEXT7_API_KEY: 'k' }
    })

    const tools = await transport.listTools()
    expect(tools).toEqual([{ name: 'resolve-library-id', description: 'Resolve lib' }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const callBody = JSON.parse(fetchMock.mock.calls[1][1].body as string)
    expect(callBody.method).toBe('tools/list')
    expect(fetchMock.mock.calls[1][1].headers['MCP-Session-Id']).toBe(sessionId)
  })

  it('listTools works on stateless servers without mcp-session-id', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { method: string }
      if (body.method === 'initialize') {
        return {
          ok: true,
          headers: { get: () => null },
          text: async () =>
            `event: message\ndata: ${JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: { protocolVersion: '2024-11-05', capabilities: {} }
            })}\n\n`
        }
      }
      if (body.method === 'tools/list') {
        expect(init.headers).not.toHaveProperty('MCP-Session-Id')
        return {
          ok: true,
          headers: { get: () => null },
          text: async () =>
            JSON.stringify({
              result: {
                tools: [{ name: 'firecrawl_scrape', description: 'Scrape a URL' }]
              }
            })
        }
      }
      return { ok: false, status: 500, headers: { get: () => null }, text: async () => 'err' }
    })
    global.fetch = fetchMock

    const transport = new HttpStreamableTransport({
      url: 'https://mcp.firecrawl.dev/v2/mcp',
      headers: { Authorization: 'Bearer test' }
    })

    const tools = await transport.listTools()
    expect(tools).toEqual([{ name: 'firecrawl_scrape', description: 'Scrape a URL' }])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('callTool uses per-call session', async () => {
    let initCount = 0
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as { method: string }
      if (body.method === 'initialize') {
        initCount += 1
        return {
          ok: true,
          headers: { get: (n: string) => (n === 'mcp-session-id' ? `s${initCount}` : null) },
          text: async () => '{}'
        }
      }
      return {
        ok: true,
        headers: { get: () => null },
        text: async () => JSON.stringify({ result: { content: 'ok' } })
      }
    })
    global.fetch = fetchMock

    const transport = new HttpStreamableTransport({
      url: 'https://mcp.example.com/mcp',
      perCallSession: true
    })

    await transport.callTool('query-docs', { libraryId: '/x', query: 'y' })
    await transport.callTool('query-docs', { libraryId: '/x', query: 'z' })

    // 2 calls × (initialize + tools/call) = 4
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(initCount).toBe(2)
  })
})
