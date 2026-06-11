import type { Project } from '../../stores/project-store'
import type { ChatSession } from '../../stores/chat-session-store'
import SessionItem from '../chat/SessionItem'
import ProjectRow from './ProjectRow'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Collapsible, CollapsibleContent } from '../ui/collapsible'
import { FolderPlus, Plus } from 'lucide-react'

interface Props {
  projects: Project[]
  activeProject: Project | null
  expandedProjectIds: Record<string, boolean>
  onExpandedChange: (projectId: string, open: boolean) => void
  onDeleteProject: (project: Project) => void
  onCreateProject: () => void
  sessionsByProject: Record<string, ChatSession[]>
  activeSessionId: string | null
  activeTab: string
  onSelectSession: (project: Project, sessionId: string) => void
  onCreateSession: (projectId: string) => void
  onArchiveSession: (sessionId: string, projectId: string) => void
  onRenameSession: (sessionId: string, title: string) => void
  modKeySymbol?: string
}

export default function ProjectListCollapsible({
  projects,
  activeProject,
  expandedProjectIds,
  onExpandedChange,
  onDeleteProject,
  onCreateProject,
  sessionsByProject,
  activeSessionId,
  activeTab,
  onSelectSession,
  onCreateSession,
  onArchiveSession,
  onRenameSession,
  modKeySymbol
}: Props): React.JSX.Element {
  const handleOpenChange = (project: Project, open: boolean) => {
    onExpandedChange(project.id, open)
  }

  if (projects.length === 0) {
    return (
      <div className="px-2 py-6">
        <button
          type="button"
          onClick={onCreateProject}
          className="group flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border px-3 py-5 text-center transition-colors hover:bg-foreground/[0.03] hover:border-foreground/20 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring/60"
        >
          <span className="flex size-9 items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground transition-colors group-hover:text-foreground">
            <FolderPlus className="size-4.5" />
          </span>
          <span className="text-xs font-medium text-foreground">Create your first project</span>
          <span className="text-[10px] text-muted-foreground">
            Projects keep your chats and context together
          </span>
        </button>
      </div>
    )
  }

  return (
    <div className="w-full space-y-0.5">
      {projects.map((project) => {
        const isActiveProject = activeProject?.id === project.id
        const isExpanded = !!expandedProjectIds[project.id]
        const projectSessions = sessionsByProject[project.id] || []

        return (
          <Collapsible
            key={project.id}
            open={isExpanded}
            onOpenChange={(open) => handleOpenChange(project, open)}
            className="group/collapsible"
          >
            <div className="relative group/item">
              <ProjectRow
                project={project}
                isActive={isActiveProject}
                onDelete={() => onDeleteProject(project)}
              />

              {isExpanded && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        onCreateSession(project.id)
                      }}
                      className="absolute right-8 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06] opacity-0 group-hover/item:opacity-100 z-10 cursor-pointer"
                      aria-label="New chat session"
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-[10px] px-2 py-1">
                    New chat session {isActiveProject && modKeySymbol ? `(${modKeySymbol}T)` : ''}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>

            <CollapsibleContent className="pt-0.5">
              <div className="pl-3 pr-1 space-y-0.5">
                {projectSessions.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onCreateSession(project.id)}
                    className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-[10px] italic text-muted-foreground transition-colors hover:bg-foreground/[0.035] hover:not-italic hover:text-foreground cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring/60"
                  >
                    <Plus className="size-3 shrink-0" />
                    Start a new chat
                  </button>
                ) : (
                  projectSessions.map((session) => (
                    <SessionItem
                      key={session.id}
                      session={session}
                      isActive={
                        activeTab === 'chat' && session.id === activeSessionId && isActiveProject
                      }
                      onSelect={() => {
                        onSelectSession(project, session.id)
                      }}
                      onDelete={() => onArchiveSession(session.id, project.id)}
                      onRename={(title) => onRenameSession(session.id, title)}
                    />
                  ))
                )}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </div>
  )
}
