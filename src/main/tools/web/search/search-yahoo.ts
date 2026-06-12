import { URL } from 'url'
import { assertSafePublicUrl } from '../url-safety'
import { stripHtml, decodeHtmlEntities } from '../html-utils'
import {
  dedupeSearchResults,
  createTimeoutController,
  SearchResult,
  domainMatches
} from './search-common'

/**
 * Parses Yahoo Search HTML output.
 */
export function parseSearchResultsFromYahooHtml(
  html: string,
  includeDomains: string[]
): SearchResult[] {
  const results: SearchResult[] = []
  const liPattern = /<li[^>]*>([\s\S]*?)<\/li>/gi

  let match: RegExpExecArray | null
  while ((match = liPattern.exec(html)) !== null) {
    const block = match[1]
    if (!block.includes('algo')) continue

    const titleMatch =
      block.match(/<h3[^>]*class="[^"]*title[^"]*"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/i) ||
      block.match(/<a\s+[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/a>/i)
    const urlMatch = block.match(/<a\s+[^>]*href="([^"]+)"/i)

    if (!urlMatch) continue

    const rawUrl = urlMatch[1]
    let finalUrl = decodeHtmlEntities(rawUrl)
    if (rawUrl.includes('/RU=')) {
      try {
        const ruParam = rawUrl.split('/RU=')[1]?.split('/')[0]
        if (ruParam) {
          finalUrl = decodeURIComponent(ruParam)
        }
      } catch (e) {
        // ignore
      }
    }

    if (finalUrl.includes('yahoo.com/') && !finalUrl.includes('q=')) continue

    let checkedUrl: URL
    try {
      checkedUrl = assertSafePublicUrl(finalUrl)
    } catch {
      continue
    }

    if (!domainMatches(checkedUrl.hostname.toLowerCase(), includeDomains)) continue

    let title = ''
    if (titleMatch) {
      title = stripHtml(decodeHtmlEntities(titleMatch[1])).slice(0, 300)
    } else {
      const anchorMatch = block.match(/<a[^>]*>([\s\S]*?)<\/a>/i)
      if (anchorMatch) {
        title = stripHtml(decodeHtmlEntities(anchorMatch[1])).slice(0, 300)
      }
    }

    if (!title || title.includes('Yahoo') || title.includes('Sign in')) continue

    const snippetMatch =
      block.match(/<div[^>]*class="[^"]*compText[^>]*>([\s\S]*?)<\/div>/i) ||
      block.match(/<p[^>]*class="[^"]*fc-dustygray[^"]*"[^>]*>([\s\S]*?)<\/p>/i)
    const snippet = snippetMatch ? stripHtml(decodeHtmlEntities(snippetMatch[1])).slice(0, 400) : ''

    results.push({
      title,
      url: checkedUrl.toString(),
      snippet,
      source: 'yahoo'
    })
  }

  return dedupeSearchResults(results)
}

/**
 * Scrapes Yahoo Search for a query.
 */
export async function runYahooSearch(query: string, timeoutMs: number): Promise<string> {
  const endpoint = `https://search.yahoo.com/search?q=${encodeURIComponent(query)}`
  const { controller, cancel } = createTimeoutController(timeoutMs)
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5'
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
