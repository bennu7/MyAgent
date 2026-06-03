import { useState, useEffect } from 'react'
import { useProjects } from '../hooks/useStores'
import ProjectCreateModal from './ProjectCreateModal'
import DeleteProjectModal from './DeleteProjectModal'
import { useChatSessionStore } from '../stores/chat-session-store'
import ProjectListCollapsible from './sidebar/ProjectListCollapsible'
import SidebarNavItem from './sidebar/SidebarNavItem'
import { Button } from './ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip'
import { Plus, Terminal, FileText, Settings } from 'lucide-react'
import type { Project } from '../stores/project-store'

interface Props {
  activeTab: string
  onTabChange: (tab: string) => void
  onOpenSettings: () => void
  hasApiKey: boolean
  isCollapsed: boolean
  onCollapse: () => void
}

export default function Sidebar({
  activeTab,
  onTabChange,
  onOpenSettings,
  hasApiKey,
  isCollapsed,
  onCollapse
}: Props): React.JSX.Element {
  const { projects, activeProject, setActiveProject, deleteProject } = useProjects()

  const {
    sessions,
    activeSessionId,
    loadSessions,
    setActiveSessionId,
    createSession,
    deleteSession,
    renameSession
  } = useChatSessionStore()

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(
    activeProject?.id ?? null
  )

  useEffect(() => {
    if (activeProject?.id) {
      setExpandedProjectId(activeProject.id)
      loadSessions(activeProject.id)
    }
  }, [activeProject?.id, loadSessions])

  const handleSelectProject = (project: Project) => {
    setActiveProject(project)
    loadSessions(project.id)
  }

  const handleDeleteProjectRequest = (project: Project) => {
    setProjectToDelete(project)
    setShowDeleteModal(true)
  }

  return (
    <aside className="w-full h-full bg-panel/60 border-r border-border flex flex-col overflow-hidden">
      {/* Logo */}
      <div className="p-4 border-b border-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 overflow-hidden">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-accent to-accent/70 flex items-center justify-center text-white font-bold text-xs shadow-md shadow-accent/20 shrink-0">
            M
          </div>
          {!isCollapsed && (
            <span className="font-semibold text-foreground text-sm truncate animate-in fade-in duration-300">
              MyAgent
            </span>
          )}
        </div>

        {!isCollapsed && (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onCollapse}
            title="Sembunyikan Sidebar"
            className="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="M16 15l-3-3 3-3" />
            </svg>
          </Button>
        )}
      </div>

      {/* API Key warning */}
      {!hasApiKey && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="mx-3 mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-left transition-colors hover:bg-amber-500/15 shrink-0"
        >
          <p className="text-xs text-amber-400 font-medium">⚠ API Key not configured</p>
          <p className="text-[10px] text-amber-400/60 mt-0.5">Click to configure</p>
        </button>
      )}

      {/* Project list + nested chat sessions */}
      <div className="flex flex-col flex-1 min-h-0 border-b border-border">
        <div className="px-3 pt-3 pb-1.5 flex items-center justify-between shrink-0">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
            Project
          </label>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setShowCreateModal(true)}
                aria-label="Create new project"
                className="text-muted-foreground hover:text-accent hover:bg-muted cursor-pointer"
              >
                <Plus className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="text-[10px] px-2 py-1">
              Create new project
            </TooltipContent>
          </Tooltip>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 scrollbar-thin">
          <ProjectListCollapsible
            projects={projects}
            activeProject={activeProject}
            expandedProjectId={expandedProjectId}
            onExpandedChange={setExpandedProjectId}
            onSelectProject={handleSelectProject}
            onDeleteProject={handleDeleteProjectRequest}
            onCreateProject={() => setShowCreateModal(true)}
            sessions={sessions}
            activeSessionId={activeSessionId}
            activeTab={activeTab}
            onTabChange={onTabChange}
            onSelectSession={setActiveSessionId}
            onCreateSession={(projectId) => createSession(projectId)}
            onArchiveSession={(sessionId, projectId) => deleteSession(sessionId, projectId)}
            onRenameSession={renameSession}
          />
        </div>
      </div>

      {/* Navigation */}
      <nav className="p-2 space-y-0.5 shrink-0">
        <SidebarNavItem
          icon={Terminal}
          label="Terminal"
          active={activeTab === 'terminal'}
          onClick={() => onTabChange('terminal')}
        />
        <SidebarNavItem
          icon={FileText}
          label="Artifacts"
          active={activeTab === 'artifacts'}
          onClick={() => onTabChange('artifacts')}
        />
      </nav>

      {/* Settings */}
      <div className="p-2 border-t border-border shrink-0">
        <SidebarNavItem icon={Settings} label="Settings" active={false} onClick={onOpenSettings} />
      </div>

      <ProjectCreateModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} />

      <DeleteProjectModal
        isOpen={showDeleteModal}
        project={projectToDelete}
        onConfirm={async () => {
          if (projectToDelete?.id) {
            await deleteProject(projectToDelete.id)
            setExpandedProjectId(activeProject?.id ?? null)
          }
        }}
        onCancel={() => {
          setShowDeleteModal(false)
          setProjectToDelete(null)
        }}
      />
    </aside>
  )
}
