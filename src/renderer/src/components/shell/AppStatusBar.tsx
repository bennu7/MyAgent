import { useState, useCallback } from 'react'
import { Folder, Check, Copy } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useProjectStore } from '../../stores/project-store'
import { truncatePathMiddle } from '../../lib/truncate-path'

/**
 * Full-width footer showing the active project path.
 * Clicking the path copies it to the clipboard.
 */
export default function AppStatusBar(): React.JSX.Element {
  const activeProject = useProjectStore((s) => s.activeProject)
  const [copied, setCopied] = useState(false)

  const projectPath = activeProject?.path
  const displayPath = projectPath ? truncatePathMiddle(projectPath) : 'No project selected'

  const handleCopyPath = useCallback(async () => {
    if (!projectPath) return
    try {
      await navigator.clipboard.writeText(projectPath)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }, [projectPath])

  return (
    <footer className="shell-statusbar flex items-center px-3 h-7 shrink-0 border-t border-border select-none">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => void handleCopyPath()}
            disabled={!projectPath}
            className="flex items-center gap-1.5 min-w-0 text-left group cursor-pointer disabled:cursor-default"
            aria-label={projectPath ? 'Copy project path' : 'No project selected'}
          >
            <Folder className="size-3 shrink-0 text-muted-foreground group-hover:text-foreground transition-colors" />
            <span className="font-mono text-[10px] text-muted-foreground group-hover:text-foreground transition-colors truncate">
              {displayPath}
            </span>
            {projectPath && (
              <span className="shrink-0 text-muted-foreground/70 group-hover:text-foreground transition-colors">
                {copied ? <Check className="size-3 text-green-500" /> : <Copy className="size-3" />}
              </span>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" className="max-w-[520px]">
          <span className="font-mono text-[10px] break-all">
            {projectPath || 'Select or create a project to begin'}
          </span>
          {projectPath && (
            <p className="text-[10px] text-muted-foreground mt-1">Click to copy path</p>
          )}
        </TooltipContent>
      </Tooltip>
    </footer>
  )
}
