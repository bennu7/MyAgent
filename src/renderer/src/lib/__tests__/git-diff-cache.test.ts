import { describe, expect, it } from 'vitest'
import { getDiffCacheKey, pruneDiffCacheMap } from '../git-diff-cache'
import type { FileDiffState, GitChangeEntry } from '@renderer/types/git-changes'

function change(overrides: Partial<GitChangeEntry> = {}): GitChangeEntry {
  return {
    path: 'src/a.ts',
    kind: 'modified',
    staged: false,
    codes: ' M',
    insertions: 1,
    deletions: 0,
    ...overrides
  }
}

const sampleDiff: FileDiffState = {
  diff: '+line',
  parsedLines: [],
  lineSummary: 'L1'
}

describe('getDiffCacheKey', () => {
  it('changes when staged status changes', () => {
    const unstaged = getDiffCacheKey(change({ staged: false }))
    const staged = getDiffCacheKey(change({ staged: true, codes: 'M ' }))
    expect(unstaged).not.toBe(staged)
  })
})

describe('pruneDiffCacheMap', () => {
  it('drops removed files and keeps unchanged entries', () => {
    const kept = change({ path: 'src/keep.ts' })
    const removed = change({ path: 'src/remove.ts' })
    const cache = {
      [getDiffCacheKey(kept)]: sampleDiff,
      [getDiffCacheKey(removed)]: sampleDiff
    }

    const pruned = pruneDiffCacheMap(cache, [kept])

    expect(Object.keys(pruned)).toHaveLength(1)
    expect(pruned[getDiffCacheKey(kept)]).toEqual(sampleDiff)
  })
})
