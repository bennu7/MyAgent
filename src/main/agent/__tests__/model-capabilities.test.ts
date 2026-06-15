import { describe, expect, it } from 'vitest'
import { isModelVisionCapable } from '../model-capabilities'

describe('isModelVisionCapable', () => {
  it('correctly identifies vision models by name substrings', () => {
    expect(isModelVisionCapable('gemini-2.5-flash')).toBe(true)
    expect(isModelVisionCapable('gpt-4o-mini')).toBe(true)
    expect(isModelVisionCapable('claude-3-5-sonnet')).toBe(true)
    expect(isModelVisionCapable('mimo-v2.5-free')).toBe(true)
    expect(isModelVisionCapable('pixtral-12b')).toBe(true)
    expect(isModelVisionCapable('llama-3.2-11b-vision')).toBe(true)
  })

  it('correctly identifies text-only models as not vision capable', () => {
    expect(isModelVisionCapable('o1-mini')).toBe(false)
    expect(isModelVisionCapable('o3-mini')).toBe(false)
    expect(isModelVisionCapable('deepseek-r1')).toBe(false)
    expect(isModelVisionCapable('llama-3-70b')).toBe(false)
  })

  it('checks availableModels list if name matches type', () => {
    const available = [{ name: 'custom-model', type: 'vision' }]
    expect(isModelVisionCapable('custom-model', available)).toBe(true)

    const textAvailable = [{ name: 'custom-model', type: 'text' }]
    expect(isModelVisionCapable('custom-model', textAvailable)).toBe(false)
  })
})
