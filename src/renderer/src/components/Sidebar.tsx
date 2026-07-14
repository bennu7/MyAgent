import { useState, useEffect, useCallback } from 'react'
import { useProjects } from '../hooks/useStores'
import ProjectCreateModal from './ProjectCreateModal'
import DeleteProjectModal from './DeleteProjectModal'
import { useChatSessionStore } from '../stores/chat-session-store'
import ProjectListCollapsible from './sidebar/ProjectListCollapsible'
import SidebarNavItem from './sidebar/SidebarNavItem'
import { Button } from './ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip'
import {
  Plus,
  Terminal,
  FileText,
  Settings,
  AlertTriangle,
  ChevronRight,
  PanelLeftClose
} from 'lucide-react'
import type { Project } from '../stores/project-store'

interface Props {
  activeTab: string
  onTabChange: (tab: string) => void
  onOpenSettings: () => void
  hasApiKey: boolean
  isCollapsed: boolean
  onCollapse: () => void
  showRightDock?: boolean
  onToggleRightDock?: () => void
}

export default function Sidebar({
  activeTab,
  onTabChange,
  onOpenSettings,
  hasApiKey,
  isCollapsed,
  onCollapse,
  showRightDock = false,
  onToggleRightDock
}: Props): React.JSX.Element {
  const { projects, activeProject, setActiveProject, deleteProject } = useProjects()

  const {
    sessionsByProject,
    activeSessionId,
    loadSessions,
    loadSessionsForProject,
    setActiveSessionId,
    createSession,
    deleteSession,
    renameSession
  } = useChatSessionStore()

  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null)
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>(() => {
    return activeProject?.id ? { [activeProject.id]: true } : {}
  })

  useEffect(() => {
    if (activeProject?.id) {
      setExpandedProjectIds((prev) => ({
        ...prev,
        [activeProject.id]: true
      }))
      loadSessions(activeProject.id)
    }
  }, [activeProject?.id, loadSessions])

  const isMac = navigator.userAgent.toLowerCase().includes('mac')
  const modKeySymbol = isMac ? '⌘' : 'Ctrl+'

  const handleToggleProjectExpanded = useCallback(
    (projectId: string, open: boolean) => {
      setExpandedProjectIds((prev) => ({
        ...prev,
        [projectId]: open
      }))
      if (open) {
        loadSessionsForProject(projectId)
      }
    },
    [loadSessionsForProject]
  )

  const handleSelectSession = useCallback(
    (project: Project, sessionId: string) => {
      setActiveProject(project)
      setActiveSessionId(sessionId)
      onTabChange('chat')
    },
    [setActiveProject, setActiveSessionId, onTabChange]
  )

  const handleCreateSession = useCallback(
    async (projectId: string) => {
      const project = projects.find((p) => p.id === projectId)
      if (project) {
        setActiveProject(project)
      }
      await createSession(projectId)
      onTabChange('chat')
    },
    [projects, setActiveProject, createSession, onTabChange]
  )

  // Listen for keyboard shortcuts (Cmd/Ctrl + N for project, Cmd/Ctrl + T for session)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isModifier = e.metaKey || e.ctrlKey
      if (isModifier && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setShowCreateModal(true)
      } else if (isModifier && e.key.toLowerCase() === 't') {
        if (activeProject?.id) {
          e.preventDefault()
          void handleCreateSession(activeProject.id)
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeProject?.id, handleCreateSession])

  const handleDeleteProjectRequest = (project: Project) => {
    setProjectToDelete(project)
    setShowDeleteModal(true)
  }

  const handleArchiveSession = async (sessionId: string, projectId: string) => {
    await deleteSession(sessionId, projectId)
  }

  return (
    <aside className="shell-sidebar w-full h-full border-r border-border flex flex-col overflow-hidden">
      {/* Logo */}
      <div
        className={`px-4 border-b border-border flex items-center justify-between shrink-0 select-none ${
          isMac ? 'pt-[30px] h-[76px]' : 'h-[53px]'
        }`}
        style={{ WebkitAppRegion: 'drag' } as any}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-accent to-accent/70 flex items-center justify-center text-white font-bold text-xs shadow-sm shadow-accent/20 shrink-0 select-none">
            M
          </div>
          {!isCollapsed && (
            <span className="font-semibold text-foreground text-sm tracking-tight truncate animate-in fade-in slide-in-from-left-1 duration-300">
              MyAgent
            </span>
          )}
        </div>

        {!isCollapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onCollapse}
                aria-label="Collapse sidebar"
                style={{ WebkitAppRegion: 'no-drag' } as any}
                className="text-muted-foreground/70 hover:text-foreground shrink-0 cursor-pointer"
              >
                <PanelLeftClose className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="text-[10px] px-2 py-1">
              Hide sidebar ({modKeySymbol}B)
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* API Key warning */}
      {!hasApiKey && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="group mx-3 mt-3 flex items-center gap-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 p-2.5 text-left transition-colors hover:bg-amber-500/15 shrink-0 outline-none focus-visible:ring-1 focus-visible:ring-amber-500/40"
        >
          <AlertTriangle className="size-4 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-amber-400">API key not configured</p>
            <p className="text-[10px] text-amber-400/60">Click to set up a provider</p>
          </div>
          <ChevronRight className="size-3.5 shrink-0 text-amber-400/50 transition-transform group-hover:translate-x-0.5" />
        </button>
      )}

      {/* Project list + nested chat sessions */}
      <div className="flex flex-col flex-1 min-h-0 border-b border-border">
        <div className="px-3 pt-3 pb-1.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <label className="text-[10px] uppercase tracking-wider text-muted-foreground/80 font-medium">
              Projects
            </label>
            {projects.length > 0 && (
              <span className="rounded-full bg-foreground/[0.07] px-1.5 text-[10px] font-medium leading-4 text-muted-foreground">
                {projects.length}
              </span>
            )}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setShowCreateModal(true)}
                aria-label="Create new project"
                className="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] cursor-pointer"
              >
                <Plus className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className="text-[10px] px-2 py-1">
              Create new project ({modKeySymbol}N)
            </TooltipContent>
          </Tooltip>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 scrollbar-thin">
          <ProjectListCollapsible
            projects={projects}
            activeProject={activeProject}
            expandedProjectIds={expandedProjectIds}
            onExpandedChange={handleToggleProjectExpanded}
            onDeleteProject={handleDeleteProjectRequest}
            onCreateProject={() => setShowCreateModal(true)}
            sessionsByProject={sessionsByProject}
            activeSessionId={activeSessionId}
            activeTab={activeTab}
            onSelectSession={handleSelectSession}
            onCreateSession={handleCreateSession}
            onArchiveSession={handleArchiveSession}
            onRenameSession={renameSession}
            modKeySymbol={modKeySymbol}
          />
        </div>
      </div>

      {/* Navigation */}
      <nav className="px-2 pt-2 pb-1 shrink-0">
        <p className="px-3 pb-1 text-[10px] uppercase tracking-wider text-muted-foreground/80 font-medium">
          Workspace
        </p>
        <div className="space-y-0.5">
          <SidebarNavItem
            icon={Terminal}
            label="Terminal"
            active={showRightDock}
            onClick={() => onToggleRightDock?.()}
          />
          <SidebarNavItem
            icon={FileText}
            label="Artifacts"
            active={activeTab === 'artifacts'}
            onClick={() => onTabChange('artifacts')}
          />
        </div>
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
            setExpandedProjectIds((prev) => {
              const updated = { ...prev }
              delete updated[projectToDelete.id]
              return updated
            })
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
