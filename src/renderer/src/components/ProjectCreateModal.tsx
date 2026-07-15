import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useProjectStore } from '../stores/project-store'
import { Button } from './ui/button'
import { Input } from './ui/input'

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

  // Listen for Escape key to close modal
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handlePickFolder = async () => {
    const path = await window.api.dialog.openDirectory()
    if (path) setFolderPath(path)
  }

  const getFolderName = (pathStr: string): string => {
    const trimmed = pathStr.trim().replace(/[/\\]+$/, '')
    const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
    return lastSlash === -1 ? trimmed : trimmed.substring(lastSlash + 1)
  }

  const handleCreate = async () => {
    if (!folderPath.trim()) {
      setError('Please select a project folder first')
      return
    }

    const finalName = name.trim() || getFolderName(folderPath.trim())
    if (!finalName) {
      setError('Project name cannot be empty')
      return
    }

    setError(null)
    setIsCreating(true)
    try {
      await createProject(finalName, folderPath.trim())
      setName('')
      setFolderPath('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project')
    } finally {
      setIsCreating(false)
    }
  }

  // Portal keeps the overlay viewport-centered; shell-sidebar backdrop-filter traps fixed children.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="w-[420px] bg-panel border border-border rounded-2xl p-6 shadow-2xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="create-project-title"
      >
        <h2 id="create-project-title" className="text-sm font-semibold text-foreground mb-1">
          Create new project
        </h2>
        <p className="text-xs text-muted-foreground mb-5">
          Point MyAgent at a folder to start working in it.
        </p>

        {/* Folder path (Mandatory) */}
        <div className="mb-3">
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
            Project folder
          </label>
          <div className="flex gap-2">
            <Input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              placeholder="/Users/you/projects/my-project"
              className="flex-1 text-sm"
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePickFolder}
              className="h-9 shrink-0 cursor-pointer"
            >
              Browse…
            </Button>
          </div>
        </div>

        {/* Nama project (Optional) */}
        <div className="mb-4">
          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
            Project name <span className="text-muted-foreground/60">(optional)</span>
          </label>
          <Input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Defaults to folder name"
            className="w-full text-sm"
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
          />
        </div>

        {/* Error */}
        {error && <p className="text-xs text-destructive mb-3">{error}</p>}

        {/* Actions */}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="h-9 px-4 cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleCreate}
            disabled={isCreating}
            className="h-9 px-4 bg-accent text-accent-foreground hover:bg-accent/90 cursor-pointer"
          >
            {isCreating ? 'Creating…' : 'Create project'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
