import { URL } from 'url'
import { assertSafePublicUrl } from '../url-safety'
import { summarizeWhitespace } from '../html-utils'
import {
  dedupeSearchResults,
  getExaApiKey,
  createTimeoutController,
  SearchResult,
  SEARCH_RESULT_POOL,
  domainMatches
} from './search-common'

/**
 * Parses JSON response from Exa API.
 */
export function parseSearchResultsFromExaJson(
  payload: string,
  includeDomains: string[]
): SearchResult[] {
  let parsed: any
  try {
    parsed = JSON.parse(payload)
  } catch {
    return []
  }

  const rawResults = Array.isArray(parsed?.results) ? parsed.results : []
  const results: SearchResult[] = []

  for (const item of rawResults) {
    const rawUrl = String(item?.url ?? item?.id ?? '').trim()
    if (!rawUrl) continue

    let checkedUrl: URL
    try {
      checkedUrl = assertSafePublicUrl(rawUrl)
    } catch {
      continue
    }

    if (!domainMatches(checkedUrl.hostname.toLowerCase(), includeDomains)) continue

    const text = typeof item?.text === 'string' ? summarizeWhitespace(item.text) : ''
    const highlights = Array.isArray(item?.highlights)
      ? item.highlights
          .filter((value: unknown) => typeof value === 'string')
          .map((value: string) => summarizeWhitespace(value))
          .filter(Boolean)
      : []

    const title = summarizeWhitespace(String(item?.title ?? '')).slice(0, 300)
    if (!title) continue

    results.push({
      title,
      url: checkedUrl.toString(),
      snippet: highlights[0] || text.slice(0, 400),
      source: 'exa',
      text,
      highlights
    })
  }

  return dedupeSearchResults(results)
}

/**
 * Executes a search request using Exa API.
 */
export async function runExaSearch(
  query: string,
  timeoutMs: number,
  includeDomains: string[] = [],
  maxResults = SEARCH_RESULT_POOL
): Promise<string> {
  const apiKey = getExaApiKey()
  if (!apiKey) {
    throw new Error('Exa API key not configured')
  }

  const { controller, cancel } = createTimeoutController(timeoutMs)
  try {
    const response = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        query,
        type: 'auto',
        numResults: maxResults,
        ...(includeDomains.length > 0 ? { includeDomains } : {}),
        contents: {
          text: { maxCharacters: 4000 },
          highlights: {
            query,
            highlightsPerUrl: 3,
            numSentences: 2
          }
        }
      })
    })

    if (!response.ok) {
      throw new Error(`Search request failed with HTTP ${response.status}`)
    }

    return await response.text()
  } finally {
    cancel()
  }
}
