import { useState, useEffect, useMemo, useRef } from 'react'
import { Doughnut, Pie, Bar, Line, PolarArea, Radar } from 'react-chartjs-2'
import { registerChartComponents } from '../../lib/rich-preview/chart-registry'
import { validateChartSpec } from '../../lib/rich-preview/chart-schema'
import { normalizeChartSpec, NormalizedChartSpec } from '../../lib/rich-preview/chart-normalizer'
import { compileChartConfig, CompiledChartConfig } from '../../lib/rich-preview/chart-compiler'
import { useResolvedTheme } from '../../hooks/useResolvedTheme'
import { useElementVisibility } from '../../hooks/useElementVisibility'
import { RichPreviewShell } from './RichPreviewShell'
import { RichPreviewError } from './RichPreviewError'
import { Loader2 } from 'lucide-react'

// Register tree-shaken Chart.js modules once on chunk import
registerChartComponents()

interface ChartPreviewProps {
  source: string
  title?: string
  onReady?: () => void
  onError?: (message: string) => void
  forceRender?: boolean
}

/**
 * Lazy-loaded component to parse, validate, and render canvas charts with active theme synchronization.
 */
export default function ChartPreview({
  source,
  title,
  onReady,
  onError,
  forceRender = false
}: ChartPreviewProps) {
  const resolvedTheme = useResolvedTheme()
  const shellRef = useRef<HTMLDivElement>(null)
  const elementVisible = useElementVisibility(shellRef)
  const shouldRender = forceRender || elementVisible

  const [normalizedResult, setNormalizedResult] = useState<{
    source: string
    value: NormalizedChartSpec
  } | null>(null)
  const [errorResult, setErrorResult] = useState<{ source: string; message: string } | null>(null)
  const [retryKey, setRetryKey] = useState(0)
  const normalized = normalizedResult?.source === source ? normalizedResult.value : null
  const error = errorResult?.source === source ? errorResult.message : null

  // 1. Parse and normalize JSON specifications safely on source/theme/retry changes
  useEffect(() => {
    if (!shouldRender) return

    try {
      const parsedSpec = validateChartSpec(source)
      const normalizedSpec = normalizeChartSpec(parsedSpec)
      setNormalizedResult({ source, value: normalizedSpec })
      setErrorResult(null)
    } catch (err: any) {
      console.error('Chart specification validation or normalization error:', err)
      const message = err?.message || 'Invalid chart specification'
      setErrorResult({ source, message })
      setNormalizedResult(null)
      onError?.(message)
    }
  }, [source, resolvedTheme, shouldRender, retryKey, onError])

  // 2. Compile normalized options into direct Chart.js config payloads
  const chartConfig = useMemo<CompiledChartConfig | null>(() => {
    if (!normalized) return null
    return compileChartConfig(normalized)
  }, [normalized, resolvedTheme])

  const handleRetry = () => {
    setRetryKey((prev) => prev + 1)
  }

  useEffect(() => {
    if (!shouldRender || !normalized || !chartConfig || error) return

    let secondFrame = 0
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        onReady?.()
      })
    })

    return () => {
      cancelAnimationFrame(firstFrame)
      if (secondFrame) cancelAnimationFrame(secondFrame)
    }
  }, [shouldRender, normalized, chartConfig, error, onReady])

  // Fallback if not visible yet (IntersectionObserver lazy-load)
  if (!shouldRender) {
    return (
      <div
        ref={shellRef}
        className="w-full my-4 h-48 flex items-center justify-center border border-border bg-panel/30 rounded-xl"
      >
        <div className="flex flex-col items-center gap-2 text-muted-foreground text-xs">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <span>Scroll to view chart...</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <RichPreviewShell kind="chart" title={title} source={source} error={{ message: error }}>
        <RichPreviewError code="CHART_SPEC_FAILED" message={error} onRetry={handleRetry} />
      </RichPreviewShell>
    )
  }

  if (!normalized || !chartConfig) {
    return (
      <div ref={shellRef} className="flex h-48 w-full items-center justify-center">
        <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <span>Preparing chart visualizer...</span>
        </div>
      </div>
    )
  }

  const { type, tableData, warnings } = normalized
  const { data, options: compiledOptions } = chartConfig

  // Decide if chart uses Cartesian axes or Radial axes to resize container aspect ratio
  const isRadial = ['pie', 'doughnut', 'polarArea', 'radar'].includes(type)

  const renderChart = () => {
    switch (type) {
      case 'doughnut':
        return <Doughnut data={data} options={compiledOptions} />
      case 'pie':
        return <Pie data={data} options={compiledOptions} />
      case 'bar':
        return <Bar data={data} options={compiledOptions} />
      case 'line':
        return <Line data={data} options={compiledOptions} />
      case 'polarArea':
        return <PolarArea data={data} options={compiledOptions} />
      case 'radar':
        return <Radar data={data} options={compiledOptions} />
      default:
        return null
    }
  }

  return (
    <div ref={shellRef} className="w-full">
      <RichPreviewShell
        kind="chart"
        title={title || normalized.title}
        source={source}
        error={null}
        warnings={warnings}
        tableData={tableData}
      >
        {isRadial ? (
          <div className="relative mx-auto aspect-square w-full max-w-[200px] sm:max-w-[220px] md:max-w-[240px] flex items-center justify-center p-1">
            {renderChart()}
          </div>
        ) : (
          <div className="relative h-48 sm:h-52 w-full p-1">{renderChart()}</div>
        )}
      </RichPreviewShell>
    </div>
  )
}
