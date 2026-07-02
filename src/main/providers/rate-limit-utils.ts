export interface RateLimitInfo {
  isRateLimited: boolean
  retryAfterMs: number
  provider: string
  model: string
  message: string
}

export const RATE_LIMIT_RETRY_CONFIG = {
  maxRetries: 2, // 2 retries (total 3 attempts)
  baseDelayMs: 3000, // 3 seconds initial delay
  maxDelayMs: 30000, // 30 seconds max delay
  backoffMultiplier: 2 // exponential growth factor
}

/**
 * Checks if the given error or response status indicates a rate limit (HTTP 429).
 */
export function isRateLimitError(error: unknown): boolean {
  if (!error) return false

  // If status code is 429
  if (typeof error === 'object' && 'status' in error && (error as any).status === 429) {
    return true
  }

  const errMsg = error instanceof Error ? error.message : String(error)
  const lowerMsg = errMsg.toLowerCase()

  return (
    lowerMsg.includes('429') ||
    lowerMsg.includes('rate limit') ||
    lowerMsg.includes('rate-limit') ||
    lowerMsg.includes('rate_limit') ||
    lowerMsg.includes('too many requests') ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('quota exceeded') ||
    lowerMsg.includes('temporarily rate-limited')
  )
}

/**
 * Parses the Retry-After header and returns milliseconds to wait.
 * Supports both seconds (e.g. "30") and HTTP-date strings.
 */
export function parseRetryAfterMs(headers: any): number | null {
  if (!headers) return null

  let retryAfterHeader: string | null = null

  if (typeof headers.get === 'function') {
    retryAfterHeader = headers.get('retry-after')
  } else if (typeof headers === 'object') {
    // Case-insensitive lookup for plain objects
    const key = Object.keys(headers).find((k) => k.toLowerCase() === 'retry-after')
    if (key) {
      retryAfterHeader = String(headers[key])
    }
  }

  if (!retryAfterHeader) return null

  // Try parsing as integer seconds
  const seconds = parseInt(retryAfterHeader, 10)
  if (!isNaN(seconds)) {
    return Math.min(RATE_LIMIT_RETRY_CONFIG.maxDelayMs, Math.max(1000, seconds * 1000))
  }

  // Try parsing as HTTP Date string
  const dateMs = Date.parse(retryAfterHeader)
  if (!isNaN(dateMs)) {
    const diff = dateMs - Date.now()
    return Math.min(RATE_LIMIT_RETRY_CONFIG.maxDelayMs, Math.max(1000, diff))
  }

  return null
}

/**
 * Helper delay function.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Class representing a specific Rate Limit failure.
 */
export interface RateLimitErrorOptions {
  retryAfterMs: number
  provider?: string
  model?: string
}

export class RateLimitError extends Error {
  isRateLimit = true
  status = 429
  retryAfterMs: number
  provider?: string
  model?: string

  constructor(message: string, options: number | RateLimitErrorOptions) {
    super(message)
    this.name = 'RateLimitError'
    if (typeof options === 'number') {
      this.retryAfterMs = options
    } else {
      this.retryAfterMs = options.retryAfterMs
      this.provider = options.provider
      this.model = options.model
    }
    Object.setPrototypeOf(this, RateLimitError.prototype)
  }
}
