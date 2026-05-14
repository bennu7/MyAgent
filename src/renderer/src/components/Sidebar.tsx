import { useState } from 'react'
import { useProjects, useAgents } from '../hooks/useStores'
import ProjectCreateModal from './ProjectCreateModal'
import DeleteProjectModal from './DeleteProjectModal'

interface Props {
  activeTab: string
  onTabChange: (tab: string) => void
  onOpenSettings: () => void
  hasApiKey: boolean
}

export default function Sidebar({
  activeTab,
  onTabChange,
  onOpenSettings,
  hasApiKey
}: Props): React.JSX.Element {
  const { projects, activeProject, setActiveProject, deleteProject } = useProjects()
  const { agents } = useAgents()
  console.log('agents ==>> ', agents)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [projectToDelete, setProjectToDelete] = useState<typeof activeProject>(null)

  const navItems = [
    { id: 'chat', label: 'Chat', icon: '💬' },
    { id: 'terminal', label: 'Terminal', icon: '⌨️' },
    { id: 'artifacts', label: 'Artifacts', icon: '📄' }
  ]

  return (
    <aside className="w-60 h-full bg-zinc-900/60 border-r border-zinc-800 flex flex-col">
      {/* Logo */}
      <div className="p-4 border-b border-zinc-800">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center text-white font-bold text-xs shadow-md shadow-emerald-500/20">
            M
          </div>
          <span className="font-semibold text-zinc-200 text-sm">MyAgent</span>
        </div>
      </div>

      {/* API Key warning */}
      {!hasApiKey && (
        <button
          onClick={onOpenSettings}
          className="mx-3 mt-3 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-left transition-colors hover:bg-amber-500/15"
        >
          <p className="text-xs text-amber-400 font-medium">⚠ API Key belum diatur</p>
          <p className="text-[10px] text-amber-400/60 mt-0.5">Klik untuk konfigurasi</p>
        </button>
      )}

      {/* Project selector */}
      <div className="p-3 border-b border-zinc-800">
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-[10px] uppercase tracking-wider text-zinc-600 font-medium">
            Project
          </label>
          <button
            onClick={() => setShowCreateModal(true)}
            title="Buat project baru"
            className="w-4 h-4 rounded flex items-center justify-center text-zinc-600 hover:text-emerald-400 hover:bg-zinc-800 transition-colors text-xs font-bold"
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
              className="flex-1 px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              {projects.length < 1 && <option value="">Pilih project...</option>}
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
                title="Hapus project"
                className="px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-600 hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/5 transition-colors text-xs font-bold"
              >
                🗑️
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={() => setShowCreateModal(true)}
            className="text-xs text-zinc-600 italic hover:text-emerald-400 transition-colors"
          >
            + Buat project pertama
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => (
          <button
            key={item.id}
            onClick={() => onTabChange(item.id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all ${
              activeTab === item.id
                ? 'bg-emerald-500/10 text-emerald-400 font-medium'
                : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
            }`}
          >
            <span className="text-base">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </nav>

      {/* Agents status */}
      {/* <div className="p-3 border-t border-zinc-800">
        <label className="text-[10px] uppercase tracking-wider text-zinc-600 font-medium mb-2 block">
          Agents
        </label>
        <div className="space-y-1.5">
          {agents.length > 0 ? (
            agents.map((a) => (
              <div key={a.id} className="flex items-center gap-2 text-xs text-zinc-500">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-600" />
                <span className="truncate">{a.name}</span>
                <span className="text-[10px] text-zinc-700 ml-auto">{a.role}</span>
              </div>
            ))
          ) : (
            <p className="text-[11px] text-zinc-700 italic">Idle</p>
          )}
        </div>
      </div> */}

      {/* Settings button */}
      <div className="p-2 border-t border-zinc-800">
        <button
          onClick={onOpenSettings}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200 transition-all"
        >
          <span className="text-base">⚙️</span>
          Pengaturan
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
