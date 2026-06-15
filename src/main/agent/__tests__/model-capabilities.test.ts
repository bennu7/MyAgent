import { describe, expect, it } from 'vitest'
import { isModelVisionCapable, resolveModelTypeFromCapabilities } from '../model-capabilities'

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

  it('prioritizes explicit model type in availableModels over name heuristics (flip priority)', () => {
    // gemini ordinarily triggers vision heuristic, but if explicitly defined as type: text in availableModels, it should be false
    const textGemini = [{ name: 'gemini-text-model', type: 'text' }]
    expect(isModelVisionCapable('gemini-text-model', textGemini)).toBe(false)

    const visionGemini = [{ name: 'gemini-text-model', type: 'vision' }]
    expect(isModelVisionCapable('gemini-text-model', visionGemini)).toBe(true)
  })
})

describe('resolveModelTypeFromCapabilities', () => {
  it('correctly maps vision capability to vision type', () => {
    expect(resolveModelTypeFromCapabilities('["vision"]')).toBe('vision')
    expect(resolveModelTypeFromCapabilities('["vision", "audio"]')).toBe('vision')
  })

  it('maps empty or other capabilities to text type', () => {
    expect(resolveModelTypeFromCapabilities('[]')).toBe('text')
    expect(resolveModelTypeFromCapabilities('["audio"]')).toBe('text')
  })

  it('handles invalid json by falling back to text type', () => {
    expect(resolveModelTypeFromCapabilities('invalid-json')).toBe('text')
    expect(resolveModelTypeFromCapabilities('')).toBe('text')
  })
})
