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
import { Loader2, Terminal } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'

// Register tree-shaken Chart.js modules once on chunk import
registerChartComponents()

interface ChartPreviewProps {
  source: string
  title?: string
}

/**
 * Lazy-loaded component to parse, validate, and render canvas charts with active theme synchronization.
 */
export default function ChartPreview({ source, title }: ChartPreviewProps) {
  const resolvedTheme = useResolvedTheme()
  const shellRef = useRef<HTMLDivElement>(null)
  const elementVisible = useElementVisibility(shellRef)

  const activeSessionId = useChatSessionStore((state) => state.activeSessionId)
  const isRunning = useChatSessionStore((state) =>
    activeSessionId ? !!state.runningSessionIds[activeSessionId] : false
  )

  const [normalized, setNormalized] = useState<NormalizedChartSpec | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  // 1. Parse and normalize JSON specifications safely on source/theme/retry changes
  useEffect(() => {
    if (!elementVisible || isRunning) return

    try {
      const parsedSpec = validateChartSpec(source)
      const normalizedSpec = normalizeChartSpec(parsedSpec)
      setNormalized(normalizedSpec)
      setError(null)
    } catch (err: any) {
      console.error('Chart specification validation or normalization error:', err)
      setError(err?.message || 'Invalid chart specification')
      setNormalized(null)
    }
  }, [source, resolvedTheme, elementVisible, retryKey, isRunning])

  // 2. Compile normalized options into direct Chart.js config payloads
  const chartConfig = useMemo<CompiledChartConfig | null>(() => {
    if (!normalized) return null
    return compileChartConfig(normalized)
  }, [normalized, resolvedTheme])

  const handleRetry = () => {
    setRetryKey((prev) => prev + 1)
  }

  // Live Editor Preview during active agent streaming
  if (isRunning) {
    return (
      <div className="w-full my-4 rounded-xl border border-border bg-muted/20 overflow-hidden shadow-sm">
        {/* Editor Header */}
        <div className="flex items-center justify-between border-b border-border bg-panel/60 px-4 py-2.5 text-xs select-none">
          <div className="flex items-center gap-2 text-muted-foreground font-medium">
            <Terminal className="h-4.5 w-4.5 text-accent" />
            <span className="font-mono text-foreground/90">chart-spec.json</span>
          </div>
          <span className="text-[10px] uppercase tracking-wider font-semibold text-accent bg-accent/10 border border-accent/25 px-2 py-0.5 rounded-full animate-pulse">
            Streaming...
          </span>
        </div>
        {/* Code Block Container */}
        <div className="p-4 font-mono text-[13px] text-foreground/85 leading-relaxed bg-background/40 overflow-x-auto whitespace-pre select-all max-h-72 scrollbar-thin">
          {source}
        </div>
        {/* Info Footer */}
        <div className="px-4 py-2 border-t border-border bg-panel/20 text-[10px] text-muted-foreground/80 italic text-right select-none">
          Interactive chart will render once the response completes
        </div>
      </div>
    )
  }

  // Fallback if not visible yet (IntersectionObserver lazy-load)
  if (!elementVisible) {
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
