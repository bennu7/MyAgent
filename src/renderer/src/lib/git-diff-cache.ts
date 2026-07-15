import type { FileDiffState, GitChangeEntry } from '@renderer/types/git-changes'

/**
 * Stable cache key for a file diff entry. Includes porcelain codes and staged
 * state so refreshes invalidate entries when git status changes.
 */
export function getDiffCacheKey(change: GitChangeEntry): string {
  return `${change.path}::${change.codes}::${change.staged ? '1' : '0'}::${change.kind}`
}

/**
 * Keeps only diff cache rows that still match the current git change list.
 */
export function pruneDiffCacheMap(
  cache: Record<string, FileDiffState>,
  changes: GitChangeEntry[]
): Record<string, FileDiffState> {
  const next: Record<string, FileDiffState> = {}

  for (const change of changes) {
    const key = getDiffCacheKey(change)
    const cached = cache[key]
    if (cached) {
      next[key] = cached
    }
  }

  return next
}
