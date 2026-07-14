import { URL } from 'url'
import db from '../../../db'
import { getApiKey } from '../../../safe-storage'
import { normalizeUrl } from '../web-cache'

export type SearchProvider = 'exa' | 'yahoo' | 'duckduckgo-lite' | 'duckduckgo-html'

export interface SearchResult {
  title: string
  url: string
  snippet: string
  source: SearchProvider
  text?: string
  highlights?: string[]
}

export const SEARCH_TIMEOUT_MS = 6000
export const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000
export const SEARCH_RESULT_POOL = 10
export const MAX_SEARCH_QUERIES = 2

/**
 * Checks if the built-in Exa MCP server is enabled.
 *
 * Prefers `mcp_servers.enabled` (single source of truth after migration 039).
 * Falls back to legacy `mcp-enabled-exa` app_settings for pre-migration DBs.
 */
export function isExaEnabled(): boolean {
  try {
    const row = db.prepare('SELECT enabled FROM mcp_servers WHERE id = ?').get('exa') as
      | { enabled: number }
      | undefined
    if (row) return row.enabled === 1
  } catch {
    /* table may not exist yet */
  }
  try {
    const legacy = db
      .prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-exa'")
      .get() as { value: string } | undefined
    return !legacy || legacy.value === 'true'
  } catch {
    return true
  }
}

/**
 * Retrieves the stored Exa API key if enabled.
 */
export function getExaApiKey(): string | null {
  if (!isExaEnabled()) {
    return null
  }
  try {
    return getApiKey('exa-api-key')
  } catch {
    return null
  }
}

/**
 * Decodes DuckDuckGo-wrapped search result links.
 */
export function decodeDuckDuckGoRedirect(url: string): string {
  try {
    const parsed = new URL(url, 'https://duckduckgo.com')
    if (parsed.hostname.includes('duckduckgo.com') && parsed.pathname === '/l/') {
      const target = parsed.searchParams.get('uddg')
      if (target) return decodeURIComponent(target)
    }
    return parsed.toString()
  } catch {
    return url
  }
}

/**
 * Helper to check if domain matches any of the filter patterns.
 */
export function domainMatches(host: string, includeDomains: string[]): boolean {
  if (includeDomains.length === 0) return true
  return includeDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

/**
 * Normalizes input domain strings.
 */
export function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\*\./, '')
}

/**
 * Dedupes list of search results.
 */
export function dedupeSearchResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>()
  const deduped: SearchResult[] = []

  for (const result of results) {
    try {
      const key = normalizeUrl(result.url)
      if (seen.has(key)) continue
      seen.add(key)
      deduped.push(result)
    } catch {
      continue
    }
  }

  return deduped
}

export function createTimeoutController(timeoutMs: number): {
  controller: AbortController
  cancel: () => void
} {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return {
    controller,
    cancel: () => clearTimeout(timer)
  }
}

/**
 * Builds alternative queries (e.g. adding docs suffix) to maximize search hit rate.
 */
export function buildSearchQueries(query: string): string[] {
  const queries = [query.trim()]
  if (!/official|documentation|docs/i.test(query)) {
    queries.push(`${query.trim()} official documentation`)
  }
  return [...new Set(queries.filter(Boolean))].slice(0, MAX_SEARCH_QUERIES)
}

/**
 * Scores search results based on relevance (e.g. docs, developer, matching domains).
 */
export function scoreSearchResult(result: SearchResult, includeDomains: string[]): number {
  let score = 0
  try {
    const parsed = new URL(result.url)
    const host = parsed.hostname.toLowerCase()
    if (includeDomains.length > 0 && domainMatches(host, includeDomains)) {
      score += 100
    }
    if (/docs|developer|guide|api|model/i.test(host + parsed.pathname)) {
      score += 20
    }
  } catch {
    // ignore
  }

  if (
    /official|documentation|overview|guide|developer/i.test(result.title + ' ' + result.snippet)
  ) {
    score += 10
  }

  return score
}

/**
 * Selects top search results based on scoring.
 */
export function pickTopSearchResults(
  results: SearchResult[],
  includeDomains: string[],
  maxSources: number
): SearchResult[] {
  return [...results]
    .sort((a, b) => scoreSearchResult(b, includeDomains) - scoreSearchResult(a, includeDomains))
    .slice(0, maxSources)
}
