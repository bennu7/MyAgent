import React, { Suspense } from 'react'
import { Loader2 } from 'lucide-react'

// Lazy-load visualizers to keep initial chat rendering fast and lightweight
const MermaidPreview = React.lazy(() => import('../rich-preview/MermaidPreview'))
const ChartPreview = React.lazy(() => import('../rich-preview/ChartPreview'))

interface RichFenceBlockProps {
  language: string
  source: string
  children: React.ReactNode
}

/**
 * Dispatcher for Markdown code blocks. Detects if a block contains visual data
 * (Mermaid/Chart) and lazy-loads the previewer. Otherwise, falls back to normal code blocks.
 */
export function RichFenceBlock({ language, source, children }: RichFenceBlockProps) {
  const normalizedLanguage = language.toLowerCase().trim()

  const isMermaid = normalizedLanguage === 'mermaid'
  const isChart = normalizedLanguage === 'chart' || normalizedLanguage === 'chartjs'

  if (!isMermaid && !isChart) {
    return <>{children}</>
  }

  return (
    <Suspense
      fallback={
        <div className="my-4 flex h-32 w-full items-center justify-center rounded-xl border border-border bg-panel/30">
          <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-accent" />
            <span>Loading {isMermaid ? 'diagram' : 'chart'} visualizer...</span>
          </div>
        </div>
      }
    >
      {isMermaid ? <MermaidPreview source={source} /> : <ChartPreview source={source} />}
    </Suspense>
  )
}
