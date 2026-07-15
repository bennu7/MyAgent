import { describe, expect, it } from 'vitest'
import {
  buildFileDiffArgs,
  buildFileDiffFallbackArgs,
  resolveFileDiffScope
} from '../git-file-diff-scope'

describe('resolveFileDiffScope', () => {
  it('uses untracked scope for new files', () => {
    expect(
      resolveFileDiffScope({
        kind: 'untracked',
        codes: '??'
      })
    ).toBe('untracked')
  })

  it('uses staged scope for staged-only rows', () => {
    expect(
      resolveFileDiffScope({
        kind: 'modified',
        codes: 'M '
      })
    ).toBe('staged')
  })

  it('uses unstaged scope for worktree-only rows', () => {
    expect(
      resolveFileDiffScope({
        kind: 'modified',
        codes: ' M'
      })
    ).toBe('unstaged')
  })

  it('uses head scope when both index and worktree changed', () => {
    expect(
      resolveFileDiffScope({
        kind: 'modified',
        codes: 'MM'
      })
    ).toBe('head')
  })
})

describe('buildFileDiffArgs', () => {
  it('builds cached diff for staged-only files', () => {
    expect(
      buildFileDiffArgs({
        path: 'src/a.ts',
        kind: 'modified',
        codes: 'M '
      })
    ).toEqual(['diff', '--cached', '--no-color', '--', 'src/a.ts'])
  })

  it('builds worktree diff for unstaged files', () => {
    expect(
      buildFileDiffArgs({
        path: 'src/a.ts',
        kind: 'modified',
        codes: ' M'
      })
    ).toEqual(['diff', '--no-color', '--', 'src/a.ts'])
  })

  it('builds head diff when both sides changed', () => {
    expect(
      buildFileDiffArgs({
        path: 'src/a.ts',
        kind: 'modified',
        codes: 'MM'
      })
    ).toEqual(['diff', 'HEAD', '--no-color', '--', 'src/a.ts'])
  })

  it('forces text mode for lockfiles', () => {
    expect(
      buildFileDiffArgs({
        path: 'bun.lock',
        kind: 'modified',
        codes: 'M '
      })
    ).toEqual(['diff', '--cached', '--no-color', '--text', '--', 'bun.lock'])
  })
})

describe('buildFileDiffFallbackArgs', () => {
  it('falls back to head only for staged or unstaged primary scopes', () => {
    expect(
      buildFileDiffFallbackArgs({
        path: 'src/a.ts',
        kind: 'modified',
        codes: 'M '
      })
    ).toEqual(['diff', 'HEAD', '--no-color', '--', 'src/a.ts'])
  })

  it('skips fallback when head is already primary', () => {
    expect(
      buildFileDiffFallbackArgs({
        path: 'src/a.ts',
        kind: 'modified',
        codes: 'MM'
      })
    ).toBeNull()
  })
})
