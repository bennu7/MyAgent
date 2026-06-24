import { useEffect, useMemo, useState } from 'react'
import { Bar, Line } from 'react-chartjs-2'
import { registerChartComponents } from '../../lib/rich-preview/chart-registry'
import { getChartTheme, adjustOpacity, createAreaGradient } from '../../lib/theme/chart-theme'
import { useResolvedTheme } from '../../hooks/useResolvedTheme'
import {
  BarChart3,
  Calendar,
  ChevronDown,
  Folder,
  Layers,
  MessageSquare,
  RefreshCw,
  X
} from 'lucide-react'

registerChartComponents()

export type DateRange = '3d' | '7d' | '30d' | '90d' | 'all'
type BreakdownTab = 'project' | 'session' | 'model' | 'provider'
export type Granularity = 'hour' | 'day' | 'week' | 'month'

export interface Summary {
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
  sessionCount: number
  projectCount: number
}

export interface ProjectUsage {
  projectId: string
  projectName: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
}

export interface SessionUsage {
  sessionId: string
  sessionTitle: string
  projectId: string
  projectName: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
  lastUsedAt: string
}

export interface DailyUsage {
  date: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelUsage {
  modelId: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
}

export interface ProviderUsage {
  providerId: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelProviderUsage {
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  messageCount: number
}

export interface DailyModelUsage {
  date: string
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

export const RANGE_OPTIONS: { value: DateRange; label: string }[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' }
]

export function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return n.toLocaleString('en-US')
}

export function getRangeDates(range: DateRange): { startDate?: string; endDate?: string } {
  if (range === 'all') return {}
  const days = range === '3d' ? 3 : range === '7d' ? 7 : range === '30d' ? 30 : 90
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days)
  return { startDate: start.toISOString() }
}

/**
 * Default granularity picker for the daily usage chart.
 *
 * The main settings view always uses daily granularity so the chart reads
 * cleanly as a small number of discrete days (e.g. 3 points for "Last 3
 * days"). Users can still manually switch to hourly/weekly/monthly in the
 * expanded dashboard.
 */
export function resolveChartGranularity(_range: DateRange, _totalMessages?: number): Granularity {
  return 'day'
}

/**
 * Format the x-axis label based on granularity. Buckets come back as either
 * `YYYY-MM-DD` or `YYYY-MM-DD HH:00` from SQLite.
 */
export function formatChartLabel(date: string, granularity: Granularity): string {
  if (granularity === 'hour') {
    // date looks like "2026-06-24 14:00"
    const parts = date.split(' ')
    if (parts.length === 2) {
      return parts[1] // "14:00"
    }
    return date
  }
  if (granularity === 'week') {
    // "2026-W26" → "W26"
    const parts = date.split('-W')
    return parts.length === 2 ? `W${parts[1]}` : date
  }
  if (granularity === 'month') {
    // "2026-06" → "Jun '26"
    const [year, month] = date.split('-')
    const monthNames = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec'
    ]
    const monthIdx = month ? Number(month) - 1 : -1
    if (year && monthIdx >= 0 && monthIdx < 12) {
      return `${monthNames[monthIdx]} '${year.slice(2)}`
    }
    return date
  }
  // day: "2026-06-24" → "06-24"
  const parts = date.split('-')
  return parts.length === 3 ? `${parts[1]}-${parts[2]}` : date
}

/**
 * For hourly buckets, only show every Nth label on the x-axis so we don't
 * crowd the chart. Returns true when the label should be rendered.
 */
export function shouldShowHourlyLabel(
  index: number,
  total: number,
  granularity: Granularity
): boolean {
  if (granularity !== 'hour') return true
  // Aim for ~8 visible labels across the chart regardless of bucket count.
  const stride = Math.max(1, Math.ceil(total / 8))
  return index % stride === 0
}

function StatCard({
  label,
  value,
  icon: Icon,
  subtext
}: {
  label: string
  value: string
  icon: React.ElementType
  subtext?: string
}) {
  return (
    <div className="rounded-xl border border-border bg-background p-4 flex items-start gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</p>
        <p className="text-xl font-bold text-foreground leading-tight">{value}</p>
        {subtext && <p className="text-[10px] text-muted-foreground truncate mt-0.5">{subtext}</p>}
      </div>
    </div>
  )
}

interface Props {
  summary: Summary
  byProject: ProjectUsage[]
  bySession: SessionUsage[]
  byModel: ModelUsage[]
  byProvider: ProviderUsage[]
  byModelProvider: ModelProviderUsage[]
  daily: DailyUsage[]
  range: DateRange
  loading: boolean
  onClose: () => void
  onRangeChange: (r: DateRange) => void
  onReload: () => void
  projectId?: string
}

export default function TokenUsageExpandedModal({
  summary,
  byProject,
  bySession,
  byModel,
  byProvider,
  byModelProvider,
  daily,
  range,
  loading,
  onClose,
  onRangeChange,
  onReload,
  projectId
}: Props): React.JSX.Element {
  const [tab, setTab] = useState<BreakdownTab>('project')
  const [isRangeOpen, setIsRangeOpen] = useState(false)
  const [granularity, setGranularity] = useState<Granularity>('day')
  const [dailyByModel, setDailyByModel] = useState<DailyModelUsage[]>([])
  const resolvedTheme = useResolvedTheme()
  const theme = useMemo(() => getChartTheme(), [resolvedTheme])

  // Fetch per-model daily breakdown whenever range or granularity changes
  useEffect(() => {
    const filters = {
      ...(range !== 'all' ? getRangeDates(range) : {}),
      ...(projectId ? { projectId } : {}),
      granularity
    }
    window.api.tokenUsage
      .getDailyByModel(filters)
      .then((res) => {
        if (res.success && res.data) setDailyByModel(res.data)
        else setDailyByModel([])
      })
      .catch(() => setDailyByModel([]))
  }, [range, granularity, projectId])

  // Fallback area-fill line chart (input vs output, for pre-migration data)
  const lineChartData = useMemo(
    () => ({
      labels: daily.map((d) => d.date),
      datasets: [
        {
          label: 'Input tokens',
          data: daily.map((d) => d.inputTokens),
          borderColor: theme.semanticColors.primary,
          backgroundColor: (context: any) => {
            const { chart } = context
            if (!chart.chartArea) return adjustOpacity(theme.semanticColors.primary, 0.3)
            return createAreaGradient(chart.ctx, chart.chartArea, theme.semanticColors.primary)
          },
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2
        },
        {
          label: 'Output tokens',
          data: daily.map((d) => d.outputTokens),
          borderColor: theme.semanticColors.accent,
          backgroundColor: (context: any) => {
            const { chart } = context
            if (!chart.chartArea) return adjustOpacity(theme.semanticColors.accent, 0.2)
            return createAreaGradient(chart.ctx, chart.chartArea, theme.semanticColors.accent, 0.22)
          },
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2
        }
      ]
    }),
    [daily, theme]
  )

  const lineChartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: {
          position: 'top' as const,
          labels: { color: theme.text, font: { size: 11 }, boxWidth: 10 }
        },
        tooltip: {
          backgroundColor: theme.tooltipBackground,
          titleColor: theme.tooltipText,
          bodyColor: theme.tooltipText,
          borderColor: theme.border,
          borderWidth: 1,
          callbacks: {
            label: (context: any) =>
              `${context.dataset.label}: ${formatNumber(Number(context.parsed.y))}`
          }
        }
      },
      scales: {
        x: {
          ticks: {
            color: theme.mutedText,
            font: { size: 10 },
            callback: function (this: any, value: any, index: number) {
              const label = this.getLabelForValue(value)
              if (!shouldShowHourlyLabel(index, daily.length, granularity)) {
                return ''
              }
              return formatChartLabel(label, granularity)
            }
          },
          grid: { color: theme.grid }
        },
        y: {
          ticks: {
            color: theme.mutedText,
            font: { size: 10 },
            callback: (value: any) => formatNumber(Number(value))
          },
          grid: { color: theme.grid },
          beginAtZero: true
        }
      }
    }),
    [theme, granularity, daily.length]
  )

  // Stacked bar chart — one dataset per model, colour from palette
  const allDates = useMemo(
    () => Array.from(new Set(dailyByModel.map((r) => r.date))).sort(),
    [dailyByModel]
  )

  const barChartData = useMemo(() => {
    const modelIds = Array.from(new Set(dailyByModel.map((r) => r.modelId)))

    const datasets = modelIds.map((modelId, i) => {
      const color = theme.palette[i % theme.palette.length]
      // Build a lookup: date → totalTokens for this model
      const byDate = new Map<string, number>()
      for (const row of dailyByModel) {
        if (row.modelId === modelId) byDate.set(row.date, row.totalTokens)
      }
      return {
        label: modelId,
        data: allDates.map((d) => byDate.get(d) ?? 0),
        backgroundColor: color,
        borderWidth: 0,
        borderRadius: 2,
        stack: 'usage'
      }
    })

    return { labels: allDates, datasets }
  }, [dailyByModel, theme, allDates])

  const barChartOptions = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: {
          position: 'bottom' as const,
          labels: {
            color: theme.text,
            font: { size: 10 },
            boxWidth: 10,
            padding: 12
          }
        },
        tooltip: {
          backgroundColor: theme.tooltipBackground,
          titleColor: theme.tooltipText,
          bodyColor: theme.tooltipText,
          borderColor: theme.border,
          borderWidth: 1,
          callbacks: {
            title: (items: any[]) => items[0]?.label ?? '',
            afterTitle: (items: any[]) => {
              const total = items.reduce((s: number, i: any) => s + (i.parsed?.y ?? 0), 0)
              return `Total  ${formatNumber(total)}`
            },
            label: (ctx: any): string | void => {
              const v = ctx.parsed?.y ?? 0
              if (v === 0) return
              return `  ${ctx.dataset.label}  ${formatNumber(v)}`
            }
          }
        }
      },
      scales: {
        x: {
          stacked: true,
          ticks: {
            color: theme.mutedText,
            font: { size: 10 },
            callback: function (this: any, value: any, index: number) {
              const label = this.getLabelForValue(value)
              if (!shouldShowHourlyLabel(index, allDates.length, granularity)) {
                return ''
              }
              return formatChartLabel(label, granularity)
            }
          },
          grid: { color: theme.grid }
        },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: {
            color: theme.mutedText,
            font: { size: 10 },
            callback: (value: any) => formatNumber(Number(value))
          },
          grid: { color: theme.grid }
        }
      }
    }),
    [theme, granularity, allDates]
  )

  const hasBarData = dailyByModel.length > 0

  // Prefer joined model+provider data; fall back to model-only
  const topModels = useMemo(() => {
    if (byModelProvider.length > 0) {
      return byModelProvider
        .slice()
        .sort((a, b) => b.totalTokens - a.totalTokens)
        .slice(0, 8)
        .map((m) => ({
          modelId: m.modelId,
          providerId: m.providerId,
          totalTokens: m.totalTokens,
          messageCount: m.messageCount
        }))
    }
    return byModel
      .slice()
      .sort((a, b) => b.totalTokens - a.totalTokens)
      .slice(0, 8)
      .map((m) => ({
        modelId: m.modelId,
        providerId: '',
        totalTokens: m.totalTokens,
        messageCount: m.messageCount
      }))
  }, [byModelProvider, byModel])

  const rangeLabel = RANGE_OPTIONS.find((r) => r.value === range)?.label ?? ''
  const avgPerMsg =
    summary.messageCount > 0 ? Math.round(summary.totalTokens / summary.messageCount) : 0

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-background/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="relative my-6 w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
        {/* Sticky header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-background px-6 py-4">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="size-5 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">Token Usage</h2>
              <p className="text-[11px] text-muted-foreground">
                Track usage across projects and chat sessions.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* Range picker */}
            <div className="relative">
              <button
                onClick={() => setIsRangeOpen((v) => !v)}
                className="flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-xs text-foreground hover:bg-muted/30 transition-colors"
              >
                <Calendar className="size-3.5 text-muted-foreground" />
                {rangeLabel}
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
              {isRangeOpen && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setIsRangeOpen(false)} />
                  <div className="absolute right-0 top-full z-30 mt-1 w-36 rounded-lg border border-border bg-popover py-1 shadow-lg">
                    {RANGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => {
                          onRangeChange(opt.value)
                          setIsRangeOpen(false)
                        }}
                        className={`w-full px-3 py-1.5 text-left text-xs transition-colors ${
                          range === opt.value
                            ? 'bg-accent/10 text-accent'
                            : 'text-popover-foreground hover:bg-muted/30'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {/* Refresh */}
            <button
              onClick={() => void onReload()}
              disabled={loading}
              aria-label="Refresh"
              className="flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {/* Close */}
            <button
              onClick={onClose}
              aria-label="Close expanded view"
              className="flex size-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="space-y-5 p-6">
          {/* Stat cards */}
          <div className="grid grid-cols-4 gap-3">
            <StatCard
              label="Total Tokens"
              value={formatNumber(summary.totalTokens)}
              icon={BarChart3}
              subtext={`${formatNumber(summary.inputTokens)} in · ${formatNumber(summary.outputTokens)} out`}
            />
            <StatCard
              label="Sessions"
              value={formatNumber(summary.sessionCount)}
              icon={MessageSquare}
              subtext={`${formatNumber(summary.messageCount)} assistant messages`}
            />
            <StatCard label="Projects" value={formatNumber(summary.projectCount)} icon={Folder} />
            <StatCard label="Avg / Message" value={formatNumber(avgPerMsg)} icon={Layers} />
          </div>

          {/* Chart + Top Models */}
          <div className="grid grid-cols-[1fr_260px] gap-4">
            {/* Usage chart — stacked bar by model (or fallback line) */}
            <div className="rounded-xl border border-border bg-panel/30 p-4">
              {/* Card header: title + granularity toggle */}
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {hasBarData ? 'Usage by Model' : 'Daily Usage'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {hasBarData
                      ? 'Token usage stacked by model'
                      : 'Input & output tokens over time'}
                  </p>
                </div>
                {/* Granularity segmented control */}
                <div className="flex shrink-0 items-center rounded-lg border border-border bg-muted/20 p-0.5 text-[10px]">
                  {(
                    [
                      { value: 'hour', label: 'Hourly' },
                      { value: 'day', label: 'Daily' },
                      { value: 'week', label: 'Weekly' },
                      { value: 'month', label: 'Monthly' }
                    ] as { value: Granularity; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => setGranularity(opt.value)}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        granularity === opt.value
                          ? 'bg-accent/15 text-accent font-medium'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-72">
                {hasBarData ? (
                  <Bar data={barChartData} options={barChartOptions} />
                ) : daily.length > 0 ? (
                  <Line data={lineChartData} options={lineChartOptions} />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    No daily data for this range
                  </div>
                )}
              </div>
              {!hasBarData && daily.length > 0 && (
                <p className="mt-2 text-center text-[10px] text-muted-foreground/60">
                  Model breakdown unavailable for messages recorded before tracking was enabled.
                </p>
              )}
            </div>

            {/* Top Models panel */}
            <div className="flex flex-col rounded-xl border border-border bg-panel/30 p-4">
              <div className="mb-3">
                <p className="text-sm font-medium text-foreground">Top models</p>
                <p className="text-[11px] text-muted-foreground">
                  By token count, {rangeLabel.toLowerCase()}.
                </p>
              </div>

              {topModels.length === 0 ? (
                <div className="flex flex-1 items-center justify-center">
                  <p className="text-center text-xs text-muted-foreground">
                    No model data yet.
                    <br />
                    <span className="text-[10px] text-muted-foreground/70">
                      Send a chat to start tracking.
                    </span>
                  </p>
                </div>
              ) : (
                <div className="flex-1 space-y-3.5 overflow-hidden">
                  {topModels.map((m, i) => {
                    const pct =
                      summary.totalTokens > 0 ? (m.totalTokens / summary.totalTokens) * 100 : 0
                    const color = theme.palette[i % theme.palette.length]
                    return (
                      <div key={`${m.modelId}-${m.providerId}`}>
                        <div className="flex items-baseline justify-between gap-1 mb-0.5">
                          <span className="truncate font-mono text-[10px] text-foreground max-w-[160px]">
                            {m.modelId}
                          </span>
                          <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                            {pct.toFixed(0)}%
                          </span>
                        </div>
                        {m.providerId && (
                          <p className="text-[9px] capitalize text-muted-foreground/60 mb-1">
                            {m.providerId}
                          </p>
                        )}
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/30">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, backgroundColor: color }}
                          />
                        </div>
                        <p className="mt-0.5 text-[9px] text-muted-foreground/70">
                          {formatNumber(m.totalTokens)} tokens · {m.messageCount} msgs
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Summary stats at bottom */}
              <div className="mt-4 space-y-1.5 border-t border-border pt-4">
                <div className="flex justify-between text-[10px]">
                  <span className="text-muted-foreground">Total tokens</span>
                  <span className="font-medium text-foreground">
                    {formatNumber(summary.totalTokens)}
                  </span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-muted-foreground">Avg tokens / request</span>
                  <span className="font-medium text-foreground">{formatNumber(avgPerMsg)}</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-muted-foreground">Requests</span>
                  <span className="font-medium text-foreground">
                    {formatNumber(summary.messageCount)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Provider breakdown (shown when data available) */}
          {byProvider.length > 0 && (
            <div className="rounded-xl border border-border bg-panel/30 p-4">
              <p className="mb-1 text-sm font-medium text-foreground">By Provider</p>
              <p className="mb-4 text-[11px] text-muted-foreground">
                Token distribution across providers
              </p>
              <div className="space-y-3">
                {byProvider
                  .slice()
                  .sort((a, b) => b.totalTokens - a.totalTokens)
                  .map((p, i) => {
                    const pct =
                      summary.totalTokens > 0
                        ? Math.round((p.totalTokens / summary.totalTokens) * 100)
                        : 0
                    const color = theme.palette[i % theme.palette.length]
                    return (
                      <div key={p.providerId} className="flex items-center gap-3">
                        <span className="w-24 shrink-0 text-xs capitalize text-foreground">
                          {p.providerId}
                        </span>
                        <div className="flex-1 overflow-hidden rounded-full bg-muted/30 h-2">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pct}%`, backgroundColor: color }}
                          />
                        </div>
                        <span className="w-8 shrink-0 text-right text-[11px] text-muted-foreground">
                          {pct}%
                        </span>
                        <span className="w-16 shrink-0 text-right text-xs font-medium text-foreground">
                          {formatNumber(p.totalTokens)}
                        </span>
                      </div>
                    )
                  })}
              </div>
            </div>
          )}

          {/* Full breakdown table */}
          <div className="overflow-hidden rounded-xl border border-border bg-panel/30">
            <div className="flex border-b border-border">
              {(
                [
                  { id: 'project', label: 'Project' },
                  { id: 'session', label: 'Session' },
                  { id: 'model', label: 'Model' },
                  { id: 'provider', label: 'Provider' }
                ] as { id: BreakdownTab; label: string }[]
              ).map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => setTab(id)}
                  className={`flex-1 px-2 py-2.5 text-xs font-medium transition-colors ${
                    tab === id
                      ? 'border-b-2 border-accent bg-accent/10 text-accent'
                      : 'text-muted-foreground hover:bg-muted/20 hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="max-h-80 overflow-y-auto">
              {tab === 'project' && (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/20 text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Project</th>
                      <th className="px-4 py-2.5 text-right font-medium">Messages</th>
                      <th className="px-4 py-2.5 text-right font-medium">Input</th>
                      <th className="px-4 py-2.5 text-right font-medium">Output</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byProject.map((p) => (
                      <tr key={p.projectId} className="hover:bg-muted/10">
                        <td className="px-4 py-2.5 text-foreground">{p.projectName}</td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(p.messageCount)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(p.inputTokens)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(p.outputTokens)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-foreground">
                          {formatNumber(p.totalTokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'session' && (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/20 text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Session</th>
                      <th className="px-4 py-2.5 text-right font-medium">Msgs</th>
                      <th className="px-4 py-2.5 text-right font-medium">Input</th>
                      <th className="px-4 py-2.5 text-right font-medium">Output</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {bySession.map((s) => (
                      <tr key={s.sessionId} className="hover:bg-muted/10">
                        <td className="px-4 py-2.5">
                          <div className="max-w-[240px] truncate text-foreground">
                            {s.sessionTitle}
                          </div>
                          <div className="max-w-[240px] truncate text-[10px] text-muted-foreground">
                            {s.projectName}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(s.messageCount)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(s.inputTokens)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">
                          {formatNumber(s.outputTokens)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-medium text-foreground">
                          {formatNumber(s.totalTokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'model' && (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/20 text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Model</th>
                      <th className="px-4 py-2.5 text-left font-medium">Provider</th>
                      <th className="px-4 py-2.5 text-right font-medium">Requests</th>
                      <th className="px-4 py-2.5 text-right font-medium">Input</th>
                      <th className="px-4 py-2.5 text-right font-medium">Output</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byModelProvider.length > 0 ? (
                      byModelProvider
                        .slice()
                        .sort((a, b) => b.totalTokens - a.totalTokens)
                        .map((m) => (
                          <tr key={`${m.modelId}-${m.providerId}`} className="hover:bg-muted/10">
                            <td className="max-w-[200px] truncate px-4 py-2.5 font-mono text-[10px] text-foreground">
                              {m.modelId}
                            </td>
                            <td className="px-4 py-2.5 capitalize text-muted-foreground">
                              {m.providerId}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.messageCount)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.inputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.outputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-foreground">
                              {formatNumber(m.totalTokens)}
                            </td>
                          </tr>
                        ))
                    ) : byModel.length > 0 ? (
                      byModel
                        .slice()
                        .sort((a, b) => b.totalTokens - a.totalTokens)
                        .map((m) => (
                          <tr key={m.modelId} className="hover:bg-muted/10">
                            <td
                              className="max-w-[220px] truncate px-4 py-2.5 font-mono text-[10px] text-foreground"
                              colSpan={2}
                            >
                              {m.modelId}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.messageCount)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.inputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(m.outputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-foreground">
                              {formatNumber(m.totalTokens)}
                            </td>
                          </tr>
                        ))
                    ) : (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-6 text-center text-[11px] text-muted-foreground"
                        >
                          No model data yet — send a chat to start tracking
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {tab === 'provider' && (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/20 text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Provider</th>
                      <th className="px-4 py-2.5 text-right font-medium">Requests</th>
                      <th className="px-4 py-2.5 text-right font-medium">Input</th>
                      <th className="px-4 py-2.5 text-right font-medium">Output</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byProvider.length > 0 ? (
                      byProvider
                        .slice()
                        .sort((a, b) => b.totalTokens - a.totalTokens)
                        .map((p) => (
                          <tr key={p.providerId} className="hover:bg-muted/10">
                            <td className="px-4 py-2.5 capitalize text-foreground">
                              {p.providerId}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(p.messageCount)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(p.inputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right text-muted-foreground">
                              {formatNumber(p.outputTokens)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-medium text-foreground">
                              {formatNumber(p.totalTokens)}
                            </td>
                          </tr>
                        ))
                    ) : (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-6 text-center text-[11px] text-muted-foreground"
                        >
                          No provider data yet — send a chat to start tracking
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
