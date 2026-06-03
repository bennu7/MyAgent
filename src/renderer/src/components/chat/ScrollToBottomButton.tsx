import { ChevronDown } from 'lucide-react'
import { Button } from '../ui/button'
import { cn } from '@renderer/lib/utils'

interface Props {
  visible: boolean
  onClick: () => void
}

export default function ScrollToBottomButton({ visible, onClick }: Props): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label="Scroll to bottom"
      title="Scroll to bottom"
      onClick={onClick}
      className={cn(
        'absolute left-1/2 z-10 -translate-x-1/2 bottom-4 rounded-full shadow-md border-border bg-panel text-foreground hover:bg-muted transition-opacity duration-200',
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      )}
    >
      <ChevronDown className="size-4" />
    </Button>
  )
}
