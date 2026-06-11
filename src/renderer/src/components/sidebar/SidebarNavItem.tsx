import type { LucideIcon } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

interface Props {
  icon: LucideIcon
  label: string
  active: boolean
  onClick: () => void
}

export default function SidebarNavItem({
  icon: Icon,
  label,
  active,
  onClick
}: Props): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm text-left cursor-pointer transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/60',
        active
          ? 'bg-foreground/[0.06] text-foreground font-medium'
          : 'text-muted-foreground hover:bg-foreground/[0.035] hover:text-foreground'
      )}
    >
      <Icon
        className={cn(
          'size-4 shrink-0 transition-colors',
          active ? 'text-foreground' : 'text-muted-foreground/80 group-hover:text-foreground'
        )}
      />
      <span className="truncate">{label}</span>
    </button>
  )
}
