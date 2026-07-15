import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, FolderIcon, InfoIcon } from 'lucide-react'
import type { Project } from '../stores/project-store'
import { Button } from './ui/button'

interface Props {
  isOpen: boolean
  project: Project | null
  onConfirm: () => Promise<void>
  onCancel: () => void
}

/**
 * Premium confirmation modal for deleting a project workspace.
 * Implements keyboard 'Escape' closing and smooth transitions.
 */
export default function DeleteProjectModal({
  isOpen,
  project,
  onConfirm,
  onCancel
}: Props): React.JSX.Element | null {
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Listen for the Escape key to close the modal
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onCancel])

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

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onCancel}
      role="presentation"
    >
      <div
        className="w-[420px] bg-panel border border-border rounded-2xl p-6 shadow-2xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="delete-project-title"
      >
        <div className="flex items-start gap-3.5 mb-5">
          <div className="size-10 rounded-xl bg-destructive/10 flex items-center justify-center shrink-0">
            <AlertTriangle className="size-5 text-destructive" />
          </div>
          <div>
            <h2 id="delete-project-title" className="text-sm font-semibold text-foreground">
              Delete project
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              This action is permanent and cannot be undone.
            </p>
          </div>
        </div>

        <div className="mb-5 rounded-xl border border-border bg-foreground/[0.03] p-4">
          <div className="text-[10px] font-medium text-muted-foreground/80 uppercase tracking-wider mb-2">
            Project to delete
          </div>
          <div className="text-sm font-semibold text-foreground break-all">{project.name}</div>

          <div className="flex items-start gap-2 text-xs text-muted-foreground mt-2">
            <FolderIcon className="size-3.5 mt-0.5 text-muted-foreground/60 shrink-0" />
            <span className="font-mono text-[11px] break-all leading-normal">{project.path}</span>
          </div>

          <div className="flex items-start gap-2 text-xs text-muted-foreground mt-3 pt-2.5 border-t border-border/60">
            <InfoIcon className="size-3.5 mt-0.5 text-destructive/70 shrink-0" />
            <span className="leading-normal">
              All associated chat logs and active terminal sessions will be permanently cleared.
            </span>
          </div>
        </div>

        {error && <p className="text-xs text-destructive mb-4 font-medium px-1">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isDeleting}
            className="h-9 px-4 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={isDeleting}
            className="h-9 px-4 text-xs font-semibold cursor-pointer"
          >
            {isDeleting ? 'Deleting...' : 'Delete project'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
