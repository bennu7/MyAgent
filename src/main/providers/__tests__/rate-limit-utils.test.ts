import { describe, it, expect } from 'vitest'
import { isRateLimitError, parseRetryAfterMs } from '../rate-limit-utils'

describe('rate-limit-utils', () => {
  describe('isRateLimitError', () => {
    it('returns true for 429 status code objects', () => {
      expect(isRateLimitError({ status: 429 })).toBe(true)
    })

    it('returns true for errors containing rate limit patterns', () => {
      expect(isRateLimitError(new Error('API rate limit exceeded'))).toBe(true)
      expect(isRateLimitError(new Error('RESOURCE_EXHAUSTED: Too many requests'))).toBe(true)
      expect(isRateLimitError(new Error('Quota exceeded for this model'))).toBe(true)
      expect(isRateLimitError(new Error('temporarily rate-limited, try again'))).toBe(true)
    })

    it('returns false for normal errors', () => {
      expect(isRateLimitError(new Error('Connection timed out'))).toBe(false)
      expect(isRateLimitError(new Error('404 Not Found'))).toBe(false)
      expect(isRateLimitError(null)).toBe(false)
    })
  })

  describe('parseRetryAfterMs', () => {
    it('parses seconds from retry-after header correctly', () => {
      const headersMap = new Map<string, string>()
      headersMap.set('retry-after', '15')

      const headersObj = {
        get: (name: string) => headersMap.get(name)
      }
      expect(parseRetryAfterMs(headersObj)).toBe(15000)
    })

    it('parses retry-after header from plain objects case-insensitively', () => {
      expect(parseRetryAfterMs({ 'Retry-After': '5' })).toBe(5000)
      expect(parseRetryAfterMs({ 'retry-after': '10' })).toBe(10000)
    })

    it('returns null for missing retry-after header', () => {
      expect(parseRetryAfterMs({})).toBe(null)
    })
  })
})
