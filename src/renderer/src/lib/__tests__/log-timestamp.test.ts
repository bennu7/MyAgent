import { describe, it, expect } from 'vitest'
import { formatLogTime, parseLogTimestamp } from '../log-timestamp'

describe('parseLogTimestamp', () => {
  it('treats SQLite datetime strings as UTC', () => {
    const date = parseLogTimestamp('2026-07-13 10:51:39')
    expect(date.toISOString()).toBe('2026-07-13T10:51:39.000Z')
  })

  it('parses ISO strings without zone as UTC', () => {
    const date = parseLogTimestamp('2026-07-13T10:51:39')
    expect(date.toISOString()).toBe('2026-07-13T10:51:39.000Z')
  })

  it('preserves explicit UTC suffix', () => {
    const date = parseLogTimestamp('2026-07-13T10:51:39.123Z')
    expect(date.toISOString()).toBe('2026-07-13T10:51:39.123Z')
  })
})

describe('formatLogTime', () => {
  it('formats using the same instant as parseLogTimestamp', () => {
    const createdAt = '2026-07-13 10:51:39'
    const expected = parseLogTimestamp(createdAt).toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    })
    expect(formatLogTime(createdAt)).toBe(expected)
  })
})
