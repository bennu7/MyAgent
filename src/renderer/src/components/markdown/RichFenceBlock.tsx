import React, { Suspense, memo } from 'react'
import { Loader2 } from 'lucide-react'

// Lazy-load visualizers to keep initial chat rendering fast and lightweight
const MermaidPreview = React.lazy(() => import('../rich-preview/MermaidPreview'))
const ChartPreview = React.lazy(() => import('../rich-preview/ChartPreview'))

interface RichFenceBlockProps {
  language: string
  source: string
  children: React.ReactNode
  isStreaming?: boolean
  isFenceComplete?: boolean
}

/**
 * Dispatcher for Markdown code blocks. Detects if a block contains visual data
 * (Mermaid/Chart) and lazy-loads the previewer. Otherwise, falls back to normal code blocks.
 */
export const RichFenceBlock = memo(
  function RichFenceBlock({
    language,
    source,
    children,
    isStreaming = false,
    isFenceComplete = true
  }: RichFenceBlockProps) {
    const normalizedLanguage = language.toLowerCase().trim()

    const isMermaid = normalizedLanguage === 'mermaid'
    const isChart = normalizedLanguage === 'chart' || normalizedLanguage === 'chartjs'

    if (!isMermaid && !isChart) {
      return <>{children}</>
    }

    if (isStreaming && !isFenceComplete) {
      return (
        <div className="relative">
          {children}
          <span className="pointer-events-none absolute right-20 top-2 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent animate-pulse">
            Streaming...
          </span>
        </div>
      )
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
  },
  (prevProps, nextProps) => {
    // Source changes cover the streaming code child, so its React node identity can be ignored.
    return (
      prevProps.source === nextProps.source &&
      prevProps.isStreaming === nextProps.isStreaming &&
      prevProps.isFenceComplete === nextProps.isFenceComplete &&
      prevProps.language === nextProps.language
    )
  }
)
