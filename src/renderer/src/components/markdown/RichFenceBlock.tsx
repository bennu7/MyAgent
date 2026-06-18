import React, { Suspense, memo, useCallback, useState } from 'react'

// Lazy-load visualizers to keep initial chat rendering fast and lightweight
const MermaidPreview = React.lazy(() => import('../rich-preview/MermaidPreview'))
const ChartPreview = React.lazy(() => import('../rich-preview/ChartPreview'))

interface RichFenceBlockProps {
  fenceId?: string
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
    fenceId,
    language,
    source,
    children,
    isStreaming = false,
    isFenceComplete = true
  }: RichFenceBlockProps) {
    const normalizedLanguage = language.toLowerCase().trim()

    const isMermaid = normalizedLanguage === 'mermaid'
    const isChart = normalizedLanguage === 'chart' || normalizedLanguage === 'chartjs'
    const previewKey = `${fenceId ?? normalizedLanguage}:${source}`
    const [readyPreviewKey, setReadyPreviewKey] = useState<string | null>(null)

    const handlePreviewReady = useCallback(() => {
      setReadyPreviewKey(previewKey)
    }, [previewKey])

    const handlePreviewError = useCallback(() => {
      setReadyPreviewKey(previewKey)
    }, [previewKey])

    if (!isMermaid && !isChart) {
      return <>{children}</>
    }

    const showStreamingBadge = isStreaming && !isFenceComplete
    const shouldRenderPreview = isFenceComplete
    const isPreviewReady = isFenceComplete && readyPreviewKey === previewKey

    return (
      <div className="relative w-full">
        <div
          className={`transition-opacity duration-200 motion-reduce:transition-none ${
            isPreviewReady
              ? 'pointer-events-none absolute inset-0 overflow-hidden opacity-0'
              : 'relative opacity-100'
          }`}
          aria-hidden={isPreviewReady}
        >
          {children}
          {showStreamingBadge && (
            <span className="pointer-events-none absolute right-20 top-2 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent animate-pulse">
              Streaming...
            </span>
          )}
        </div>

        {shouldRenderPreview && (
          <div
            className={`transition-opacity duration-200 motion-reduce:transition-none ${
              isPreviewReady
                ? 'relative opacity-100'
                : 'pointer-events-none absolute inset-0 overflow-hidden opacity-0'
            }`}
            aria-hidden={!isPreviewReady}
          >
            <Suspense fallback={null}>
              {isMermaid ? (
                <MermaidPreview
                  source={source}
                  onReady={handlePreviewReady}
                  onError={handlePreviewError}
                />
              ) : (
                <ChartPreview
                  source={source}
                  onReady={handlePreviewReady}
                  onError={handlePreviewError}
                />
              )}
            </Suspense>
          </div>
        )}
      </div>
    )
  },
  (prevProps, nextProps) => {
    // Source changes cover the streaming code child, so its React node identity can be ignored.
    return (
      prevProps.source === nextProps.source &&
      prevProps.fenceId === nextProps.fenceId &&
      prevProps.isStreaming === nextProps.isStreaming &&
      prevProps.isFenceComplete === nextProps.isFenceComplete &&
      prevProps.language === nextProps.language
    )
  }
)
