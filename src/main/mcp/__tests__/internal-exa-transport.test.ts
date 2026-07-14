import { describe, it, expect, vi, beforeEach } from 'vitest'
import { InternalExaTransport } from '../transports/internal-exa-transport'

vi.mock('../../tools/web/search/search-exa', () => ({
  runExaSearch: vi.fn().mockResolvedValue(
    JSON.stringify({
      results: [
        {
          title: 'Example Docs',
          url: 'https://example.com/docs',
          text: 'Hello world content',
          highlights: ['Hello world']
        }
      ]
    })
  ),
  parseSearchResultsFromExaJson: vi.fn().mockReturnValue([
    {
      title: 'Example Docs',
      url: 'https://example.com/docs',
      snippet: 'Hello world',
      source: 'exa',
      text: 'Hello world content',
      highlights: ['Hello world']
    }
  ])
}))

vi.mock('../../tools/web/search/search-common', () => ({
  getExaApiKey: vi.fn().mockReturnValue('test-key'),
  SEARCH_RESULT_POOL: 10,
  SEARCH_TIMEOUT_MS: 6000
}))

vi.mock('../../tools/web/web-fetch', () => ({
  fetchReadableUrl: vi.fn().mockResolvedValue({
    value: {
      url: 'https://example.com',
      finalUrl: 'https://example.com/',
      title: 'Example',
      content: 'Page body',
      truncated: false,
      fetchedAt: '2026-01-01T00:00:00.000Z',
      contentType: 'text/html'
    },
    cached: false
  })
}))

describe('InternalExaTransport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists search and fetch tools', async () => {
    const transport = new InternalExaTransport()
    await transport.connect()
    const tools = await transport.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['fetch', 'search'])
  })

  it('search returns structured results', async () => {
    const transport = new InternalExaTransport()
    const result = (await transport.callTool('search', { query: 'typescript' })) as {
      success: boolean
      resultCount: number
      results: unknown[]
    }
    expect(result.success).toBe(true)
    expect(result.resultCount).toBe(1)
    expect(result.results).toHaveLength(1)
  })

  it('fetch returns readable content', async () => {
    const transport = new InternalExaTransport()
    const result = (await transport.callTool('fetch', {
      url: 'https://example.com'
    })) as { success: boolean; content: string }
    expect(result.success).toBe(true)
    expect(result.content).toBe('Page body')
  })

  it('rejects unknown tools', async () => {
    const transport = new InternalExaTransport()
    await expect(transport.callTool('nope', {})).rejects.toThrow(/Unknown Exa MCP tool/)
  })
})
