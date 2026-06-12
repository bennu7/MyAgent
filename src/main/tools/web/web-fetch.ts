import { URL } from 'url'
import { assertSafePublicUrl } from './url-safety'
import {
  extractReadableContent,
  extractFactsFromContent,
  truncateAtBoundary,
  type ExtractedFacts
} from './html-utils'
import { fetchCache, getCachedValue, setCachedValue, normalizeUrl } from './web-cache'
import { getExaApiKey } from './search-providers'

export interface FetchResult {
  url: string
  finalUrl: string
  title?: string
  contentType: string | null
  content: string
  truncated: boolean
  fetchedAt: string
  facts?: ExtractedFacts
}

export interface ResearchSource {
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

export interface ExaContentsResult {
  url: string
  title?: string
  text: string
  contentType: string | null
  fetchedAt: string
  subpages?: Array<{ url: string; title?: string; text: string }>
}

export const FETCH_TIMEOUT_MS = 12000
export const EXA_CONTENTS_TIMEOUT_MS = 20000
export const FETCH_CACHE_TTL_MS = 15 * 60 * 1000
export const MAX_FETCH_BYTES = 5 * 1024 * 1024
export const MAX_REDIRECTS = 5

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

/**
 * Fetches page contents via Exa Contents API.
 */
export async function fetchViaExaContents(rawUrl: string): Promise<ExaContentsResult> {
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
    const text = typeof item?.text === 'string' ? item.text.replace(/\s+/g, ' ').trim() : ''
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
            text: String(subpage.text).replace(/\s+/g, ' ').trim()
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

/**
 * Downloads a page while resolving safe HTTP redirects.
 */
export async function fetchWithRedirects(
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

/**
 * Downloads content from a URL, extracting readable text and structured facts.
 */
export async function fetchReadableUrl(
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
