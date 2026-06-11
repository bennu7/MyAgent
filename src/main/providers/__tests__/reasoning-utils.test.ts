import { describe, expect, it } from 'vitest'
import {
  capReasoningParts,
  capReasoningText,
  firstNonBlank,
  MAX_REASONING_PART_CHARS,
  MAX_REASONING_TOTAL_CHARS,
  parseReasoningParts,
  serializeReasoningParts,
  shouldPreserveReasoningContent
} from '../reasoning-utils'

describe('firstNonBlank', () => {
  it('falls back past null and blank provider fields', () => {
    expect(firstNonBlank(null, '   ', 'reasoning content')).toBe('reasoning content')
  })
})

describe('reasoning caps', () => {
  it('caps individual reasoning blocks', () => {
    const result = capReasoningText('x'.repeat(MAX_REASONING_PART_CHARS + 10))
    expect(result.truncated).toBe(true)
    expect(result.content).toContain('[Reasoning truncated]')
  })

  it('caps the accumulated persisted reasoning payload', () => {
    const parts = Array.from({ length: 4 }, (_, index) => ({
      id: `part-${index}`,
      step: index,
      kind: 'provider_reasoning' as const,
      content: 'x'.repeat(MAX_REASONING_PART_CHARS)
    }))
    const capped = capReasoningParts(parts)
    expect(capped.reduce((total, part) => total + part.content.length, 0)).toBeLessThanOrEqual(
      MAX_REASONING_TOTAL_CHARS
    )
  })
})

describe('reasoning persistence compatibility', () => {
  it('round-trips structured reasoning parts', () => {
    const parts = [
      {
        id: 'part-1',
        step: 1,
        kind: 'provider_summary' as const,
        content: 'Summary'
      }
    ]
    expect(parseReasoningParts(serializeReasoningParts(parts))).toEqual(parts)
  })

  it('maps legacy reasoning text to one display part', () => {
    expect(parseReasoningParts(null, 'Legacy reasoning')).toEqual([
      {
        id: 'legacy-reasoning',
        step: 0,
        kind: 'provider_reasoning',
        content: 'Legacy reasoning'
      }
    ])
  })
})

describe('provider reasoning continuation', () => {
  it('preserves GLM and MiMo reasoning but not DeepSeek reasoning', () => {
    expect(shouldPreserveReasoningContent('glm-5.1')).toBe(true)
    expect(shouldPreserveReasoningContent('mimo-v2.5-free')).toBe(true)
    expect(shouldPreserveReasoningContent('deepseek-reasoner')).toBe(false)
    expect(shouldPreserveReasoningContent('deepseek-v4-flash')).toBe(false)
  })
})
