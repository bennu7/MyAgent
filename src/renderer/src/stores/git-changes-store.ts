import { create } from 'zustand'
import type { GitChangesBadgeSummary, GitChangesSnapshot } from '@renderer/types/git-changes'

interface RefreshGitChangesInput {
  projectPath: string
}

interface GitChangesState {
  projectPath: string | null
  snapshot: GitChangesSnapshot | null
  badgeSummary: GitChangesBadgeSummary | null
  isLoading: boolean
  refresh: (input: RefreshGitChangesInput) => Promise<GitChangesSnapshot | null>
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
  isLoading: false,

  setProjectPath: (projectPath) => {
    if (get().projectPath === projectPath) return

    set({
      projectPath,
      snapshot: null,
      badgeSummary: null,
      isLoading: false
    })
  },

  clear: () => {
    set({ projectPath: null, snapshot: null, badgeSummary: null, isLoading: false })
  },

  refresh: async ({ projectPath }) => {
    if (!projectPath) {
      set({ snapshot: null, badgeSummary: null, isLoading: false })
      return null
    }

    if (inflightRefresh && inflightProjectPath === projectPath) {
      return inflightRefresh
    }

    set({ projectPath, isLoading: true })

    inflightProjectPath = projectPath
    inflightRefresh = (async () => {
      try {
        const result = await window.api.git.changes({ projectPath })
        if (get().projectPath === projectPath) {
          set({
            snapshot: result,
            badgeSummary: deriveBadgeSummary(projectPath, result),
            isLoading: false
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
            isLoading: false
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
