import { describe, expect, it, vi } from 'vitest'

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(undefined),
      run: vi.fn()
    })
  }
}))

import { buildBoundedScopeWrapUpMessage } from '../runtime/helpers'

describe('runtime helper wrap-up messages', () => {
  it('tells bounded synthesis to prioritize active runtime evidence over inactive text', () => {
    const message = buildBoundedScopeWrapUpMessage({ useEnglish: false })

    expect(message).toContain('semua file target eksplisit')
    expect(message).toContain('logic executable yang aktif')
    expect(message).toContain('assignment aktif')
    expect(message).toContain('Konten inactive/terkomentar')
    expect(message).toContain('jangan gunakan kata ragu')
  })
})
