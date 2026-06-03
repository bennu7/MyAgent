import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import type { Project } from '../stores/project-store'
import { Button } from './ui/button'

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60"
      onClick={onCancel}
      role="presentation"
    >
      <div
        className="w-[380px] bg-panel border border-border rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="delete-project-title"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-destructive/10 border border-destructive/20 flex items-center justify-center shrink-0">
            <AlertTriangle className="size-5 text-destructive" />
          </div>
          <div>
            <h2 id="delete-project-title" className="text-sm font-semibold text-foreground">
              Delete Project
            </h2>
            <p className="text-xs text-muted-foreground mt-1">This action cannot be undone</p>
          </div>
        </div>

        <div className="mb-4 p-3 rounded-lg bg-background border border-border">
          <p className="text-sm text-foreground">
            Are you sure you want to delete project{' '}
            <span className="font-semibold text-destructive">&quot;{project.name}&quot;</span>?
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            Path: <span className="font-mono text-muted-foreground break-all">{project.path}</span>
          </p>
          <p className="text-xs text-muted-foreground mt-2">
            All chat sessions and terminal sessions for this project will be removed.
          </p>
        </div>

        {error && <p className="text-xs text-destructive mb-3">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel} disabled={isDeleting}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={handleDelete} disabled={isDeleting}>
            {isDeleting ? 'Deleting...' : 'Delete Project'}
          </Button>
        </div>
      </div>
    </div>
  )
}
