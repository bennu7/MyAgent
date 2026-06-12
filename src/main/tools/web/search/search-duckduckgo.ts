import { URL } from 'url'
import { assertSafePublicUrl } from '../url-safety'
import { stripHtml, decodeHtmlEntities } from '../html-utils'
import {
  dedupeSearchResults,
  decodeDuckDuckGoRedirect,
  createTimeoutController,
  SearchResult,
  domainMatches
} from './search-common'

/**
 * Parses DuckDuckGo HTML output for search result links and titles.
 */
export function parseSearchResultsFromDuckDuckGoHtml(
  html: string,
  includeDomains: string[]
): SearchResult[] {
  const results: SearchResult[] = []
  const pattern =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>|<div[^>]*class="[^"]*result__snippet[^"]*"[^>]*>)([\s\S]*?)(?:<\/a>|<\/div>)/gi

  let match: RegExpExecArray | null
  while ((match = pattern.exec(html)) !== null) {
    const finalUrl = decodeDuckDuckGoRedirect(decodeHtmlEntities(match[1]))
    let parsed: URL
    try {
      parsed = assertSafePublicUrl(finalUrl)
    } catch {
      continue
    }

    if (!domainMatches(parsed.hostname.toLowerCase(), includeDomains)) continue

    const title = stripHtml(match[2]).slice(0, 300)
    const snippet = stripHtml(match[3]).slice(0, 400)
    if (!title) continue

    results.push({
      title,
      url: parsed.toString(),
      snippet,
      source: 'duckduckgo-html'
    })
  }

  return dedupeSearchResults(results)
}

/**
 * Parses DuckDuckGo Lite HTML output.
 */
export function parseSearchResultsFromDuckDuckGoLiteHtml(
  html: string,
  includeDomains: string[]
): SearchResult[] {
  const results: SearchResult[] = []
  const rowPattern =
    /<a[^>]*class="[^"]*result-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]*class="[^"]*result-link[^"]*"|<\/body>|$)/gi

  let match: RegExpExecArray | null
  while ((match = rowPattern.exec(html)) !== null) {
    const finalUrl = decodeDuckDuckGoRedirect(decodeHtmlEntities(match[1]))
    let parsed: URL
    try {
      parsed = assertSafePublicUrl(finalUrl)
    } catch {
      continue
    }

    if (!domainMatches(parsed.hostname.toLowerCase(), includeDomains)) continue

    const title = stripHtml(match[2]).slice(0, 300)
    const snippetMatch = match[3].match(
      /<td[^>]*class="[^"]*result-snippet[^"]*"[^>]*>([\s\S]*?)<\/td>/i
    )
    const snippet = snippetMatch ? stripHtml(snippetMatch[1]).slice(0, 400) : ''
    if (!title) continue

    results.push({
      title,
      url: parsed.toString(),
      snippet,
      source: 'duckduckgo-lite'
    })
  }

  return dedupeSearchResults(results)
}

/**
 * Scrapes DuckDuckGo (lite or html) for a query.
 */
export async function runDuckDuckGoSearch(
  provider: 'duckduckgo-lite' | 'duckduckgo-html',
  query: string,
  timeoutMs: number
): Promise<string> {
  const endpoint =
    provider === 'duckduckgo-lite'
      ? `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`
      : `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`

  const { controller, cancel } = createTimeoutController(timeoutMs)
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      }
    })

    if (!response.ok) {
      throw new Error(`Search request failed with HTTP ${response.status}`)
    }

    return await response.text()
  } finally {
    cancel()
  }
}
