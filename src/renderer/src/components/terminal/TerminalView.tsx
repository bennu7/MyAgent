import { useProjects } from '../../hooks/useStores'
import { useTerminalSessions } from '../../hooks/terminal/useTerminalSessions'
import TerminalToolbar from './TerminalToolbar'
import TerminalTabs from './TerminalTabs'
import TerminalPane from './TerminalPane'

export default function TerminalView(): React.JSX.Element {
  const { activeProject } = useProjects()
  const {
    sessions,
    activeSessionId,
    setActiveSessionId,
    spawnSession,
    killSession,
    renameSession,
    refreshSessions
  } = useTerminalSessions(activeProject?.id)

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-background overflow-hidden">
      {/* Toolbar */}
      <TerminalToolbar
        projectId={activeProject?.id}
        activeSession={activeSession}
        onNewSession={() => spawnSession(activeProject?.path)}
        onKillSession={() => activeSessionId && killSession(activeSessionId)}
        onRefresh={refreshSessions}
      />

      {/* Tabs */}
      <TerminalTabs
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={setActiveSessionId}
        onCloseSession={killSession}
        onRenameSession={renameSession}
      />

      {/* Terminal Display */}
      <TerminalPane sessionId={activeSessionId} />
    </div>
  )
}
