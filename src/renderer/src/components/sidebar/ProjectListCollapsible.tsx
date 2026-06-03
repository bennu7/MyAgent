import type { Project } from '../../stores/project-store'
import type { ChatSession } from '../../stores/chat-session-store'
import SessionItem from '../chat/SessionItem'
import ProjectRow from './ProjectRow'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { Collapsible, CollapsibleContent } from '../ui/collapsible'
import { Plus } from 'lucide-react'

interface Props {
  projects: Project[]
  activeProject: Project | null
  expandedProjectId: string | null
  onExpandedChange: (projectId: string | null) => void
  onSelectProject: (project: Project) => void
  onDeleteProject: (project: Project) => void
  onCreateProject: () => void
  sessions: ChatSession[]
  activeSessionId: string | null
  activeTab: string
  onTabChange: (tab: string) => void
  onSelectSession: (sessionId: string) => void
  onCreateSession: (projectId: string) => void
  onArchiveSession: (sessionId: string, projectId: string) => void
  onRenameSession: (sessionId: string, title: string) => void
}

export default function ProjectListCollapsible({
  projects,
  activeProject,
  expandedProjectId,
  onExpandedChange,
  onSelectProject,
  onDeleteProject,
  onCreateProject,
  sessions,
  activeSessionId,
  activeTab,
  onTabChange,
  onSelectSession,
  onCreateSession,
  onArchiveSession,
  onRenameSession
}: Props): React.JSX.Element {
  const handleOpenChange = (project: Project, open: boolean) => {
    if (open) {
      onExpandedChange(project.id)
      onSelectProject(project)
      onTabChange('chat')
    } else if (expandedProjectId === project.id) {
      onExpandedChange(null)
    }
  }

  if (projects.length === 0) {
    return (
      <div className="px-1">
        <button
          type="button"
          onClick={onCreateProject}
          className="text-xs text-muted-foreground italic hover:text-accent transition-colors"
        >
          + Create first project
        </button>
      </div>
    )
  }

  return (
    <div className="w-full space-y-0.5">
      {projects.map((project) => {
        const isActiveProject = activeProject?.id === project.id
        const isExpanded = expandedProjectId === project.id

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

              {isExpanded && isActiveProject && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        onCreateSession(project.id)
                        onTabChange('chat')
                      }}
                      className="absolute right-8 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground hover:bg-muted opacity-0 group-hover/item:opacity-100 z-10 cursor-pointer"
                      aria-label="New chat session"
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-[10px] px-2 py-1">
                    New chat session
                  </TooltipContent>
                </Tooltip>
              )}
            </div>

            <CollapsibleContent className="pt-0.5">
              {isActiveProject && (
                <div className="pl-3 pr-1 space-y-0.5">
                  {sessions.length === 0 ? (
                    <p className="text-[10px] text-muted-foreground italic px-2 py-1">
                      No chats yet
                    </p>
                  ) : (
                    sessions.map((session) => (
                      <SessionItem
                        key={session.id}
                        session={session}
                        isActive={activeTab === 'chat' && session.id === activeSessionId}
                        onSelect={() => {
                          onSelectSession(session.id)
                          onTabChange('chat')
                        }}
                        onDelete={() => onArchiveSession(session.id, project.id)}
                        onRename={(title) => onRenameSession(session.id, title)}
                      />
                    ))
                  )}
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </div>
  )
}
