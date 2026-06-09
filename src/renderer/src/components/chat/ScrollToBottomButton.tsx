import { ChevronDown } from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'

interface Props {
  visible: boolean
  onClick: () => void
  hasUnread?: boolean
}

export default function ScrollToBottomButton({
  visible,
  onClick,
  hasUnread = false
}: Props): React.JSX.Element {
  return (
    <div
      className={cn(
        'absolute left-1/2 z-10 -translate-x-1/2 bottom-4 transition-opacity duration-200',
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      )}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Scroll to bottom"
        title="Scroll to bottom"
        onClick={onClick}
        className="rounded-full shadow-md border-border bg-panel text-foreground hover:bg-muted relative"
      >
        <ChevronDown className="size-4" />
        {hasUnread && (
          <span className="absolute -top-1 -right-1 flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-accent"></span>
          </span>
        )}
      </Button>
    </div>
  )
}
