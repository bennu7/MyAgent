import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import type { WorkspaceDockTab } from '../../components/shell/RightWorkspaceDock'
import {
  clampPanelWidth,
  RIGHT_DOCK_DEFAULT_PX,
  RIGHT_DOCK_MAX_PX,
  RIGHT_DOCK_MIN_PX
} from '../../lib/panel-layout-defaults'

interface WorkspaceProject {
  id: string
  path: string
  name?: string
}

type TerminalSessionRow = Awaited<ReturnType<typeof window.api.terminal.list>>[number]

/** Live + restorable sessions for the right dock (Phase 13 M2). */
function dockSessions(list: TerminalSessionRow[]): TerminalSessionRow[] {
  return list.filter((s) => s.status === 'active' || s.status === 'detached')
}

function liveSessions(list: TerminalSessionRow[]): TerminalSessionRow[] {
  return list.filter((s) => s.status === 'active')
}

interface UseWorkspaceLayoutInput {
  activeProject: WorkspaceProject | null
}

/**
 * Manages the app-level right workspace dock (terminal panel): collapse state,
 * session selection, and panel resize persistence.
 */
export function useWorkspaceLayout({ activeProject }: UseWorkspaceLayoutInput) {
  const [showRightDock, setShowRightDock] = useState(false)
  const [embeddedSessionId, setEmbeddedSessionId] = useState<string | null>(null)
  /** Remember last dock terminal per project so A↔B switch does not reuse the wrong PTY. */
  const embeddedSessionByProjectRef = useRef<Record<string, string | null>>({})
  const [rightDockTab, setRightDockTab] = useState<WorkspaceDockTab>('terminal')
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<TerminalSessionRow[]>([])

  const rightDockPanelRef = useRef<PanelImperativeHandle>(null)
  const lastRightDockWidthRef = useRef(RIGHT_DOCK_DEFAULT_PX)

  const setEmbeddedForProject = useCallback(
    (projectId: string | undefined, sessionId: string | null) => {
      setEmbeddedSessionId(sessionId)
      if (projectId) {
        embeddedSessionByProjectRef.current[projectId] = sessionId
      }
    },
    []
  )

  const getRightDockOpenWidthPx = useCallback(() => {
    const width =
      lastRightDockWidthRef.current >= RIGHT_DOCK_MIN_PX
        ? lastRightDockWidthRef.current
        : RIGHT_DOCK_DEFAULT_PX
    return clampPanelWidth(width, RIGHT_DOCK_MIN_PX, RIGHT_DOCK_MAX_PX)
  }, [])

  const closeRightDock = useCallback(() => {
    const panel = rightDockPanelRef.current
    if (panel) {
      const width = panel.getSize().inPixels
      if (width >= RIGHT_DOCK_MIN_PX) {
        lastRightDockWidthRef.current = width
      }
      if (!panel.isCollapsed()) {
        panel.collapse()
      }
    }
    setShowRightDock(false)
    setEmbeddedSessionId(null)
  }, [])

  const openRightDock = useCallback(() => {
    const panel = rightDockPanelRef.current
    if (!panel) return

    panel.expand()
    const target = getRightDockOpenWidthPx()
    if (Math.abs(panel.getSize().inPixels - target) >= 1) {
      panel.resize(target)
    }
  }, [getRightDockOpenWidthPx])

  useEffect(() => {
    rightDockPanelRef.current?.collapse()
    setShowRightDock(false)
    setRightDockTab('terminal')
    lastRightDockWidthRef.current = RIGHT_DOCK_DEFAULT_PX

    const projectId = activeProject?.id
    if (!projectId) {
      setEmbeddedSessionId(null)
      return
    }

    // Restore this project's dock terminal (do not leak another project's session id).
    const remembered = embeddedSessionByProjectRef.current[projectId] ?? null
    setEmbeddedSessionId(remembered)

    void (async () => {
      try {
        const list = await window.api.terminal.list(projectId)
        const sessions = dockSessions(list)
        setActiveSessionsForSelect(sessions)

        if (remembered && sessions.some((s) => s.id === remembered)) {
          return
        }
        // Prefer a single live session; otherwise a single detached restore row.
        const live = liveSessions(list)
        const pick = live.length === 1 ? live[0].id : sessions.length === 1 ? sessions[0].id : null
        setEmbeddedForProject(projectId, pick)
      } catch (err) {
        console.error('Failed to restore terminal binding for project:', err)
        setEmbeddedForProject(projectId, null)
      }
    })()
  }, [activeProject?.id, setEmbeddedForProject])

  useLayoutEffect(() => {
    if (showRightDock) {
      openRightDock()
    }
  }, [showRightDock, openRightDock])

  /**
   * Resolves an active embedded terminal session when the Terminal tab needs one.
   * Spawns a session only when the dock is opened via terminal-specific flows.
   */
  const ensureTerminalSession = useCallback(async (): Promise<string | null> => {
    if (!activeProject?.id) return null

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const sessions = dockSessions(list)
      const live = liveSessions(list)

      let sessionId = embeddedSessionId
      if (!sessionId || !sessions.some((session) => session.id === sessionId)) {
        if (live.length === 0 && sessions.length === 0) {
          const newSession = await window.api.terminal.spawn({
            projectId: activeProject.id,
            cwd: activeProject.path
          })
          sessionId = newSession.id
          const updatedList = await window.api.terminal.list(activeProject.id)
          setActiveSessionsForSelect(dockSessions(updatedList))
        } else {
          // Prefer live PTY; fall back to first restorable detached session
          sessionId = (live[0] ?? sessions[0]).id
          setActiveSessionsForSelect(sessions)
        }
      } else {
        setActiveSessionsForSelect(sessions)
      }

      setEmbeddedForProject(activeProject.id, sessionId)
      return sessionId
    } catch (err) {
      console.error('Failed to ensure terminal session:', err)
      return null
    }
  }, [activeProject?.id, activeProject?.path, embeddedSessionId, setEmbeddedForProject])

  const openRightDockToTab = useCallback(
    async (tab: WorkspaceDockTab) => {
      if (!activeProject?.id) return

      setShowRightDock(true)
      setRightDockTab(tab)

      if (tab === 'terminal') {
        await ensureTerminalSession()
      }
    },
    [activeProject?.id, ensureTerminalSession]
  )

  const handleRightDockTabChange = useCallback((tab: WorkspaceDockTab) => {
    setRightDockTab(tab)
  }, [])

  const toggleRightDock = useCallback(async () => {
    if (showRightDock) {
      closeRightDock()
      return
    }

    if (!activeProject?.id) return

    if (rightDockTab === 'changes' || rightDockTab === 'health') {
      setShowRightDock(true)
      return
    }

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const sessions = dockSessions(list)
      const live = liveSessions(list)

      if (sessions.length === 0) {
        const newSession = await window.api.terminal.spawn({
          projectId: activeProject.id,
          cwd: activeProject.path
        })
        setEmbeddedForProject(activeProject.id, newSession.id)
        const updatedList = await window.api.terminal.list(activeProject.id)
        setActiveSessionsForSelect(dockSessions(updatedList))
        setShowRightDock(true)
      } else if (sessions.length === 1) {
        setEmbeddedForProject(activeProject.id, sessions[0].id)
        setActiveSessionsForSelect(sessions)
        setShowRightDock(true)
      } else {
        const remembered = embeddedSessionByProjectRef.current[activeProject.id]
        if (remembered && sessions.some((s) => s.id === remembered)) {
          setEmbeddedForProject(activeProject.id, remembered)
          setActiveSessionsForSelect(sessions)
          setShowRightDock(true)
        } else if (live.length === 1) {
          setEmbeddedForProject(activeProject.id, live[0].id)
          setActiveSessionsForSelect(sessions)
          setShowRightDock(true)
        } else {
          setActiveSessionsForSelect(sessions)
          setShowSelectModal(true)
        }
      }
    } catch (err) {
      console.error('Failed to toggle right workspace dock:', err)
    }
  }, [
    showRightDock,
    rightDockTab,
    activeProject?.id,
    activeProject?.path,
    closeRightDock,
    setEmbeddedForProject
  ])

  const openSessionPicker = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const list = await window.api.terminal.list(activeProject.id)
      setActiveSessionsForSelect(dockSessions(list))
      setShowSelectModal(true)
    } catch (err) {
      console.error('Failed to open terminal session picker:', err)
    }
  }, [activeProject?.id])

  const selectSession = useCallback(
    (sessionId: string) => {
      setEmbeddedForProject(activeProject?.id, sessionId)
      setRightDockTab('terminal')
      setShowRightDock(true)
      setShowSelectModal(false)
    },
    [activeProject?.id, setEmbeddedForProject]
  )

  const selectTerminalSession = useCallback(
    (sessionId: string) => {
      setEmbeddedForProject(activeProject?.id, sessionId)
      setShowRightDock(true)
    },
    [activeProject?.id, setEmbeddedForProject]
  )

  const refreshActiveSessions = useCallback(async () => {
    if (!activeProject?.id) return []
    const list = await window.api.terminal.list(activeProject.id)
    const sessions = dockSessions(list)
    setActiveSessionsForSelect(sessions)
    return sessions
  }, [activeProject?.id])

  /**
   * After respawning a detached session: switch dock to the new live PTY and refresh tabs.
   */
  const handleTerminalRespawned = useCallback(
    (newSessionId: string, _previousSessionId: string) => {
      setEmbeddedForProject(activeProject?.id, newSessionId)
      setRightDockTab('terminal')
      setShowRightDock(true)
      void refreshActiveSessions()
    },
    [activeProject?.id, setEmbeddedForProject, refreshActiveSessions]
  )

  useEffect(() => {
    if (showRightDock && activeProject?.id) {
      void refreshActiveSessions()
    }
  }, [showRightDock, activeProject?.id, refreshActiveSessions])

  const createSessionFromModal = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedForProject(activeProject.id, newSession.id)
      await refreshActiveSessions()
      setShowRightDock(true)
      setShowSelectModal(false)
    } catch (err) {
      console.error('Failed to spawn new session from modal:', err)
    }
  }, [activeProject?.id, activeProject?.path, refreshActiveSessions, setEmbeddedForProject])

  const addTerminalSession = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedForProject(activeProject.id, newSession.id)
      await refreshActiveSessions()
      setShowRightDock(true)
    } catch (err) {
      console.error('Failed to add terminal session:', err)
    }
  }, [activeProject?.id, activeProject?.path, refreshActiveSessions, setEmbeddedForProject])

  const killTerminalSession = useCallback(
    async (targetSessionId?: string) => {
      const sessionToKill = targetSessionId ?? embeddedSessionId
      if (!sessionToKill || !activeProject?.id) return
      try {
        await window.api.terminal.kill(sessionToKill)
        const activeSessions = await refreshActiveSessions()
        if (activeSessions.length === 0) {
          setEmbeddedForProject(activeProject.id, null)
          return
        }
        if (embeddedSessionId === sessionToKill) {
          setEmbeddedForProject(activeProject.id, activeSessions[0].id)
        }
      } catch (err) {
        console.error('Failed to kill terminal session:', err)
      }
    },
    [embeddedSessionId, activeProject?.id, refreshActiveSessions, setEmbeddedForProject]
  )

  const renameTerminalSession = useCallback(
    async (sessionId: string, title: string) => {
      const trimmed = title.trim()
      if (!trimmed) return
      try {
        await window.api.terminal.rename(sessionId, trimmed)
        await refreshActiveSessions()
      } catch (err) {
        console.error('Failed to rename terminal session:', err)
      }
    },
    [refreshActiveSessions]
  )

  const handleRightDockResize = useCallback((pixels: number) => {
    if (pixels >= RIGHT_DOCK_MIN_PX) {
      lastRightDockWidthRef.current = pixels
    }
  }, [])

  return {
    showRightDock,
    embeddedSessionId,
    rightDockTab,
    handleRightDockTabChange,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    rightDockPanelRef,
    toggleRightDock,
    openRightDockToTab,
    openSessionPicker,
    selectSession,
    selectTerminalSession,
    handleTerminalRespawned,
    createSessionFromModal,
    addTerminalSession,
    killTerminalSession,
    renameTerminalSession,
    closeRightDock,
    handleRightDockResize
  }
}
