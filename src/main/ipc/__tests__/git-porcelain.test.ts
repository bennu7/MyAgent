import { describe, it, expect } from 'vitest'
import { parsePorcelainLine } from '../git-porcelain'

describe('parsePorcelainLine', () => {
  it('parses staged paths when git emits one separator space', () => {
    const entry = parsePorcelainLine('M src/main.tsx')

    expect(entry).toEqual({
      path: 'src/main.tsx',
      kind: 'modified',
      staged: true,
      codes: 'M '
    })
  })

  it('parses staged paths when git emits two separator spaces', () => {
    const entry = parsePorcelainLine('M  bun.lock')

    expect(entry).toEqual({
      path: 'bun.lock',
      kind: 'modified',
      staged: true,
      codes: 'M '
    })
  })

  it('parses unstaged modified paths', () => {
    const entry = parsePorcelainLine(' M src/main.tsx')

    expect(entry).toEqual({
      path: 'src/main.tsx',
      kind: 'modified',
      staged: false,
      codes: ' M'
    })
  })

  it('parses untracked paths', () => {
    const entry = parsePorcelainLine('?? .workspace/memory.md')

    expect(entry).toEqual({
      path: '.workspace/memory.md',
      kind: 'untracked',
      staged: false,
      codes: '??'
    })
  })

  it('keeps the first character for root-level lockfiles', () => {
    const entry = parsePorcelainLine('M bun.lock')

    expect(entry?.path).toBe('bun.lock')
  })

  it('resolves rename targets', () => {
    const entry = parsePorcelainLine('R  old.ts -> src/new.ts')

    expect(entry?.path).toBe('src/new.ts')
  })
})
