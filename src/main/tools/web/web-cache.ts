import { URL } from 'url'

export interface CacheEntry<T> {
  expiresAt: number
  value: T
}

export const searchCache = new Map<string, CacheEntry<any[]>>()
export const fetchCache = new Map<string, CacheEntry<any>>()

/**
 * Returns current timestamp.
 */
function now(): number {
  return Date.now()
}

/**
 * Normalizes a URL string by removing default ports and hashes.
 */
export function normalizeUrl(rawUrl: string): string {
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

/**
 * Creates a normalized cache key for search results.
 */
export function normalizeSearchCacheKey(query: string, includeDomains: string[]): string {
  const domainKey = [...includeDomains].sort().join(',')
  return `${query.trim().toLowerCase()}::${domainKey}`
}

/**
 * Retrieves a cached value if it is not expired.
 */
export function getCachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const cached = cache.get(key)
  if (!cached) return null
  if (cached.expiresAt <= now()) {
    cache.delete(key)
    return null
  }
  return cached.value
}

/**
 * Saves a value in cache with a TTL (Time-To-Live).
 */
export function setCachedValue<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number
): void {
  cache.set(key, { value, expiresAt: now() + ttlMs })
}
