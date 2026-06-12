import type { ToolDefinition } from '../../providers/types'
import { toolRegistry } from '../tool-registry'
import {
  type SearchProvider,
  type SearchResult,
  getExaApiKey,
  searchWeb,
  buildSearchQueries,
  pickTopSearchResults,
  normalizeDomain,
  parseSearchResultsFromDuckDuckGoHtml,
  parseSearchResultsFromDuckDuckGoLiteHtml,
  parseSearchResultsFromYahooHtml,
  parseSearchResultsFromExaJson,
  SEARCH_TIMEOUT_MS,
  SEARCH_RESULT_POOL
} from './search-providers'
import { type ResearchSource, fetchReadableUrl } from './web-fetch'
import { normalizeUrl, searchCache, fetchCache, normalizeSearchCacheKey } from './web-cache'
import { extractFactsFromContent, truncateAtBoundary, extractReadableContent } from './html-utils'

const RESEARCH_TIMEOUT_MS = 30000
const DEFAULT_RESEARCH_SOURCES = 6
const MAX_RESEARCH_SOURCES = 8
const DEFAULT_EXCERPT_CHARS = 2200
const RESEARCH_SOURCE_MAX_CHARS = 50000
const DEFAULT_FETCH_CHARS = 6000
const MAX_FETCH_CHARS = 50000

export const WEB_TOOLS: ToolDefinition[] = [
  {
    name: 'webResearch',
    description:
      'Research a public topic on the web with a tight budget. It performs one search, fetches several strong sources in parallel, and returns concise evidence for current facts and official documentation.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query in natural language.'
        },
        includeDomains: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional domain allowlist to filter results. Only use if you are certain of the official domain. Omit if unsure — the tool will discover the best sources from search results.'
        },
        maxSources: {
          type: 'number',
          description: `Maximum sources to fetch. Default: ${DEFAULT_RESEARCH_SOURCES}. Max: ${MAX_RESEARCH_SOURCES}.`
        }
      },
      required: ['query']
    }
  },
  {
    name: 'webFetch',
    description:
      'Fetch and extract readable content from a public HTTP/HTTPS URL when the exact source URL is already known.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'HTTP/HTTPS URL to fetch.'
        },
        maxChars: {
          type: 'number',
          description: `Maximum number of characters to return. Default: ${DEFAULT_FETCH_CHARS}. Max: ${MAX_FETCH_CHARS}.`
        }
      },
      required: ['url']
    }
  }
]

/**
 * Scores a research source to prioritize relevant results.
 */
export function scoreResearchSource(source: ResearchSource, includeDomains: string[]): number {
  let score = 0

  const host = source.domain
  if (
    includeDomains.length > 0 &&
    includeDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))
  ) {
    score += 100
  }
  if (source.facts?.contextWindow) {
    score += 80
  }
  if (source.facts?.maximumOutputTokens) {
    score += 40
  }
  if (/official|documentation|guide|developer|api/i.test(source.title + ' ' + source.snippet)) {
    score += 10
  }
  if (!source.fetchFailed) {
    score += 30
  }
  if (source.excerpt && source.excerpt.length > 500) {
    score += 15
  }

  return score
}

/**
 * Tool Handler: webResearch
 */
async function handleWebResearch(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const startedAt = Date.now()
  const query = String(args.query ?? '').trim()
  if (!query) return { error: 'Parameter "query" is required' }

  const includeDomains = Array.isArray(args.includeDomains)
    ? args.includeDomains.map((value) => normalizeDomain(String(value ?? ''))).filter(Boolean)
    : []
  const maxSourcesRaw = Number(args.maxSources ?? DEFAULT_RESEARCH_SOURCES)
  const maxSources = Math.max(1, Math.min(MAX_RESEARCH_SOURCES, Math.floor(maxSourcesRaw || 0)))

  try {
    let searchProvider: SearchProvider = getExaApiKey() ? 'exa' : 'duckduckgo-lite'
    let searchCached = false
    let results: SearchResult[] = []
    const errors: string[] = []
    const mergedResults = new Map<string, SearchResult>()
    const searchQueries = buildSearchQueries(query)

    for (const searchQuery of searchQueries) {
      for (const domains of [includeDomains, []]) {
        if (domains.length === 0 && includeDomains.length === 0 && searchQuery !== query) {
          continue
        }
        try {
          const searchResponse = await searchWeb(
            searchQuery,
            domains,
            SEARCH_TIMEOUT_MS,
            SEARCH_RESULT_POOL
          )
          searchProvider = searchResponse.provider
          searchCached = searchCached || searchResponse.cached
          for (const result of searchResponse.results) {
            try {
              const normalized = normalizeUrl(result.url)
              if (!mergedResults.has(normalized)) {
                mergedResults.set(normalized, result)
              }
            } catch {
              continue
            }
          }
          if (mergedResults.size > 0) break
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error))
        }
      }
      if (mergedResults.size > 0) {
        break
      }
    }

    results = [...mergedResults.values()]
    const fetchInputs = pickTopSearchResults(results, includeDomains, maxSources).map((result) => ({
      kind: 'search' as const,
      result
    }))

    const fetchTasks = fetchInputs.map(async (input) => {
      const targetUrl = input.result.url
      try {
        if (input.result.source === 'exa' && input.result.text) {
          const facts = extractFactsFromContent(input.result.text)
          return {
            ok: true as const,
            source: {
              title: input.result.title,
              url: targetUrl,
              finalUrl: targetUrl,
              domain: new URL(targetUrl).hostname.toLowerCase(),
              snippet: input.result.snippet,
              excerpt: truncateAtBoundary(input.result.text, DEFAULT_EXCERPT_CHARS),
              facts,
              contentType: 'text/markdown; charset=utf-8',
              fetchedAt: new Date().toISOString(),
              cached: searchCached
            }
          }
        }

        const { value, cached } = await fetchReadableUrl(targetUrl, RESEARCH_SOURCE_MAX_CHARS)

        // If Exa search text exists and is longer/richer than fetched content, use it instead
        let finalExcerpt = value.content
        let finalFacts = value.facts
        if (
          input.result.source === 'exa' &&
          input.result.text &&
          input.result.text.length > value.content.length * 1.2
        ) {
          finalExcerpt = input.result.text
          finalFacts = extractFactsFromContent(input.result.text)
        }

        return {
          ok: true as const,
          source: {
            title: value.title || input.result.title,
            url: targetUrl,
            finalUrl: value.finalUrl,
            domain: new URL(value.finalUrl).hostname.toLowerCase(),
            snippet: input.result.snippet,
            excerpt: truncateAtBoundary(finalExcerpt, DEFAULT_EXCERPT_CHARS),
            facts: finalFacts,
            contentType: value.contentType,
            fetchedAt: value.fetchedAt,
            cached
          }
        }
      } catch (error) {
        // Fallback: use snippet, highlights, or search text when fetch fails
        const fallbackText = [
          input.result.snippet,
          ...(input.result.highlights ?? []),
          input.result.text
        ]
          .filter(Boolean)
          .join('\n\n')

        if (fallbackText.trim()) {
          const facts = extractFactsFromContent(fallbackText)
          return {
            ok: true as const,
            source: {
              title: input.result.title,
              url: targetUrl,
              finalUrl: targetUrl,
              domain: new URL(targetUrl).hostname.toLowerCase(),
              snippet: input.result.snippet,
              excerpt: truncateAtBoundary(fallbackText, DEFAULT_EXCERPT_CHARS),
              facts,
              contentType: 'text/snippet',
              fetchedAt: new Date().toISOString(),
              cached: false,
              fetchFailed: true
            }
          }
        }

        return {
          ok: false as const,
          error: `${targetUrl}: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    })

    const settled = (await Promise.all(fetchTasks)) as Array<
      { ok: true; source: ResearchSource } | { ok: false; error: string }
    >

    const sources = settled
      .filter((entry) => entry.ok)
      .map((entry) => entry.source)
      .sort(
        (a, b) => scoreResearchSource(b, includeDomains) - scoreResearchSource(a, includeDomains)
      )
    const settledErrors = [
      ...errors,
      ...settled.filter((entry) => !entry.ok).map((entry) => entry.error)
    ]
    if (Date.now() - startedAt > RESEARCH_TIMEOUT_MS) {
      settledErrors.push('Research exceeded the soft overall budget')
    }

    return {
      query,
      searchProvider,
      durationMs: Date.now() - startedAt,
      cached: sources.length > 0 && sources.every((source) => source.cached),
      partial: settledErrors.length > 0,
      searchedDomains: includeDomains,
      sources,
      errors: settledErrors
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      error: /aborted|timeout/i.test(message)
        ? 'Research request timed out'
        : `Research failed: ${message}`,
      query,
      durationMs: Date.now() - startedAt,
      searchedDomains: includeDomains
    }
  }
}

/**
 * Tool Handler: webFetch
 */
async function handleWebFetch(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rawUrl = String(args.url ?? '').trim()
  if (!rawUrl) return { error: 'Parameter "url" is required' }

  const maxCharsRaw = Number(args.maxChars ?? DEFAULT_FETCH_CHARS)
  const maxChars = Math.max(
    500,
    Math.min(MAX_FETCH_CHARS, Math.floor(maxCharsRaw || DEFAULT_FETCH_CHARS))
  )

  try {
    const { value, cached } = await fetchReadableUrl(rawUrl, maxChars)
    return {
      ...value,
      content: truncateAtBoundary(value.content, maxChars),
      truncated: value.content.length > maxChars,
      cached
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return {
      error: /aborted|timeout/i.test(message)
        ? 'Fetch request timed out'
        : `Fetch failed: ${message}`,
      url: rawUrl
    }
  }
}

/**
 * Registers all web tools to the global toolRegistry.
 */
export function registerWebTools(): void {
  WEB_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'webResearch':
        toolRegistry.register(tool, handleWebResearch)
        break
      case 'webFetch':
        toolRegistry.register(tool, handleWebFetch)
        break
    }
  })
}

export const __testing = {
  parseSearchResultsFromDuckDuckGoHtml,
  parseSearchResultsFromDuckDuckGoLiteHtml,
  parseSearchResultsFromYahooHtml,
  parseSearchResultsFromExaJson,
  extractFactsFromContent,
  scoreResearchSource,
  scoreSearchResult(result: SearchResult, includeDomains: string[]): number {
    let score = 0
    try {
      const parsed = new URL(result.url)
      const host = parsed.hostname.toLowerCase()
      if (
        includeDomains.length > 0 &&
        includeDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))
      ) {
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
  },
  extractReadableContent,
  normalizeSearchCacheKey,
  resetCaches(): void {
    searchCache.clear()
    fetchCache.clear()
  }
}
