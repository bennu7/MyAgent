import { getApiKey } from '../../safe-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerWebTools, __testing } from '../web-tools'
import { toolRegistry } from '../tool-registry'

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn()
}))

describe('web tools', () => {
  beforeEach(() => {
    __testing.resetCaches()
    vi.clearAllMocks()
    vi.mocked(getApiKey).mockReset()
    vi.mocked(getApiKey).mockReturnValue(null)
    registerWebTools()
  })

  it('parses DuckDuckGo lite results and filters by domain', () => {
    const html = `
      <html><body>
        <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.z.ai%2Fguides%2Fllm%2Fglm-5.1">GLM-5.1 Docs</a>
        <td class="result-snippet">Official overview</td>
        <a class="result-link" href="https://example.com/post">Other Result</a>
        <td class="result-snippet">Ignore me</td>
      </body></html>
    `

    const results = __testing.parseSearchResultsFromDuckDuckGoLiteHtml(html, ['docs.z.ai'])
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      title: 'GLM-5.1 Docs',
      url: 'https://docs.z.ai/guides/llm/glm-5.1',
      snippet: 'Official overview',
      source: 'duckduckgo-lite'
    })
  })

  it('runs webResearch once and serves repeated requests from cache', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          `
            <html><body>
              <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.z.ai%2Fguides%2Fllm%2Fglm-5.1">GLM-5.1 Docs</a>
              <td class="result-snippet">Official overview</td>
              <a class="result-link" href="https://z.ai/blog/glm-5.1">GLM-5.1 Blog</a>
              <td class="result-snippet">Launch notes</td>
            </body></html>
          `,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      )
      .mockResolvedValueOnce(
        new Response('<html><body><main>Context window 200K tokens</main></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' }
        })
      )
      .mockResolvedValueOnce(
        new Response('<html><body><main>Maximum output 128K tokens</main></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const first = await toolRegistry.execute(
      'webResearch',
      { query: 'glm-5.1 context window', includeDomains: ['docs.z.ai', 'z.ai'] },
      {}
    )
    const second = await toolRegistry.execute(
      'webResearch',
      { query: 'glm-5.1 context window', includeDomains: ['z.ai', 'docs.z.ai'] },
      {}
    )

    expect(first.error).toBeUndefined()
    expect(first.searchProvider).toBe('duckduckgo-lite')
    expect(Array.isArray(first.sources)).toBe(true)
    expect(first.sources as unknown[]).toHaveLength(2)
    expect(
      (first.sources as Array<{ facts?: { contextWindow?: string } }>)[0]?.facts?.contextWindow
    ).toBe('200K tokens')
    expect(second.cached).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('uses Exa search content as the primary research source when configured', async () => {
    vi.mocked(getApiKey).mockReturnValue('exa-key')

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              title: 'GLM-5.1 Overview',
              url: 'https://docs.z.ai/guides/llm/glm-5.1',
              text: 'Max Context Window (Context Length) 200K tokens. Maximum Output Tokens 128K tokens.',
              highlights: ['Max Context Window (Context Length) 200K tokens.']
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }
      )
    )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      {
        query: 'GLM-5.1 official documentation context window',
        includeDomains: ['docs.z.ai']
      },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.searchProvider).toBe('exa')
    expect(Array.isArray(result.sources)).toBe(true)
    expect(
      (result.sources as Array<{ facts?: { contextWindow?: string } }>)[0]?.facts?.contextWindow
    ).toBe('200K tokens')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to DuckDuckGo and direct fetch when Exa is unavailable', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockRejectedValueOnce(new Error('fetch failed'))
      .mockResolvedValueOnce(
        new Response(
          `
            <html><body>
              <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.z.ai%2Fguides%2Fllm%2Fglm-5.1">GLM-5.1 Docs</a>
              <td class="result-snippet">Max Context Window (Context Length) 200K tokens</td>
            </body></html>
          `,
          {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' }
          }
        )
      )
      .mockResolvedValueOnce(
        new Response('Max Context Window (Context Length) 200K tokens', {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      {
        query: 'GLM-5.1 context window',
        includeDomains: ['docs.z.ai']
      },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.searchProvider).toBe('duckduckgo-lite')
    expect(Array.isArray(result.sources)).toBe(true)
    expect((result.sources as Array<{ finalUrl: string }>).length).toBeGreaterThan(0)
    expect(
      (result.sources as Array<{ facts?: { contextWindow?: string } }>).some(
        (source) => source.facts?.contextWindow === '200K tokens'
      )
    ).toBe(true)
    expect(fetchMock.mock.calls.length).toBe(4)
  })

  it('follows redirects in webFetch and returns the final URL', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://docs.z.ai/guides/llm/glm-5.1' }
        })
      )
      .mockResolvedValueOnce(
        new Response('<html><body><main>Context length 200K tokens.</main></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webFetch',
      { url: 'https://open.bigmodel.cn/dev/api/normal/glm-5.1', maxChars: 200 },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.finalUrl).toBe('https://docs.z.ai/guides/llm/glm-5.1')
    expect(result.content).toContain('Context length 200K tokens')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uses Exa contents for exact URL fetches when Exa is configured', async () => {
    vi.mocked(getApiKey).mockReturnValue('exa-key')

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              url: 'https://docs.z.ai/guides/llm/glm-5.1',
              title: 'GLM-5.1 Overview',
              text: 'Max Context Window (Context Length) 200K tokens',
              subpages: [
                {
                  url: 'https://docs.z.ai/guides/llm/glm-5.1/specs',
                  title: 'Specs',
                  text: 'Maximum Output Tokens 128K tokens'
                }
              ]
            }
          ],
          statuses: [{ id: 'https://docs.z.ai/guides/llm/glm-5.1', status: 'success' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }
      )
    )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webFetch',
      { url: 'https://docs.z.ai/guides/llm/glm-5.1', maxChars: 50000 },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.content).toContain('Max Context Window (Context Length) 200K tokens')
    expect(result.content).toContain('Maximum Output Tokens 128K tokens')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
