import { getApiKey } from '../../safe-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerWebTools, __testing } from '../web-tools'
import { toolRegistry } from '../tool-registry'

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn()
}))

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue({ value: 'true' })
    })
  }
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
        <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example.com%2Fguides%2Fllm%2Fmodel-x">Model X Docs</a>
        <td class="result-snippet">Official overview</td>
        <a class="result-link" href="https://example.com/post">Other Result</a>
        <td class="result-snippet">Ignore me</td>
      </body></html>
    `

    const results = __testing.parseSearchResultsFromDuckDuckGoLiteHtml(html, ['docs.example.com'])
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      title: 'Model X Docs',
      url: 'https://docs.example.com/guides/llm/model-x',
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
            <ol class="searchCenterMiddle">
              <li>
                <div class="dd lst algo algo-sr">
                  <div class="compTitle">
                    <a href="https://r.search.yahoo.com/_ylt=A/RU=https%3a%2f%2fdocs.example.com%2fguides%2fllm%2fmodel-x/RK=2">
                      <h3><span>Model X Docs</span></h3>
                    </a>
                  </div>
                  <div class="compText aAbs">
                    <p class="fc-dustygray">Official overview</p>
                  </div>
                </div>
              </li>
              <li>
                <div class="dd lst algo algo-sr">
                  <div class="compTitle">
                    <a href="https://r.search.yahoo.com/_ylt=B/RU=https%3a%2f%2fexample.com%2fblog%2fmodel-x/RK=2">
                      <h3><span>Model X Blog</span></h3>
                    </a>
                  </div>
                  <div class="compText aAbs">
                    <p class="fc-dustygray">Launch notes</p>
                  </div>
                </div>
              </li>
            </ol>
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
      { query: 'model-x context window', includeDomains: ['docs.example.com', 'example.com'] },
      {}
    )
    const second = await toolRegistry.execute(
      'webResearch',
      { query: 'model-x context window', includeDomains: ['example.com', 'docs.example.com'] },
      {}
    )

    expect(first.error).toBeUndefined()
    expect(first.searchProvider).toBe('yahoo')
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
              title: 'Model X Overview',
              url: 'https://docs.example.com/guides/llm/model-x',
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
        query: 'Model X official documentation context window',
        includeDomains: ['docs.example.com']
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
    vi.mocked(getApiKey).mockReturnValue('exa-key')

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('fetch failed')) // Exa Search
      .mockRejectedValueOnce(new Error('fetch failed')) // Yahoo Search
      .mockResolvedValueOnce(
        new Response(
          `
            <html><body>
              <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example.com%2Fguides%2Fllm%2Fmodel-x">Model X Docs</a>
              <td class="result-snippet">Max Context Window (Context Length) 200K tokens</td>
            </body></html>
          `,
          {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' }
          }
        )
      ) // DuckDuckGo-lite Search
      .mockRejectedValueOnce(new Error('fetch failed')) // Exa Contents Fetch
      .mockResolvedValueOnce(
        new Response('Max Context Window (Context Length) 200K tokens', {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        })
      ) // Direct Page Fetch

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      {
        query: 'Model X context window',
        includeDomains: ['docs.example.com']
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
    expect(fetchMock.mock.calls.length).toBe(5)
  })

  it('follows redirects in webFetch and returns the final URL', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://docs.example.com/guides/llm/model-x' }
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
      { url: 'https://example.com/model-x-redirect', maxChars: 200 },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.finalUrl).toBe('https://docs.example.com/guides/llm/model-x')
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
              url: 'https://docs.example.com/guides/llm/model-x',
              title: 'Model X Overview',
              text: 'Max Context Window (Context Length) 200K tokens',
              subpages: [
                {
                  url: 'https://docs.example.com/guides/llm/model-x/specs',
                  title: 'Specs',
                  text: 'Maximum Output Tokens 128K tokens'
                }
              ]
            }
          ],
          statuses: [{ id: 'https://docs.example.com/guides/llm/model-x', status: 'success' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } }
      )
    )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webFetch',
      { url: 'https://docs.example.com/guides/llm/model-x', maxChars: 50000 },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.content).toContain('Max Context Window (Context Length) 200K tokens')
    expect(result.content).toContain('Maximum Output Tokens 128K tokens')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns snippet-based sources when fetch fails after Exa search', async () => {
    vi.mocked(getApiKey).mockReturnValue('exa-key')

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              title: 'Model X Documentation',
              url: 'https://docs.example.com/model-x',
              text: 'Model X has a context window of 128K tokens.',
              highlights: ['context window of 128K tokens']
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      { query: 'Model X context window' },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.searchProvider).toBe('exa')
    expect(Array.isArray(result.sources)).toBe(true)
    expect((result.sources as any[]).length).toBe(1)
    expect((result.sources as any[])[0].excerpt).toContain('Model X has a context window')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('preserves snippet evidence when all fetches fail', async () => {
    vi.mocked(getApiKey).mockReturnValue('exa-key')

    const fetchMock = vi
      .fn<typeof fetch>()
      // Exa search returns results WITHOUT text
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                title: 'Product Docs',
                url: 'https://docs.example.com/product',
                text: '',
                highlights: ['Maximum context: 256K tokens']
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      // Exa Contents fails
      .mockRejectedValueOnce(new Error('fetch failed'))
      // Direct fetch also fails
      .mockRejectedValueOnce(new Error('fetch failed'))

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      { query: 'product context window' },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(Array.isArray(result.sources)).toBe(true)
    const sources = result.sources as any[]
    expect(sources.length).toBeGreaterThan(0)
    expect(sources[0].excerpt).toContain('Maximum context: 256K tokens')
    expect(sources[0].fetchFailed).toBe(true)
  })

  it('uses DuckDuckGo when no Exa key is configured', async () => {
    vi.mocked(getApiKey).mockReturnValue(null)

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('Yahoo failed'))
      .mockResolvedValueOnce(
        new Response(
          `<html><body>
            <a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.example.com%2Fapi">API Docs</a>
            <td class="result-snippet">Official API documentation</td>
          </body></html>`,
          { status: 200, headers: { 'content-type': 'text/html' } }
        )
      )
      .mockResolvedValueOnce(
        new Response('<html><body><main>API rate limit: 100 req/min</main></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      { query: 'example API rate limit' },
      {}
    )

    expect(result.searchProvider).toBe('duckduckgo-lite')
    expect(Array.isArray(result.sources)).toBe(true)
    expect((result.sources as any[]).length).toBeGreaterThan(0)
  })

  it('parses Yahoo HTML results and filters by domain', () => {
    const html = `
      <html><body>
        <ol class="searchCenterMiddle">
          <li>
            <div class="dd lst algo algo-sr">
              <div class="compTitle">
                <a href="https://r.search.yahoo.com/_ylt=Awrg/RU=https%3a%2f%2fdocs.example.com%2fmodel-y/RK=2">
                  <h3><span>Model Y Docs</span></h3>
                </a>
              </div>
              <div class="compText aAbs">
                <p class="fc-dustygray">Overview of Model Y capabilities</p>
              </div>
            </div>
          </li>
          <li>
            <div class="dd lst algo algo-sr">
              <div class="compTitle">
                <a href="https://example.com/other-page">
                  <h3><span>Ignore Me</span></h3>
                </a>
              </div>
            </div>
          </li>
        </ol>
      </body></html>
    `

    const results = __testing.parseSearchResultsFromYahooHtml(html, ['docs.example.com'])
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      title: 'Model Y Docs',
      url: 'https://docs.example.com/model-y',
      snippet: 'Overview of Model Y capabilities',
      source: 'yahoo'
    })
  })

  it('runs webResearch using Yahoo search as the primary public fallback', async () => {
    vi.mocked(getApiKey).mockReturnValue(null)

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          `<html><body>
            <ol class="searchCenterMiddle">
              <li>
                <div class="dd lst algo algo-sr">
                  <div class="compTitle">
                    <a href="https://r.search.yahoo.com/_ylt=Awrg/RU=https%3a%2f%2fdocs.example.com%2fmodel-y/RK=2">
                      <h3><span>Model Y Docs</span></h3>
                    </a>
                  </div>
                  <div class="compText aAbs">
                    <p class="fc-dustygray">Overview of Model Y capabilities</p>
                  </div>
                </div>
              </li>
            </ol>
          </body></html>`,
          { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
      )
      .mockResolvedValueOnce(
        new Response('Model Y has 100K context window', {
          status: 200,
          headers: { 'content-type': 'text/plain; charset=utf-8' }
        })
      )

    vi.stubGlobal('fetch', fetchMock)

    const result = await toolRegistry.execute(
      'webResearch',
      { query: 'model-y context window', includeDomains: ['docs.example.com'] },
      {}
    )

    expect(result.error).toBeUndefined()
    expect(result.searchProvider).toBe('yahoo')
    expect(Array.isArray(result.sources)).toBe(true)
    expect((result.sources as any[]).length).toBe(1)
    expect((result.sources as any[])[0].url).toBe('https://docs.example.com/model-y')
    expect((result.sources as any[])[0].excerpt).toContain('Model Y has 100K context window')
  })

  it('tool definitions do not contain hardcoded vendor URLs', () => {
    const tools = toolRegistry.list()
    const webResearch = tools.find((t) => t.name === 'webResearch')
    const webFetch = tools.find((t) => t.name === 'webFetch')

    expect(webResearch).toBeDefined()
    expect(webFetch).toBeDefined()

    const desc = JSON.stringify(webResearch) + JSON.stringify(webFetch)
    expect(desc).not.toContain('docs.z.ai')
    expect(desc).not.toContain('z.ai')
    expect(desc).not.toContain('bigmodel.cn')
    expect(desc).not.toContain('openai.com')
  })

  it('ensures TLS certificate verification is not globally disabled', () => {
    expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).not.toBe('0')
  })
})
