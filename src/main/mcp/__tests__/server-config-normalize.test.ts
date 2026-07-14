import { describe, expect, it } from 'vitest'
import {
  extractFirecrawlApiKey,
  FIRECRAWL_V2_MCP_URL,
  normalizeMcpServerRegistration
} from '../server-config-normalize'

describe('normalizeMcpServerRegistration', () => {
  it('extracts API key embedded in a malformed Firecrawl URL', () => {
    expect(
      extractFirecrawlApiKey({
        url: 'https://mcp.firecrawl.dev/fc-abc123/sse'
      })
    ).toBe('fc-abc123')
  })

  it('corrects Firecrawl sse URL-with-key registration to v2 http + bearer header', () => {
    const { config, corrections } = normalizeMcpServerRegistration({
      id: 'firecrawl',
      name: 'Firecrawl',
      transport: 'sse',
      url: 'https://mcp.firecrawl.dev/fc-abc123/sse'
    })

    expect(config.transport).toBe('http')
    expect(config.url).toBe(FIRECRAWL_V2_MCP_URL)
    expect(config.headers?.Authorization).toBe('Bearer $FIRECRAWL_API_KEY')
    expect(corrections.length).toBeGreaterThan(0)
  })

  it('sets secret-ref headers when Firecrawl HTTP registration has no inline API key', () => {
    const { config } = normalizeMcpServerRegistration({
      id: 'firecrawl',
      name: 'Firecrawl',
      transport: 'http',
      url: 'https://mcp.firecrawl.dev/v2/mcp'
    })
    expect(config.headers?.Authorization).toBe('Bearer $FIRECRAWL_API_KEY')
  })

  it('leaves non-Firecrawl servers unchanged', () => {
    const input = {
      id: 'custom',
      name: 'Custom',
      transport: 'http' as const,
      url: 'https://example.com/mcp'
    }
    expect(normalizeMcpServerRegistration(input)).toEqual({ config: input, corrections: [] })
  })
})
