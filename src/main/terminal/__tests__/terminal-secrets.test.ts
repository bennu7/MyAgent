import { describe, it, expect } from 'vitest'
import { maskSecrets } from '../terminal-secrets'

describe('maskSecrets', () => {
  it('masks Gemini-style API keys', () => {
    const key = 'AIzaSy' + 'A'.repeat(35)
    expect(maskSecrets(`export KEY=${key}`)).toContain('[GEMINI_API_KEY_MASKED]')
    expect(maskSecrets(`export KEY=${key}`)).not.toContain(key)
  })

  it('masks sk- API keys', () => {
    const key = 'sk-' + 'x'.repeat(40)
    expect(maskSecrets(key)).toBe('[API_KEY_MASKED]')
  })

  it('leaves normal output untouched', () => {
    expect(maskSecrets('hello world')).toBe('hello world')
  })
})
