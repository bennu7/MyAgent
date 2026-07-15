import { create } from 'zustand'
import { getDiffCacheKey, pruneDiffCacheMap } from '@renderer/lib/git-diff-cache'
import type {
  FileDiffState,
  GitChangeEntry,
  GitChangesBadgeSummary,
  GitChangesSnapshot
} from '@renderer/types/git-changes'

interface RefreshGitChangesInput {
  projectPath: string
}

interface GitChangesState {
  projectPath: string | null
  snapshot: GitChangesSnapshot | null
  badgeSummary: GitChangesBadgeSummary | null
  diffCacheByProject: Record<string, Record<string, FileDiffState>>
  /** True only while loading the first snapshot for the active project */
  isLoading: boolean
  /** True during background refresh while a cached snapshot stays visible */
  isRefreshing: boolean
  refresh: (input: RefreshGitChangesInput) => Promise<GitChangesSnapshot | null>
  getCachedFileDiff: (projectPath: string, change: GitChangeEntry) => FileDiffState | undefined
  setCachedFileDiff: (input: {
    projectPath: string
    change: GitChangeEntry
    diff: FileDiffState
  }) => void
  clearFileDiffCache: (projectPath: string) => void
  setProjectPath: (projectPath: string | null) => void
  clear: () => void
}

function deriveBadgeSummary(
  projectPath: string | null,
  snapshot: GitChangesSnapshot | null
): GitChangesBadgeSummary | null {
  if (!projectPath || !snapshot || snapshot.error || !snapshot.branch || snapshot.count === 0) {
    return null
  }

  return {
    branch: snapshot.branch,
    count: snapshot.count,
    totalInsertions: snapshot.totalInsertions,
    totalDeletions: snapshot.totalDeletions
  }
}

let inflightRefresh: Promise<GitChangesSnapshot | null> | null = null
let inflightProjectPath: string | null = null

/**
 * Shared git working-tree snapshot for the input bar badge and Changes panel.
 * Deduplicates concurrent refresh calls for the same project path.
 */
export const useGitChangesStore = create<GitChangesState>((set, get) => ({
  projectPath: null,
  snapshot: null,
  badgeSummary: null,
  diffCacheByProject: {},
  isLoading: false,
  isRefreshing: false,

  getCachedFileDiff: (projectPath, change) => {
    const cache = get().diffCacheByProject[projectPath]
    if (!cache) return undefined
    return cache[getDiffCacheKey(change)]
  },

  setCachedFileDiff: ({ projectPath, change, diff }) => {
    const key = getDiffCacheKey(change)
    set((state) => ({
      diffCacheByProject: {
        ...state.diffCacheByProject,
        [projectPath]: {
          ...state.diffCacheByProject[projectPath],
          [key]: diff
        }
      }
    }))
  },

  clearFileDiffCache: (projectPath) => {
    set((state) => {
      if (!state.diffCacheByProject[projectPath]) return state
      const next = { ...state.diffCacheByProject }
      delete next[projectPath]
      return { diffCacheByProject: next }
    })
  },

  setProjectPath: (projectPath) => {
    if (get().projectPath === projectPath) return

    set({
      projectPath,
      snapshot: null,
      badgeSummary: null,
      isLoading: false,
      isRefreshing: false
    })
  },

  clear: () => {
    set({
      projectPath: null,
      snapshot: null,
      badgeSummary: null,
      diffCacheByProject: {},
      isLoading: false,
      isRefreshing: false
    })
  },

  refresh: async ({ projectPath }) => {
    if (!projectPath) {
      set({ snapshot: null, badgeSummary: null, isLoading: false, isRefreshing: false })
      return null
    }

    if (inflightRefresh && inflightProjectPath === projectPath) {
      return inflightRefresh
    }

    const hasCachedSnapshot =
      get().projectPath === projectPath && get().snapshot !== null && !get().snapshot?.error

    set({
      projectPath,
      isLoading: hasCachedSnapshot ? false : true,
      isRefreshing: hasCachedSnapshot
    })

    inflightProjectPath = projectPath
    inflightRefresh = (async () => {
      try {
        const result = await window.api.git.changes({ projectPath })
        if (get().projectPath === projectPath) {
          const prunedDiffCache = pruneDiffCacheMap(
            get().diffCacheByProject[projectPath] ?? {},
            result.changes
          )

          set({
            snapshot: result,
            badgeSummary: deriveBadgeSummary(projectPath, result),
            diffCacheByProject: {
              ...get().diffCacheByProject,
              [projectPath]: prunedDiffCache
            },
            isLoading: false,
            isRefreshing: false
          })
        }
        return result
      } catch {
        const fallback: GitChangesSnapshot = {
          branch: null,
          changes: [],
          count: 0,
          totalInsertions: 0,
          totalDeletions: 0,
          error: 'Failed to load git changes'
        }
        if (get().projectPath === projectPath) {
          set({
            snapshot: fallback,
            badgeSummary: null,
            isLoading: false,
            isRefreshing: false
          })
        }
        return fallback
      } finally {
        inflightRefresh = null
        inflightProjectPath = null
      }
    })()

    return inflightRefresh
  }
}))
