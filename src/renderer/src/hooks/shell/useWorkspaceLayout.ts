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
  const [rightDockTab, setRightDockTab] = useState<WorkspaceDockTab>('terminal')
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<TerminalSessionRow[]>([])

  const rightDockPanelRef = useRef<PanelImperativeHandle>(null)
  const lastRightDockWidthRef = useRef(RIGHT_DOCK_DEFAULT_PX)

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
    setRightDockTab('terminal')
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
    setEmbeddedSessionId(null)
    setRightDockTab('terminal')
    lastRightDockWidthRef.current = RIGHT_DOCK_DEFAULT_PX
  }, [activeProject?.id])

  useLayoutEffect(() => {
    if (showRightDock && embeddedSessionId) {
      void openRightDock()
    }
  }, [showRightDock, embeddedSessionId, openRightDock])

  /**
   * Ensures the right dock is open with an embedded terminal session.
   * Picks the current session when possible, otherwise the first active session.
   */
  const ensureRightDockOpen = useCallback(async (): Promise<boolean> => {
    if (!activeProject?.id) return false

    if (showRightDock && embeddedSessionId) {
      return true
    }

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')

      let sessionId = embeddedSessionId
      if (!sessionId || !activeSessions.some((session) => session.id === sessionId)) {
        if (activeSessions.length === 0) {
          const newSession = await window.api.terminal.spawn({
            projectId: activeProject.id,
            cwd: activeProject.path
          })
          sessionId = newSession.id
          const updatedList = await window.api.terminal.list(activeProject.id)
          setActiveSessionsForSelect(updatedList.filter((s) => s.status === 'active'))
        } else {
          sessionId = activeSessions[0].id
          setActiveSessionsForSelect(activeSessions)
        }
      } else {
        setActiveSessionsForSelect(activeSessions)
      }

      setEmbeddedSessionId(sessionId)
      setShowRightDock(true)
      return true
    } catch (err) {
      console.error('Failed to open right workspace dock:', err)
      return false
    }
  }, [activeProject?.id, activeProject?.path, showRightDock, embeddedSessionId])

  const openRightDockToTab = useCallback(
    async (tab: WorkspaceDockTab) => {
      const opened = await ensureRightDockOpen()
      if (opened) {
        setRightDockTab(tab)
      }
    },
    [ensureRightDockOpen]
  )

  const toggleRightDock = useCallback(async () => {
    if (showRightDock) {
      closeRightDock()
      return
    }

    if (!activeProject?.id) return

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')

      if (activeSessions.length === 0) {
        const newSession = await window.api.terminal.spawn({
          projectId: activeProject.id,
          cwd: activeProject.path
        })
        setEmbeddedSessionId(newSession.id)
        const updatedList = await window.api.terminal.list(activeProject.id)
        setActiveSessionsForSelect(updatedList.filter((s) => s.status === 'active'))
        setRightDockTab('terminal')
        setShowRightDock(true)
      } else if (activeSessions.length === 1) {
        setEmbeddedSessionId(activeSessions[0].id)
        setActiveSessionsForSelect(activeSessions)
        setRightDockTab('terminal')
        setShowRightDock(true)
      } else {
        setActiveSessionsForSelect(activeSessions)
        setShowSelectModal(true)
      }
    } catch (err) {
      console.error('Failed to toggle right workspace dock:', err)
    }
  }, [showRightDock, activeProject?.id, activeProject?.path, closeRightDock])

  const openSessionPicker = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')
      setActiveSessionsForSelect(activeSessions)
      setShowSelectModal(true)
    } catch (err) {
      console.error('Failed to open terminal session picker:', err)
    }
  }, [activeProject?.id])

  const selectSession = useCallback((sessionId: string) => {
    setEmbeddedSessionId(sessionId)
    setRightDockTab('terminal')
    setShowRightDock(true)
    setShowSelectModal(false)
  }, [])

  const selectTerminalSession = useCallback((sessionId: string) => {
    setEmbeddedSessionId(sessionId)
    setShowRightDock(true)
  }, [])

  const refreshActiveSessions = useCallback(async () => {
    if (!activeProject?.id) return []
    const list = await window.api.terminal.list(activeProject.id)
    const activeSessions = list.filter((s) => s.status === 'active')
    setActiveSessionsForSelect(activeSessions)
    return activeSessions
  }, [activeProject?.id])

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
      setEmbeddedSessionId(newSession.id)
      await refreshActiveSessions()
      setShowRightDock(true)
      setShowSelectModal(false)
    } catch (err) {
      console.error('Failed to spawn new session from modal:', err)
    }
  }, [activeProject?.id, activeProject?.path, refreshActiveSessions])

  const addTerminalSession = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedSessionId(newSession.id)
      await refreshActiveSessions()
      setShowRightDock(true)
    } catch (err) {
      console.error('Failed to add terminal session:', err)
    }
  }, [activeProject?.id, activeProject?.path, refreshActiveSessions])

  const killTerminalSession = useCallback(
    async (targetSessionId?: string) => {
      const sessionToKill = targetSessionId ?? embeddedSessionId
      if (!sessionToKill || !activeProject?.id) return
      try {
        await window.api.terminal.kill(sessionToKill)
        const activeSessions = await refreshActiveSessions()
        if (activeSessions.length === 0) {
          setEmbeddedSessionId(null)
          closeRightDock()
          return
        }
        if (embeddedSessionId === sessionToKill) {
          setEmbeddedSessionId(activeSessions[0].id)
        }
      } catch (err) {
        console.error('Failed to kill terminal session:', err)
      }
    },
    [embeddedSessionId, activeProject?.id, refreshActiveSessions, closeRightDock]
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
    setRightDockTab,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    rightDockPanelRef,
    toggleRightDock,
    openRightDockToTab,
    openSessionPicker,
    selectSession,
    selectTerminalSession,
    createSessionFromModal,
    addTerminalSession,
    killTerminalSession,
    renameTerminalSession,
    closeRightDock,
    handleRightDockResize
  }
}
