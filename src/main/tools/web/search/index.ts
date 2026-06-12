import { searchCache, getCachedValue, setCachedValue, normalizeSearchCacheKey } from '../web-cache'
import {
  SearchProvider,
  SearchResult,
  SEARCH_TIMEOUT_MS,
  SEARCH_RESULT_POOL,
  SEARCH_CACHE_TTL_MS,
  getExaApiKey
} from './search-common'
import { runExaSearch, parseSearchResultsFromExaJson } from './search-exa'
import { runYahooSearch, parseSearchResultsFromYahooHtml } from './search-yahoo'
import {
  runDuckDuckGoSearch,
  parseSearchResultsFromDuckDuckGoHtml,
  parseSearchResultsFromDuckDuckGoLiteHtml
} from './search-duckduckgo'

export * from './search-common'
export * from './search-exa'
export * from './search-yahoo'
export * from './search-duckduckgo'

/**
 * Searches the web using Exa or falls back to scraping engines (Yahoo, DDG).
 */
export async function searchWeb(
  query: string,
  includeDomains: string[],
  timeoutMs = SEARCH_TIMEOUT_MS,
  maxResults = SEARCH_RESULT_POOL
): Promise<{
  provider: SearchProvider
  results: SearchResult[]
  cached: boolean
}> {
  const cacheKey = normalizeSearchCacheKey(query, includeDomains)
  const cached = getCachedValue(searchCache, cacheKey)
  if (cached) {
    return {
      provider: cached[0]?.source ?? 'duckduckgo-html',
      results: cached,
      cached: true
    }
  }

  const providers: SearchProvider[] = getExaApiKey()
    ? ['exa', 'yahoo', 'duckduckgo-lite', 'duckduckgo-html']
    : ['yahoo', 'duckduckgo-lite', 'duckduckgo-html']
  const errors: string[] = []

  for (const provider of providers) {
    try {
      let body = ''
      if (provider === 'exa') {
        body = await runExaSearch(query, timeoutMs, includeDomains, maxResults)
      } else if (provider === 'yahoo') {
        body = await runYahooSearch(query, timeoutMs)
      } else {
        body = await runDuckDuckGoSearch(provider, query, timeoutMs)
      }

      const parsed =
        provider === 'exa'
          ? parseSearchResultsFromExaJson(body, includeDomains)
          : provider === 'yahoo'
            ? parseSearchResultsFromYahooHtml(body, includeDomains)
            : provider === 'duckduckgo-lite'
              ? parseSearchResultsFromDuckDuckGoLiteHtml(body, includeDomains)
              : parseSearchResultsFromDuckDuckGoHtml(body, includeDomains)

      if (parsed.length > 0) {
        const limited = parsed.slice(0, SEARCH_RESULT_POOL)
        setCachedValue(searchCache, cacheKey, limited, SEARCH_CACHE_TTL_MS)
        return { provider, results: limited, cached: false }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }

  throw new Error(errors[errors.length - 1] || 'No search results found')
}
