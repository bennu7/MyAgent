export interface ExtractedFacts {
  contextWindow?: string
  maximumOutputTokens?: string
}

/**
 * Decodes standard HTML entities.
 */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
}

/**
 * Strips HTML tags and script/style/svg elements from a string.
 */
export function stripHtml(value: string): string {
  const cleaned = value
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')

  return decodeHtmlEntities(cleaned).replace(/\s+/g, ' ').trim()
}

/**
 * Collapses duplicate spaces and removes null bytes from a string.
 */
export function summarizeWhitespace(value: string): string {
  return value
    .replace(/\u0000/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Extracts title tag content from HTML string.
 */
export function extractTitleFromHtml(html: string): string | undefined {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (!titleMatch?.[1]) return undefined
  return stripHtml(titleMatch[1]).slice(0, 300) || undefined
}

/**
 * Extracts readable plain-text content from main/article/body tags of HTML.
 */
export function extractReadableContent(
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

/**
 * Truncates text at the nearest sentence boundary.
 */
export function truncateAtBoundary(value: string, maxChars: number): string {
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

/**
 * Regex-based factual metadata extraction (e.g. context window limits).
 */
export function extractFactsFromContent(text: string): ExtractedFacts {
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
