import { useEffect } from 'react'
import { useGitChangesStore } from '@renderer/stores/git-changes-store'

const DEFAULT_POLL_INTERVAL_MS = 20_000

interface UseGitChangesSyncInput {
  projectPath?: string
  pollIntervalMs?: number
}

/**
 * Keeps the shared git changes store in sync with the active project.
 * Mount once at the app shell level to avoid duplicate polling/fetching.
 */
export function useGitChangesSync({
  projectPath,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS
}: UseGitChangesSyncInput): void {
  const setProjectPath = useGitChangesStore((s) => s.setProjectPath)
  const refresh = useGitChangesStore((s) => s.refresh)

  useEffect(() => {
    if (!projectPath) {
      setProjectPath(null)
      return
    }

    setProjectPath(projectPath)
    void refresh({ projectPath })
  }, [projectPath, setProjectPath, refresh])

  useEffect(() => {
    if (!pollIntervalMs || !projectPath) return

    const id = window.setInterval(() => {
      void refresh({ projectPath })
    }, pollIntervalMs)

    return () => window.clearInterval(id)
  }, [pollIntervalMs, projectPath, refresh])

  useEffect(() => {
    if (!projectPath) return

    const onFocus = () => {
      void refresh({ projectPath })
    }

    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [projectPath, refresh])
}
