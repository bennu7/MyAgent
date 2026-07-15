import { useGitChangesStore } from '@renderer/stores/git-changes-store'

export type { GitChangesBadgeSummary as GitChangesSummary } from '@renderer/types/git-changes'

/**
 * Badge summary derived from the shared git changes store.
 * Fetching and polling are handled by useGitChangesSync at the app shell level.
 */
export function useGitChangesSummary(projectPath?: string) {
  const summary = useGitChangesStore((s) => (s.projectPath === projectPath ? s.badgeSummary : null))

  return { summary }
}
