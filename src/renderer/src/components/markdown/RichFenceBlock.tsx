import React, { Suspense, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { RichPreviewShell } from '../rich-preview/RichPreviewShell'
import { RichPreviewError } from '../rich-preview/RichPreviewError'

// Lazy-load visualizers to keep initial chat rendering fast and lightweight
const MermaidPreview = React.lazy(() => import('../rich-preview/MermaidPreview'))
const ChartPreview = React.lazy(() => import('../rich-preview/ChartPreview'))

type VisualRenderState =
  'partial_streaming_visual' | 'recovering_visual' | 'rendered_visual' | 'invalid_visual'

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

export function resolveVisualPlaceholderState({
  renderState,
  isStreaming,
  isFenceComplete,
  visualState
}: {
  renderState: VisualRenderState
  isStreaming: boolean
  isFenceComplete: boolean
  visualState?: 'partial_streaming_visual' | 'recovering_visual'
}): Exclude<VisualRenderState, 'rendered_visual'> {
  if (renderState === 'invalid_visual') return 'invalid_visual'
  if (isStreaming && !isFenceComplete) return 'partial_streaming_visual'
  if (isStreaming && visualState === 'partial_streaming_visual') {
    return 'partial_streaming_visual'
  }
  return 'recovering_visual'
}

function RichVisualPlaceholder({
  kind,
  source,
  state,
  errorMessage,
  quiet = false
}: {
  kind: 'mermaid' | 'chart'
  source: string
  state: Exclude<VisualRenderState, 'rendered_visual'>
  errorMessage?: string | null
  quiet?: boolean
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
      ) : quiet ? (
        <div
          className="min-h-32 w-full rounded-lg border border-dashed border-border/60 bg-muted/10"
          aria-label="Preparing visual preview"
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
    const hasStreamedRef = useRef(isStreaming)
    const [renderState, setRenderState] = useState<VisualRenderState>(() =>
      getInitialVisualState({ isStreaming, isFenceComplete })
    )
    const [errorMessage, setErrorMessage] = useState<string | null>(null)
    const [renderedPreviewKey, setRenderedPreviewKey] = useState<string | null>(null)
    const [failedPreviewKey, setFailedPreviewKey] = useState<string | null>(null)

    useEffect(() => {
      if (isStreaming) {
        hasStreamedRef.current = true
      }
    }, [isStreaming])

    useEffect(() => {
      if (renderedPreviewKey === previewKey) {
        setRenderState('rendered_visual')
        setErrorMessage(null)
        return
      }

      if (failedPreviewKey === previewKey) {
        setRenderState('invalid_visual')
        return
      }

      setRenderState(getInitialVisualState({ isStreaming, isFenceComplete }))
      setErrorMessage(null)
    }, [previewKey, isStreaming, isFenceComplete, renderedPreviewKey, failedPreviewKey])

    const handlePreviewReady = useCallback(() => {
      setRenderedPreviewKey(previewKey)
      setFailedPreviewKey(null)
      setErrorMessage(null)
      setRenderState('rendered_visual')
    }, [previewKey])

    const handlePreviewError = useCallback(
      (message?: string) => {
        setFailedPreviewKey(previewKey)
        setRenderedPreviewKey(null)
        setErrorMessage(message || 'Visual renderer returned an unknown error.')
        setRenderState('invalid_visual')
      },
      [previewKey]
    )

    const isVisualFence = isMermaid || isChart
    const shouldAttemptPreview = isFenceComplete || !isStreaming
    const shouldForcePreviewRender = shouldAttemptPreview && hasStreamedRef.current
    const effectiveRenderState = isVisualFence
      ? renderedPreviewKey === previewKey
        ? 'rendered_visual'
        : failedPreviewKey === previewKey
          ? 'invalid_visual'
          : renderState
      : 'recovering_visual'
    const placeholderState = useMemo<Exclude<VisualRenderState, 'rendered_visual'>>(() => {
      if (!isVisualFence) {
        return 'recovering_visual'
      }

      return resolveVisualPlaceholderState({
        renderState: effectiveRenderState,
        isStreaming,
        isFenceComplete,
        visualState
      })
    }, [isVisualFence, effectiveRenderState, isStreaming, isFenceComplete, visualState])

    if (!isVisualFence) {
      return <>{children}</>
    }

    return (
      <div className="relative w-full">
        {effectiveRenderState !== 'rendered_visual' && (
          <RichVisualPlaceholder
            kind={kind}
            source={source}
            state={placeholderState}
            errorMessage={errorMessage}
            quiet={
              !isStreaming && !hasStreamedRef.current && placeholderState === 'recovering_visual'
            }
          />
        )}

        {shouldAttemptPreview && (
          <div
            className={`transition-opacity duration-200 motion-reduce:transition-none ${
              effectiveRenderState === 'rendered_visual'
                ? 'relative opacity-100'
                : 'pointer-events-none absolute inset-0 overflow-hidden opacity-0'
            }`}
            aria-hidden={effectiveRenderState !== 'rendered_visual'}
          >
            <Suspense fallback={null}>
              {isMermaid ? (
                <MermaidPreview
                  source={source}
                  forceRender={shouldForcePreviewRender}
                  onReady={handlePreviewReady}
                  onError={handlePreviewError}
                />
              ) : (
                <ChartPreview
                  source={source}
                  forceRender={shouldForcePreviewRender}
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
