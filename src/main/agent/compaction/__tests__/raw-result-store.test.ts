import { describe, expect, it } from 'vitest'
import { RawResultStore, buildRawResultKey } from '../raw-result-store'

describe('RawResultStore', () => {
  it('stores and retrieves raw results by tool call ID', () => {
    const store = new RawResultStore()
    const result = { files: ['a.ts'], count: 1 }

    store.store('call-1', 'searchCode', result)

    expect(store.has('call-1')).toBe(true)
    expect(store.getRaw('call-1')).toBe(result)
    expect(store.get('call-1')).toEqual({
      raw: result,
      toolCallId: 'call-1',
      toolName: 'searchCode',
      storedAt: expect.any(String)
    })
  })

  it('returns undefined for missing keys', () => {
    const store = new RawResultStore()

    expect(store.has('missing')).toBe(false)
    expect(store.get('missing')).toBeUndefined()
    expect(store.getRaw('missing')).toBeUndefined()
  })

  it('tracks size correctly', () => {
    const store = new RawResultStore()

    expect(store.size).toBe(0)

    store.store('call-1', 'searchCode', { files: [] })
    expect(store.size).toBe(1)

    store.store('call-2', 'readFile', { content: 'hello' })
    expect(store.size).toBe(2)

    // Overwriting same key does not increase size
    store.store('call-1', 'searchCode', { files: ['updated'] })
    expect(store.size).toBe(2)
  })

  it('returns all entries via entries_list', () => {
    const store = new RawResultStore()
    store.store('call-1', 'searchCode', { files: [] })
    store.store('call-2', 'readFile', { content: 'x' })

    const entries = store.entries_list()
    expect(entries).toHaveLength(2)
    expect(entries.map((e) => e.toolCallId)).toEqual(['call-1', 'call-2'])
  })

  it('overwrites existing entry on same key', () => {
    const store = new RawResultStore()
    const first = { files: ['a.ts'] }
    const second = { files: ['b.ts', 'c.ts'] }

    store.store('call-1', 'searchCode', first)
    store.store('call-1', 'searchCode', second)

    expect(store.getRaw('call-1')).toBe(second)
    expect(store.size).toBe(1)
  })
})

describe('buildRawResultKey', () => {
  it('returns the tool call ID as-is', () => {
    expect(buildRawResultKey('call-123')).toBe('call-123')
  })
})
