import { runExaSearch, parseSearchResultsFromExaJson } from '../../tools/web/search/search-exa'
import {
  getExaApiKey,
  SEARCH_RESULT_POOL,
  SEARCH_TIMEOUT_MS
} from '../../tools/web/search/search-common'
import { fetchReadableUrl } from '../../tools/web/web-fetch'
import type { McpToolInfo, McpTransport } from '../types'

const EXA_TOOLS: McpToolInfo[] = [
  {
    name: 'search',
    description:
      'Search the web with Exa (semantic + keyword). Returns titles, URLs, snippets, and optional full-text highlights. Prefer this for high-quality web research when Exa is enabled; webResearch still orchestrates multi-source fallbacks.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Natural language search query' },
        numResults: {
          type: 'number',
          description: `Max results to return (default ${SEARCH_RESULT_POOL}, max 20)`
        },
        includeDomains: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional domain allowlist (e.g. ["docs.python.org"])'
        }
      },
      required: ['query']
    }
  },
  {
    name: 'fetch',
    description:
      'Fetch and extract readable main content from a public HTTP/HTTPS URL via MyAgent URL safety checks.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'HTTP/HTTPS URL to fetch' },
        maxChars: {
          type: 'number',
          description: 'Maximum characters of extracted text (default 12000)'
        }
      },
      required: ['url']
    }
  }
]

/**
 * In-process MCP transport for the built-in Exa adapter.
 *
 * Does not speak remote JSON-RPC — it exposes the same McpTransport surface so
 * McpClientManager / dynamic tools / UI treat Exa like any other MCP server,
 * while handlers call the existing Exa API + web-fetch modules.
 */
export class InternalExaTransport implements McpTransport {
  async connect(): Promise<void> {
    // Soft check: allow connect without key so UI can still list tools;
    // callTool fails clearly when the key is missing.
    return
  }

  async close(): Promise<void> {
    return
  }

  async listTools(): Promise<McpToolInfo[]> {
    return EXA_TOOLS.map((t) => ({ ...t }))
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    if (name === 'search') {
      return this.search(args)
    }
    if (name === 'fetch') {
      return this.fetch(args)
    }
    throw new Error(`Unknown Exa MCP tool: ${name}`)
  }

  private async search(args: Record<string, unknown>): Promise<unknown> {
    const query = String(args.query ?? '').trim()
    if (!query) throw new Error('Parameter "query" is required')

    if (!getExaApiKey()) {
      throw new Error(
        'Exa API key is not configured. Add it in Settings → MCP Hub / API keys for Exa.'
      )
    }

    const numResults = clampInt(args.numResults, 1, 20, SEARCH_RESULT_POOL)
    const includeDomains = Array.isArray(args.includeDomains)
      ? args.includeDomains.map(String).filter(Boolean)
      : []

    const raw = await runExaSearch(query, SEARCH_TIMEOUT_MS, includeDomains, numResults)
    const results = parseSearchResultsFromExaJson(raw, includeDomains)

    return {
      success: true,
      query,
      provider: 'exa',
      resultCount: results.length,
      results: results.map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        text: r.text?.slice(0, 2000),
        highlights: r.highlights?.slice(0, 3)
      }))
    }
  }

  private async fetch(args: Record<string, unknown>): Promise<unknown> {
    const url = String(args.url ?? '').trim()
    if (!url) throw new Error('Parameter "url" is required')
    const maxChars = clampInt(args.maxChars, 500, 50000, 12000)

    const { value, cached } = await fetchReadableUrl(url, maxChars)
    return {
      success: true,
      cached,
      url: value.url,
      finalUrl: value.finalUrl,
      title: value.title,
      content: value.content,
      truncated: value.truncated,
      fetchedAt: value.fetchedAt
    }
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}
