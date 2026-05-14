import { useState } from 'react'
import { useProjectStore } from '../stores/project-store'

interface Props {
  isOpen: boolean
  onClose: () => void
}

export default function ProjectCreateModal({ isOpen, onClose }: Props): React.JSX.Element | null {
  const { createProject } = useProjectStore()
  const [name, setName] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  const handlePickFolder = async () => {
    const path = await window.api.dialog.openDirectory()
    if (path) setFolderPath(path)
  }

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('Nama project tidak boleh kosong')
      return
    }
    if (!folderPath.trim()) {
      setError('Pilih folder project terlebih dahulu')
      return
    }
    setError(null)
    setIsCreating(true)
    try {
      await createProject(name.trim(), folderPath.trim())
      setName('')
      setFolderPath('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat project')
    } finally {
      setIsCreating(false)
    }
  }

  return (
    // Overlay
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      {/* Modal box — stop propagation agar klik dalam modal tidak tutup */}
      <div
        className="w-[420px] bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-zinc-200 mb-4">Buat Project Baru</h2>

        {/* Nama project */}
        <div className="mb-3">
          <label className="text-xs text-zinc-500 mb-1 block">Nama Project</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Contoh: MyBackend API"
            className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            autoFocus
          />
        </div>

        {/* Folder path */}
        <div className="mb-4">
          <label className="text-xs text-zinc-500 mb-1 block">Folder Project</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              placeholder="/Users/kamu/projects/my-project"
              className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
            <button
              onClick={handlePickFolder}
              className="px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors whitespace-nowrap"
            >
              Pilih Folder
            </button>
          </div>
        </div>

        {/* Error */}
        {error && <p className="text-xs text-red-400 mb-3">{error}</p>}

        {/* Actions */}
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            Batal
          </button>
          <button
            onClick={handleCreate}
            disabled={isCreating}
            className="px-4 py-2 rounded-lg text-sm bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCreating ? 'Membuat...' : 'Buat Project'}
          </button>
        </div>
      </div>
    </div>
  )
}
