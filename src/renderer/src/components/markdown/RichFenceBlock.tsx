import React, { Suspense, memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { RichPreviewShell } from '../rich-preview/RichPreviewShell'
import { RichPreviewError } from '../rich-preview/RichPreviewError'

// Lazy-load visualizers to keep initial chat rendering fast and lightweight
const MermaidPreview = React.lazy(() => import('../rich-preview/MermaidPreview'))
const ChartPreview = React.lazy(() => import('../rich-preview/ChartPreview'))

type VisualRenderState =
  | 'partial_streaming_visual'
  | 'recovering_visual'
  | 'rendered_visual'
  | 'invalid_visual'

interface RichFenceBlockProps {
  fenceId?: string
  language: string
  source: string
  children: React.ReactNode
  isStreaming?: boolean
  isFenceComplete?: boolean
  visualState?: 'partial_streaming_visual' | 'recovering_visual'
}

function getInitialVisualState({
  isStreaming,
  isFenceComplete
}: {
  isStreaming: boolean
  isFenceComplete: boolean
}): VisualRenderState {
  if (isStreaming && !isFenceComplete) return 'partial_streaming_visual'
  return 'recovering_visual'
}

function RichVisualPlaceholder({
  kind,
  source,
  state,
  errorMessage
}: {
  kind: 'mermaid' | 'chart'
  source: string
  state: Exclude<VisualRenderState, 'rendered_visual'>
  errorMessage?: string | null
}) {
  const label =
    state === 'partial_streaming_visual'
      ? 'Visual source is still streaming.'
      : state === 'recovering_visual'
        ? 'Recovering rich visual preview.'
        : 'Visual source could not be rendered.'

  return (
    <RichPreviewShell
      kind={kind}
      source={source}
      error={state === 'invalid_visual' ? { message: errorMessage || label } : null}
    >
      {state === 'invalid_visual' ? (
        <RichPreviewError
          code={kind === 'mermaid' ? 'MERMAID_RENDER_FAILED' : 'CHART_RENDER_FAILED'}
          message={errorMessage || label}
        />
      ) : (
        <div className="flex min-h-48 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-6 py-8 text-center">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <p className="text-sm font-medium text-foreground">
            {state === 'partial_streaming_visual'
              ? 'Streaming visual preview'
              : 'Preparing visual preview'}
          </p>
          <p className="max-w-md text-xs leading-5 text-muted-foreground">{label}</p>
        </div>
      )}
    </RichPreviewShell>
  )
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
    isFenceComplete = true,
    visualState
  }: RichFenceBlockProps) {
    const normalizedLanguage = language.toLowerCase().trim()

    const isMermaid = normalizedLanguage === 'mermaid'
    const isChart = normalizedLanguage === 'chart' || normalizedLanguage === 'chartjs'
    const kind = isMermaid ? 'mermaid' : 'chart'
    const previewKey = `${fenceId ?? normalizedLanguage}:${source}`
    const [renderState, setRenderState] = useState<VisualRenderState>(() =>
      getInitialVisualState({ isStreaming, isFenceComplete })
    )
    const [errorMessage, setErrorMessage] = useState<string | null>(null)

    useEffect(() => {
      setRenderState(getInitialVisualState({ isStreaming, isFenceComplete }))
      setErrorMessage(null)
    }, [previewKey, isStreaming, isFenceComplete])

    const handlePreviewReady = useCallback(() => {
      setErrorMessage(null)
      setRenderState('rendered_visual')
    }, [])

    const handlePreviewError = useCallback((message?: string) => {
      setErrorMessage(message || 'Visual renderer returned an unknown error.')
      setRenderState('invalid_visual')
    }, [])

    if (!isMermaid && !isChart) {
      return <>{children}</>
    }

    const shouldAttemptPreview = isFenceComplete || !isStreaming
    const placeholderState = useMemo<Exclude<VisualRenderState, 'rendered_visual'>>(() => {
      if (renderState === 'invalid_visual') return 'invalid_visual'
      if (isStreaming && !isFenceComplete) return 'partial_streaming_visual'
      if (visualState === 'partial_streaming_visual') return 'partial_streaming_visual'
      return 'recovering_visual'
    }, [renderState, isStreaming, isFenceComplete, visualState])

    return (
      <div className="relative w-full">
        {renderState !== 'rendered_visual' && (
          <RichVisualPlaceholder
            kind={kind}
            source={source}
            state={placeholderState}
            errorMessage={errorMessage}
          />
        )}

        {shouldAttemptPreview && (
          <div
            className={`transition-opacity duration-200 motion-reduce:transition-none ${
              renderState === 'rendered_visual'
                ? 'relative opacity-100'
                : 'pointer-events-none absolute inset-0 overflow-hidden opacity-0'
            }`}
            aria-hidden={renderState !== 'rendered_visual'}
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
    return (
      prevProps.source === nextProps.source &&
      prevProps.fenceId === nextProps.fenceId &&
      prevProps.isStreaming === nextProps.isStreaming &&
      prevProps.isFenceComplete === nextProps.isFenceComplete &&
      prevProps.language === nextProps.language &&
      prevProps.visualState === nextProps.visualState
    )
  }
)
