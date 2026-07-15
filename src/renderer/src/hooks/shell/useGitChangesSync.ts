import { useEffect, useRef } from 'react'
import { useGitChangesStore } from '@renderer/stores/git-changes-store'

const POLL_INTERVAL_DOCK_OPEN_MS = 20_000
const POLL_INTERVAL_DOCK_CLOSED_MS = 60_000
const FOCUS_DEBOUNCE_MS = 300

const WORKSPACE_MUTATING_TOOLS = new Set([
  'createFile',
  'editFile',
  'patchFile',
  'moveFile',
  'createFolder',
  'createFolders',
  'createFiles',
  'deleteFolder',
  'deleteFile',
  'gitAdd',
  'gitCommit',
  'terminal_exec',
  'terminal_send_input'
])

interface UseGitChangesSyncInput {
  projectPath?: string
  /** When false, polling slows down because git UI is not visible */
  isDockOpen?: boolean
}

/**
 * Keeps the shared git changes store in sync with the active project.
 * Mount once at the app shell level to avoid duplicate polling/fetching.
 */
export function useGitChangesSync({
  projectPath,
  isDockOpen = false
}: UseGitChangesSyncInput): void {
  const setProjectPath = useGitChangesStore((s) => s.setProjectPath)
  const refresh = useGitChangesStore((s) => s.refresh)
  const focusDebounceRef = useRef<number | null>(null)

  useEffect(() => {
    if (!projectPath) {
      setProjectPath(null)
      return
    }

    setProjectPath(projectPath)
    void refresh({ projectPath })
  }, [projectPath, setProjectPath, refresh])

  useEffect(() => {
    if (!projectPath) return

    const pollIntervalMs = isDockOpen ? POLL_INTERVAL_DOCK_OPEN_MS : POLL_INTERVAL_DOCK_CLOSED_MS
    const id = window.setInterval(() => {
      void refresh({ projectPath })
    }, pollIntervalMs)

    return () => window.clearInterval(id)
  }, [isDockOpen, projectPath, refresh])

  useEffect(() => {
    if (!projectPath) return

    const scheduleRefresh = () => {
      if (focusDebounceRef.current !== null) {
        window.clearTimeout(focusDebounceRef.current)
      }

      focusDebounceRef.current = window.setTimeout(() => {
        focusDebounceRef.current = null
        void refresh({ projectPath })
      }, FOCUS_DEBOUNCE_MS)
    }

    window.addEventListener('focus', scheduleRefresh)
    return () => {
      window.removeEventListener('focus', scheduleRefresh)
      if (focusDebounceRef.current !== null) {
        window.clearTimeout(focusDebounceRef.current)
        focusDebounceRef.current = null
      }
    }
  }, [projectPath, refresh])

  useEffect(() => {
    if (!projectPath) return

    const refreshGitChanges = () => {
      void refresh({ projectPath })
    }

    const unsubscribeStreamEnd = window.api.agent.onStreamEnd(() => {
      refreshGitChanges()
    })

    const unsubscribeToolComplete = window.api.agent.onToolCallComplete((payload) => {
      if (payload.status !== 'completed') return
      if (!WORKSPACE_MUTATING_TOOLS.has(payload.toolName)) return
      refreshGitChanges()
    })

    return () => {
      unsubscribeStreamEnd()
      unsubscribeToolComplete()
    }
  }, [projectPath, refresh])
}
