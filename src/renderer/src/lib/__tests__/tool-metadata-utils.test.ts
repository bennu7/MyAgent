import { describe, it, expect } from 'vitest'
import { formatToolDuration, formatResultSize, getToolErrorSummary } from '../tool-metadata-utils'

describe('formatToolDuration', () => {
  it('should return null when duration is undefined', () => {
    expect(formatToolDuration(undefined)).toBeNull()
  })

  it('should format duration in ms for values less than 1000 ms', () => {
    expect(formatToolDuration(0)).toBe('0 ms')
    expect(formatToolDuration(500)).toBe('500 ms')
    expect(formatToolDuration(999)).toBe('999 ms')
  })

  it('should format duration in seconds for values 1000 ms or greater', () => {
    expect(formatToolDuration(1000)).toBe('1.0 s')
    expect(formatToolDuration(1500)).toBe('1.5 s')
    expect(formatToolDuration(9500)).toBe('9.5 s')
    expect(formatToolDuration(10000)).toBe('10 s')
    expect(formatToolDuration(60000)).toBe('60 s')
  })
})

describe('formatResultSize', () => {
  it('should return null when size is undefined', () => {
    expect(formatResultSize(undefined)).toBeNull()
  })

  it('should format size in B for values less than 1024 bytes', () => {
    expect(formatResultSize(0)).toBe('0 B')
    expect(formatResultSize(500)).toBe('500 B')
    expect(formatResultSize(1023)).toBe('1023 B')
  })

  it('should format size in KB for values between 1 KB and 1 MB', () => {
    expect(formatResultSize(1024)).toBe('1.0 KB')
    expect(formatResultSize(1536)).toBe('1.5 KB')
    expect(formatResultSize(1024 * 1024 - 1)).toBe('1024.0 KB')
  })

  it('should format size in MB for values 1 MB or greater', () => {
    expect(formatResultSize(1024 * 1024)).toBe('1.0 MB')
    expect(formatResultSize(2.5 * 1024 * 1024)).toBe('2.5 MB')
  })
})

describe('getToolErrorSummary', () => {
  it('should return null when result is not an object or does not contain error', () => {
    expect(getToolErrorSummary(undefined)).toBeNull()
    expect(getToolErrorSummary('some string')).toBeNull()
    expect(getToolErrorSummary({ success: true })).toBeNull()
  })

  it('should return the error message when error is a string', () => {
    expect(getToolErrorSummary({ error: 'Failed to execute command' })).toBe(
      'Failed to execute command'
    )
  })

  it('should return JSON string of error when error is an object', () => {
    const errorObj = { code: 'ENOENT', message: 'File not found' }
    expect(getToolErrorSummary({ error: errorObj })).toBe(JSON.stringify(errorObj))
  })
})
