import { isIP } from 'net'
import { URL } from 'url'
import type { ToolDefinition } from '../providers/types'
import { getApiKey } from '../safe-storage'
import db from '../db'
import { toolRegistry } from './tool-registry'

const SEARCH_TIMEOUT_MS = 6000
const FETCH_TIMEOUT_MS = 12000
const EXA_CONTENTS_TIMEOUT_MS = 20000
const RESEARCH_TIMEOUT_MS = 30000
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000
const FETCH_CACHE_TTL_MS = 15 * 60 * 1000
const MAX_FETCH_BYTES = 5 * 1024 * 1024
const DEFAULT_FETCH_CHARS = 6000
const MAX_FETCH_CHARS = 50000
const RESEARCH_SOURCE_MAX_CHARS = 50000
const DEFAULT_RESEARCH_SOURCES = 6
const MAX_RESEARCH_SOURCES = 8
const SEARCH_RESULT_POOL = 10
const DEFAULT_EXCERPT_CHARS = 2200
const MAX_REDIRECTS = 5
const MAX_SEARCH_QUERIES = 2

type SearchProvider = 'exa' | 'yahoo' | 'duckduckgo-lite' | 'duckduckgo-html'

interface SearchResult {
  title: string
  url: string
  snippet: string
  source: SearchProvider
  text?: string
  highlights?: string[]
}

interface FetchResult {
  url: string
  finalUrl: string
  title?: string
  contentType: string | null
  content: string
  truncated: boolean
  fetchedAt: string
  facts?: ExtractedFacts
}

interface ResearchSource {
  title: string
  url: string
  finalUrl: string
  domain: string
  snippet: string
  excerpt: string
  facts?: Record<string, string>
  contentType: string | null
  fetchedAt: string
  cached: boolean
  fetchFailed?: boolean
}

interface ExtractedFacts {
  contextWindow?: string
  maximumOutputTokens?: string
}

interface CacheEntry<T> {
  expiresAt: number
  value: T
}

const searchCache = new Map<string, CacheEntry<SearchResult[]>>()
const fetchCache = new Map<string, CacheEntry<FetchResult>>()

const WEB_TOOLS: ToolDefinition[] = [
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

function now(): number {
  return Date.now()
}

function isExaEnabled(): boolean {
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-exa'").get() as
      | { value: string }
      | undefined
    return !row || row.value === 'true'
  } catch {
    return true
  }
}

function getExaApiKey(): string | null {
  if (!isExaEnabled()) {
    return null
  }
  try {
    return getApiKey('exa-api-key')
  } catch {
    return null
  }
}

function normalizeDomain(value: string): string {
  return value.trim().toLowerCase().replace(/^\*\./, '')
}

function normalizeUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl)
  parsed.hash = ''
  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = ''
  }
  return parsed.toString()
}

function normalizeSearchCacheKey(query: string, includeDomains: string[]): string {
  const domainKey = [...includeDomains].sort().join(',')
  return `${query.trim().toLowerCase()}::${domainKey}`
}

function getCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const cached = cache.get(key)
  if (!cached) return null
  if (cached.expiresAt <= now()) {
    cache.delete(key)
    return null
  }
  return cached.value
}

function setCachedValue<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number
): void {
  cache.set(key, { value, expiresAt: now() + ttlMs })
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((num) => Number.isNaN(num) || num < 0 || num > 255)) {
    return false
  }

  const [a, b] = parts
  if (a === 10) return true
  if (a === 127) return true
  if (a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true

  return false
}

function isPrivateIpv6(host: string): boolean {
  const normalized = host.toLowerCase()
  return (
    normalized === '::1' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  )
}

function assertSafePublicUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`)
  }

  const protocol = parsed.protocol.toLowerCase()
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed')
  }

  const hostname = parsed.hostname.toLowerCase()
  if (!hostname) {
    throw new Error('URL hostname is required')
  }

  const blockedHosts = new Set([
    'localhost',
    '0.0.0.0',
    '127.0.0.1',
    '::1',
    'metadata.google.internal',
    '169.254.169.254'
  ])

  if (blockedHosts.has(hostname) || hostname.endsWith('.localhost')) {
    throw new Error('Local/private host access is blocked for security reasons')
  }

  const ipVersion = isIP(hostname)
  if (ipVersion === 4 && isPrivateIpv4(hostname)) {
    throw new Error('Private IPv4 address access is blocked for security reasons')
  }
  if (ipVersion === 6 && isPrivateIpv6(hostname)) {
    throw new Error('Private IPv6 address access is blocked for security reasons')
  }

  return parsed
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

function stripHtml(value: string): string {
  const cleaned = value
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  return decodeHtmlEntities(cleaned).replace(/\s+/g, ' ').trim()
}

function summarizeWhitespace(value: string): string {
  return value
    .replace(/\u0000/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractTitleFromHtml(html: string): string | undefined {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (!titleMatch?.[1]) return undefined
  return stripHtml(titleMatch[1]).slice(0, 300) || undefined
}

function extractReadableContent(
  rawText: string,
  contentType: string | null
): {
  content: string
  title?: string
} {
  const isHtml =
    (contentType ?? '').toLowerCase().includes('text/html') || /<html[\s>]/i.test(rawText)

  if (!isHtml) {
    return {
      content: summarizeWhitespace(rawText)
    }
  }

  const title = extractTitleFromHtml(rawText)
  const mainMatch =
    rawText.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
    rawText.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
    rawText.match(/<body[^>]*>([\s\S]*?)<\/body>/i)

  const source = mainMatch?.[1] ?? rawText
  return { content: summarizeWhitespace(stripHtml(source)), title }
}

function truncateAtBoundary(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value
  const slice = value.slice(0, maxChars)
  const lastSentence = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('。'),
    slice.lastIndexOf('\n')
  )
  if (lastSentence > maxChars * 0.6) {
    return slice.slice(0, lastSentence + 1).trim()
  }
  return slice.trim()
}

function extractFactsFromContent(text: string): ExtractedFacts {
  const normalized = text.replace(/\s+/g, ' ').trim()
  const facts: ExtractedFacts = {}

  const contextPatterns = [
    /max context window(?:\s*\(context length\))?[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i,
    /context length[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i,
    /context window[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i,
    /上下文(?:窗口|长度)[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i
  ]
  for (const pattern of contextPatterns) {
    const match = normalized.match(pattern)
    if (match?.[1]) {
      facts.contextWindow = match[1].replace(/\s+/g, ' ').trim()
      break
    }
  }

  const outputPatterns = [
    /maximum output tokens[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i,
    /max output tokens[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i,
    /输出长度[:\s]+([0-9][0-9.,]*\s*[KMB]?\s*tokens?)/i
  ]
  for (const pattern of outputPatterns) {
    const match = normalized.match(pattern)
    if (match?.[1]) {
      facts.maximumOutputTokens = match[1].replace(/\s+/g, ' ').trim()
      break
    }
  }

  return facts
}

function createTimeoutController(timeoutMs: number): {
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

function decodeDuckDuckGoRedirect(url: string): string {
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

function domainMatches(host: string, includeDomains: string[]): boolean {
  if (includeDomains.length === 0) return true
  return includeDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

function dedupeSearchResults(results: SearchResult[]): SearchResult[] {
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

function parseSearchResultsFromDuckDuckGoHtml(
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

function parseSearchResultsFromDuckDuckGoLiteHtml(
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

function parseSearchResultsFromYahooHtml(html: string, includeDomains: string[]): SearchResult[] {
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
      block.match(/<div[^>]*class="[^"]*compText[^"]*"[^>]*>([\s\S]*?)<\/div>/i) ||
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

async function runSearchRequest(
  provider: SearchProvider,
  query: string,
  timeoutMs: number,
  includeDomains: string[] = [],
  maxResults = SEARCH_RESULT_POOL
): Promise<string> {
  if (provider === 'exa') {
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

  if (provider === 'yahoo') {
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

function parseSearchResultsFromExaJson(payload: string, includeDomains: string[]): SearchResult[] {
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

async function searchWeb(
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
      const body = await runSearchRequest(provider, query, timeoutMs, includeDomains, maxResults)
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

function buildSearchQueries(query: string): string[] {
  const queries = [query.trim()]
  if (!/official|documentation|docs/i.test(query)) {
    queries.push(`${query.trim()} official documentation`)
  }
  return [...new Set(queries.filter(Boolean))].slice(0, MAX_SEARCH_QUERIES)
}

interface ExaContentsResult {
  url: string
  title?: string
  text: string
  contentType: string | null
  fetchedAt: string
  subpages?: Array<{ url: string; title?: string; text: string }>
}

async function fetchViaExaContents(rawUrl: string): Promise<ExaContentsResult> {
  const apiKey = getExaApiKey()
  if (!apiKey) {
    throw new Error('Exa API key not configured')
  }

  const { controller, cancel } = createTimeoutController(EXA_CONTENTS_TIMEOUT_MS)
  try {
    const response = await fetch('https://api.exa.ai/contents', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        ids: [rawUrl],
        livecrawl: 'preferred',
        livecrawlTimeout: EXA_CONTENTS_TIMEOUT_MS
      })
    })

    if (!response.ok) {
      throw new Error(`Contents request failed with HTTP ${response.status}`)
    }

    const payload = await response.json()
    const statuses = Array.isArray(payload?.statuses) ? payload.statuses : []
    const firstStatus = statuses[0]
    if (firstStatus?.status === 'error') {
      const tag = firstStatus?.error?.tag || 'UNKNOWN'
      const httpStatusCode = firstStatus?.error?.httpStatusCode
      throw new Error(`${tag}${httpStatusCode ? ` (${httpStatusCode})` : ''}`)
    }

    const item = Array.isArray(payload?.results) ? payload.results[0] : null
    const text = typeof item?.text === 'string' ? summarizeWhitespace(item.text) : ''
    if (!item || !text) {
      throw new Error('No readable content returned by Exa')
    }

    const subpages = Array.isArray(item?.subpages)
      ? item.subpages
          .filter(
            (subpage: any) => typeof subpage?.url === 'string' && typeof subpage?.text === 'string'
          )
          .map((subpage: any) => ({
            url: String(subpage.url),
            title: typeof subpage.title === 'string' ? subpage.title : undefined,
            text: summarizeWhitespace(String(subpage.text))
          }))
      : undefined

    return {
      url: typeof item?.url === 'string' ? item.url : rawUrl,
      title: typeof item?.title === 'string' ? item.title : undefined,
      text,
      contentType: 'text/markdown; charset=utf-8',
      fetchedAt: new Date().toISOString(),
      subpages
    }
  } finally {
    cancel()
  }
}

async function fetchWithRedirects(
  inputUrl: URL,
  timeoutMs: number
): Promise<{
  response: Response
  finalUrl: URL
}> {
  let currentUrl = inputUrl

  for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
    const { controller, cancel } = createTimeoutController(timeoutMs)
    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'text/html,text/plain,application/json,application/xml,text/markdown,*/*;q=0.8'
        }
      })

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) {
          throw new Error(`Redirect response missing location header (${response.status})`)
        }
        currentUrl = assertSafePublicUrl(new URL(location, currentUrl).toString())
        continue
      }

      return { response, finalUrl: currentUrl }
    } finally {
      cancel()
    }
  }

  throw new Error(`Too many redirects (max ${MAX_REDIRECTS})`)
}

async function fetchReadableUrl(
  rawUrl: string,
  maxChars: number
): Promise<{
  value: FetchResult & { facts?: ExtractedFacts }
  cached: boolean
}> {
  const inputUrl = assertSafePublicUrl(rawUrl)
  const cacheKey = normalizeUrl(inputUrl.toString())
  const cached = getCachedValue(fetchCache, cacheKey)
  if (cached) {
    return {
      value: {
        ...cached,
        content: truncateAtBoundary(cached.content, maxChars)
      },
      cached: true
    }
  }

  const exaApiKey = getExaApiKey()
  if (exaApiKey) {
    try {
      const exaResult = await fetchViaExaContents(inputUrl.toString())
      const combinedContent = [
        exaResult.text,
        ...(exaResult.subpages ?? []).map((item) => item.text)
      ]
        .filter(Boolean)
        .join('\n\n')
      const facts = extractFactsFromContent(combinedContent)
      const cachedValue: FetchResult = {
        url: inputUrl.toString(),
        finalUrl: assertSafePublicUrl(exaResult.url).toString(),
        title: exaResult.title,
        contentType: exaResult.contentType,
        content: combinedContent,
        truncated: combinedContent.length > maxChars,
        fetchedAt: exaResult.fetchedAt,
        facts
      }

      setCachedValue(fetchCache, cacheKey, cachedValue, FETCH_CACHE_TTL_MS)
      return {
        value: {
          ...cachedValue,
          content: truncateAtBoundary(cachedValue.content, maxChars),
          truncated: cachedValue.content.length > maxChars,
          facts
        },
        cached: false
      }
    } catch {
      // Fall through to direct HTTP fetch.
    }
  }

  const { response, finalUrl } = await fetchWithRedirects(inputUrl, FETCH_TIMEOUT_MS)
  if (!response.ok) {
    throw new Error(`Fetch request failed with HTTP ${response.status}`)
  }

  const checkedFinalUrl = assertSafePublicUrl(finalUrl.toString())
  const contentLengthHeader = response.headers.get('content-length')
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader)
    if (Number.isFinite(contentLength) && contentLength > MAX_FETCH_BYTES) {
      throw new Error(`Response too large: ${contentLength} bytes (max ${MAX_FETCH_BYTES} bytes)`)
    }
  }

  const rawText = await response.text()
  if (Buffer.byteLength(rawText, 'utf-8') > MAX_FETCH_BYTES) {
    throw new Error(`Response exceeded max size after download (max ${MAX_FETCH_BYTES} bytes)`)
  }

  const contentType = response.headers.get('content-type')
  const extracted = extractReadableContent(rawText, contentType)
  const facts = extractFactsFromContent(extracted.content)
  const cachedValue: FetchResult = {
    url: inputUrl.toString(),
    finalUrl: checkedFinalUrl.toString(),
    title: extracted.title,
    contentType,
    content: extracted.content,
    truncated: extracted.content.length > maxChars,
    fetchedAt: new Date().toISOString(),
    facts
  }

  setCachedValue(fetchCache, cacheKey, cachedValue, FETCH_CACHE_TTL_MS)
  return {
    value: {
      ...cachedValue,
      content: truncateAtBoundary(cachedValue.content, maxChars),
      truncated: cachedValue.content.length > maxChars,
      facts
    },
    cached: false
  }
}

function scoreSearchResult(result: SearchResult, includeDomains: string[]): number {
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

function pickTopSearchResults(
  results: SearchResult[],
  includeDomains: string[],
  maxSources: number
): SearchResult[] {
  return [...results]
    .sort((a, b) => scoreSearchResult(b, includeDomains) - scoreSearchResult(a, includeDomains))
    .slice(0, maxSources)
}

function scoreResearchSource(source: ResearchSource, includeDomains: string[]): number {
  let score = 0

  if (includeDomains.length > 0 && domainMatches(source.domain, includeDomains)) {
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

async function handleWebResearch(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const startedAt = now()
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
    if (now() - startedAt > RESEARCH_TIMEOUT_MS) {
      settledErrors.push('Research exceeded the soft overall budget')
    }

    return {
      query,
      searchProvider,
      durationMs: now() - startedAt,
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
      durationMs: now() - startedAt,
      searchedDomains: includeDomains
    }
  }
}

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
  scoreSearchResult,
  extractReadableContent,
  normalizeSearchCacheKey,
  resetCaches(): void {
    searchCache.clear()
    fetchCache.clear()
  }
}
