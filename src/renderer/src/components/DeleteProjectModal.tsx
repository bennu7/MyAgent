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
      setError(err instanceof Error ? err.message : 'Failed to delete project')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    // Overlay
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60"
      onClick={onCancel}
    >
      {/* Modal box */}
      <div
        className="w-[380px] bg-panel border border-border rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Icon + Title */}
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-destructive/10 border border-destructive/20 flex items-center justify-center flex-shrink-0">
            <span className="text-lg">⚠️</span>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-foreground">Delete Project</h2>
            <p className="text-xs text-muted-foreground mt-1">This action cannot be undone</p>
          </div>
        </div>

        {/* Message */}
        <div className="mb-4 p-3 rounded-lg bg-background border border-border">
          <p className="text-sm text-foreground">
            Are you sure you want to delete project{' '}
            <span className="font-semibold text-destructive">"{project.name}"</span>?
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            Path: <span className="font-mono text-muted-foreground">{project.path}</span>
          </p>
        </div>

        {/* Error */}
        {error && <p className="text-xs text-destructive mb-3">{error}</p>}

        {/* Actions */}
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={isDeleting}
            className="px-4 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={isDeleting}
            className="px-4 py-2 rounded-lg text-sm bg-destructive hover:bg-destructive/80 text-destructive-foreground font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isDeleting ? 'Deleting...' : 'Delete Project'}
          </button>
        </div>
      </div>
    </div>
  )
}
