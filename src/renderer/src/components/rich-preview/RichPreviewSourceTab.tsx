import React from 'react'
import { ScrollArea } from '../ui/scroll-area'

interface RichPreviewSourceTabProps {
  source: string
}

export function RichPreviewSourceTab({ source }: RichPreviewSourceTabProps): React.JSX.Element {
  return (
    <ScrollArea className="h-72 w-full bg-code border-t border-border/10 font-mono text-xs text-code-foreground select-all">
      <pre className="p-4 overflow-x-auto whitespace-pre">
        <code>{source}</code>
      </pre>
    </ScrollArea>
  )
}
export default RichPreviewSourceTab
