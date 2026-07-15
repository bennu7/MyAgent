import { describe, expect, it } from 'vitest'
import { resolveChangesEditorId } from '../changes-external-editor'

describe('resolveChangesEditorId', () => {
  const editors = [
    { id: 'code', label: 'VS Code' },
    { id: 'cursor', label: 'Cursor' }
  ]

  it('prefers a stored editor when it is still installed', () => {
    expect(
      resolveChangesEditorId({
        editors,
        defaultEditorId: 'code',
        storedEditorId: 'cursor'
      })
    ).toBe('cursor')
  })

  it('falls back to the default editor when the stored choice is missing', () => {
    expect(
      resolveChangesEditorId({
        editors,
        defaultEditorId: 'code',
        storedEditorId: 'zed'
      })
    ).toBe('code')
  })

  it('falls back to the first detected editor when no default exists', () => {
    expect(
      resolveChangesEditorId({
        editors: [{ id: 'cursor', label: 'Cursor' }],
        defaultEditorId: null,
        storedEditorId: 'code'
      })
    ).toBe('cursor')
  })
})
