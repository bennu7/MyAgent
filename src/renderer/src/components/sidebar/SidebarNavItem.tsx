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
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all text-left cursor-pointer',
        active
          ? 'bg-accent/10 text-accent font-medium'
          : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span>{label}</span>
    </button>
  )
}
