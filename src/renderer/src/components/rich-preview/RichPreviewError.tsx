import { AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '../ui/button'

interface RichPreviewErrorProps {
  code: string
  message: string
  onRetry?: () => void
}

/**
 * A fallback component shown when a diagram or chart fails to compile or render.
 */
export function RichPreviewError({ code, message, onRetry }: RichPreviewErrorProps) {
  return (
    <div className="flex flex-col items-center justify-center p-6 text-center border border-destructive/20 bg-destructive/5 rounded-lg my-2">
      <AlertCircle className="w-8 h-8 text-destructive mb-2" />
      <h4 className="text-sm font-semibold text-destructive mb-1">
        Failed to render {code.toLowerCase().includes('mermaid') ? 'diagram' : 'chart'}
      </h4>
      <p className="text-xs text-muted-foreground max-w-md mb-4 select-all">{message}</p>
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="h-8 gap-1.5 border-destructive/30 hover:bg-destructive/10 hover:text-destructive text-muted-foreground hover:border-destructive/50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </Button>
      )}
    </div>
  )
}
