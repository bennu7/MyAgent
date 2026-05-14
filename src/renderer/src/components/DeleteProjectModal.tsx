import { useState } from 'react'
import type { Project } from '../stores/project-store'

interface Props {
  isOpen: boolean
  project: Project | null
  onConfirm: () => Promise<void>
  onCancel: () => void
}

export default function DeleteProjectModal({
  isOpen,
  project,
  onConfirm,
  onCancel
}: Props): React.JSX.Element | null {
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen || !project) return null

  const handleDelete = async () => {
    setError(null)
    setIsDeleting(true)
    try {
      await onConfirm()
      onCancel()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus project')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    // Overlay
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onCancel}
    >
      {/* Modal box */}
      <div
        className="w-[380px] bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Icon + Title */}
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center justify-center flex-shrink-0">
            <span className="text-lg">⚠️</span>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-200">Hapus Project</h2>
            <p className="text-xs text-zinc-500 mt-1">Tindakan ini tidak bisa dibatalkan</p>
          </div>
        </div>

        {/* Message */}
        <div className="mb-4 p-3 rounded-lg bg-zinc-950 border border-zinc-800">
          <p className="text-sm text-zinc-300">
            Yakin ingin menghapus project{' '}
            <span className="font-semibold text-red-400">"{project.name}"</span>?
          </p>
          <p className="text-xs text-zinc-500 mt-2">
            Path: <span className="font-mono text-zinc-600">{project.path}</span>
          </p>
        </div>

        {/* Error */}
        {error && <p className="text-xs text-red-400 mb-3">{error}</p>}

        {/* Actions */}
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={isDeleting}
            className="px-4 py-2 rounded-lg text-sm text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Batal
          </button>
          <button
            onClick={handleDelete}
            disabled={isDeleting}
            className="px-4 py-2 rounded-lg text-sm bg-red-600 hover:bg-red-500 text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isDeleting ? 'Menghapus...' : 'Hapus Project'}
          </button>
        </div>
      </div>
    </div>
  )
}
