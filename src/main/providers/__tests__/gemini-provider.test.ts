import { vi, describe, expect, it } from 'vitest'

vi.mock('../../db', () => ({
  default: {}
}))

import { supportsGeminiThoughtSummaries } from '../gemini-provider'

describe('supportsGeminiThoughtSummaries', () => {
  it('enables summaries only for known thinking-capable model families', () => {
    expect(supportsGeminiThoughtSummaries('gemini-2.5-flash')).toBe(true)
    expect(supportsGeminiThoughtSummaries('gemini-3.1-pro-preview')).toBe(true)
    expect(supportsGeminiThoughtSummaries('gemini-2.0-pro-vision')).toBe(false)
  })
})
