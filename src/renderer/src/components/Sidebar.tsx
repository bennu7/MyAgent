import { useState, useEffect } from 'react'
import { useProjects } from '../hooks/useStores'
import ProjectCreateModal from './ProjectCreateModal'
import DeleteProjectModal from './DeleteProjectModal'
import { useChatSessionStore } from '../stores/chat-session-store'
import SessionItem from './chat/SessionItem'
import { Button } from './ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from './ui/tooltip'
import { Plus } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './ui/accordion'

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
  const [projectToDelete, setProjectToDelete] = useState<typeof activeProject>(null)
  const [chatExpanded, setChatExpanded] = useState(true)

  // Load chat sessions when activeProject changes
  useEffect(() => {
    if (activeProject?.id) {
      loadSessions(activeProject.id)
    }
  }, [activeProject?.id, loadSessions])

  return (
    <aside className="w-full h-full bg-panel/60 border-r border-border flex flex-col overflow-hidden">
      {/* Logo */}
      <div className="p-4 border-b border-border flex items-center justify-between">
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
          onClick={onOpenSettings}
          className="mx-3 mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-left transition-colors hover:bg-amber-500/15"
        >
          <p className="text-xs text-amber-400 font-medium">⚠ API Key not configured</p>
          <p className="text-[10px] text-amber-400/60 mt-0.5">Click to configure</p>
        </button>
      )}

      {/* Project selector */}
      <div className="p-3 border-b border-border">
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
            Project
          </label>
          <button
            onClick={() => setShowCreateModal(true)}
            title="Create new project"
            className="w-4 h-4 rounded flex items-center justify-center text-muted-foreground hover:text-accent hover:bg-muted transition-colors text-xs font-bold"
          >
            +
          </button>
        </div>
        {projects.length > 0 ? (
          <div className="flex gap-2">
            <select
              value={activeProject?.id || ''}
              onChange={(e) => {
                const p = projects.find((proj) => proj.id === e.target.value)
                setActiveProject(p || null)
              }}
              className="flex-1 px-2 py-1.5 rounded-lg bg-background border border-border text-sm text-foreground focus:outline-none focus:border-accent cursor-pointer"
            >
              {projects.length < 1 && <option value="">Select project...</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {activeProject && (
              <button
                onClick={() => {
                  setProjectToDelete(activeProject)
                  setShowDeleteModal(true)
                }}
                title="Delete project"
                className="px-2 py-1.5 rounded-lg bg-background border border-border text-muted-foreground hover:text-destructive hover:border-destructive/30 hover:bg-destructive/5 transition-colors text-xs font-bold"
              >
                🗑️
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={() => setShowCreateModal(true)}
            className="text-xs text-muted-foreground italic hover:text-accent transition-colors"
          >
            + Create first project
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-2 space-y-1.5 overflow-y-auto">
        {/* Accordion Chat */}
        <Accordion
          type="single"
          collapsible
          value={chatExpanded ? 'chat' : ''}
          onValueChange={(val) => setChatExpanded(val === 'chat')}
          className="w-full border-none"
        >
          <AccordionItem value="chat" className="border-none">
            <div className="relative group flex items-center">
              <AccordionTrigger
                onClick={() => onTabChange('chat')}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all text-left hover:no-underline focus-visible:ring-0 [&[data-state=open]>svg:last-child]:rotate-0 [&_svg:last-child]:-rotate-90 [&_svg:last-child]:transition-transform [&_svg:last-child]:duration-200 [&_svg:last-child]:mr-6 [&_svg:last-child]:size-3.5 [&_svg:last-child]:translate-y-0 ${
                  activeTab === 'chat'
                    ? 'bg-accent/10 text-accent font-medium'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-2.5 flex-1">
                  <span className="text-base">💬</span>
                  <span>Chat</span>
                </div>
              </AccordionTrigger>

              {activeProject && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={(e) => {
                        e.stopPropagation()
                        createSession(activeProject.id)
                        onTabChange('chat')
                        setChatExpanded(true)
                      }}
                      className="absolute right-2 top-1.5 w-5 h-5 text-muted-foreground hover:text-foreground hover:bg-muted transition-opacity opacity-0 group-hover:opacity-100 flex items-center justify-center cursor-pointer z-10"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="text-[10px] px-2 py-1">
                    New Chat Session
                  </TooltipContent>
                </Tooltip>
              )}
            </div>

            <AccordionContent className="pt-1 pb-1">
              {activeProject && (
                <div className="pl-4 pr-1.5 py-0.5 max-h-[280px] overflow-y-auto scrollbar-thin">
                  <div className="space-y-0.5">
                    {sessions.map((session) => (
                      <SessionItem
                        key={session.id}
                        session={session}
                        isActive={activeTab === 'chat' && session.id === activeSessionId}
                        onSelect={() => {
                          setActiveSessionId(session.id)
                          onTabChange('chat')
                        }}
                        onDelete={() => deleteSession(session.id, activeProject.id)}
                        onRename={(title) => renameSession(session.id, title)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {/* Terminal */}
        <button
          onClick={() => onTabChange('terminal')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all text-left cursor-pointer ${
            activeTab === 'terminal'
              ? 'bg-accent/10 text-accent font-medium'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          }`}
        >
          <span className="text-base">⌨️</span>
          <span>Terminal</span>
        </button>

        {/* Artifacts */}
        <button
          onClick={() => onTabChange('artifacts')}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all text-left cursor-pointer ${
            activeTab === 'artifacts'
              ? 'bg-accent/10 text-accent font-medium'
              : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          }`}
        >
          <span className="text-base">📄</span>
          <span>Artifacts</span>
        </button>
      </nav>

      {/* Agents status */}
      {/* <div className="p-3 border-t border-border">
        <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-2 block">
          Agents
        </label>
        <div className="space-y-1.5">
          {agents.length > 0 ? (
            agents.map((a) => (
              <div key={a.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
                <span className="truncate">{a.name}</span>
                <span className="text-[10px] text-muted-foreground ml-auto">{a.role}</span>
              </div>
            ))
          ) : (
            <p className="text-[11px] text-muted-foreground italic">Idle</p>
          )}
        </div>
      </div> */}

      {/* Settings button */}
      <div className="p-2 border-t border-border">
        <button
          onClick={onOpenSettings}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-all"
        >
          <span className="text-base">⚙️</span>
          Settings
        </button>
      </div>

      {/* Project Create Modal */}
      <ProjectCreateModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} />

      {/* Project Delete Modal */}
      <DeleteProjectModal
        isOpen={showDeleteModal}
        project={projectToDelete}
        onConfirm={async () => {
          if (projectToDelete?.id) {
            await deleteProject(projectToDelete.id)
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
