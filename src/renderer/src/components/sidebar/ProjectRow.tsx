import type { Project } from '../../stores/project-store'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { CollapsibleTrigger } from '../ui/collapsible'
import { ChevronRight, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface Props {
  project: Project
  isActive: boolean
  onDelete: () => void
}

export default function ProjectRow({ project, isActive, onDelete }: Props): React.JSX.Element {
  return (
    <div className="group relative flex items-center min-w-0 rounded-lg">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            'group/trigger flex flex-1 min-w-0 items-center gap-1.5 py-1.5 pl-2 pr-10 rounded-lg text-xs text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/60',
            isActive
              ? 'bg-foreground/[0.06] text-foreground font-semibold'
              : 'text-muted-foreground hover:bg-foreground/[0.035] hover:text-foreground'
          )}
        >
          <ChevronRight
            className={cn(
              'size-3.5 shrink-0 transition-transform duration-200 group-data-[state=open]/trigger:rotate-90',
              isActive ? 'text-foreground/70' : 'text-muted-foreground/60'
            )}
          />
          <span className="truncate flex-1">{project.name}</span>
        </button>
      </CollapsibleTrigger>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={(e) => {
              e.stopPropagation()
              onDelete()
            }}
            aria-label="Delete project"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive hover:bg-destructive/10 cursor-pointer z-10"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-[10px] px-2 py-1">
          Delete project…
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
