import { useEffect, useMemo, useState } from 'react'
import { Line } from 'react-chartjs-2'
import { registerChartComponents } from '../../lib/rich-preview/chart-registry'
import { createAreaGradient, getChartTheme } from '../../lib/theme/chart-theme'
import { useResolvedTheme } from '../../hooks/useResolvedTheme'
import {
  BarChart3,
  Calendar,
  ChevronDown,
  Folder,
  Layers,
  Maximize2,
  MessageSquare,
  RefreshCw
} from 'lucide-react'
import TokenUsageExpandedModal from './TokenUsageExpandedModal'
import type {
  DailyUsage,
  Granularity,
  ModelProviderUsage,
  ModelUsage,
  ProjectUsage,
  ProviderUsage,
  SessionUsage,
  Summary,
  DateRange,
  BreakdownTab
} from '@renderer/types/token-usage'
import {
  formatNumber,
  formatChartLabel,
  getRangeDates,
  RANGE_OPTIONS,
  resolveChartGranularity,
  shouldShowHourlyLabel
} from '@renderer/lib/token-usage-utils'

registerChartComponents()

function useTokenUsage(range: DateRange) {
  const [summary, setSummary] = useState<Summary | null>(null)
  const [byProject, setByProject] = useState<ProjectUsage[]>([])
  const [bySession, setBySession] = useState<SessionUsage[]>([])
  const [byModel, setByModel] = useState<ModelUsage[]>([])
  const [byProvider, setByProvider] = useState<ProviderUsage[]>([])
  const [byModelProvider, setByModelProvider] = useState<ModelProviderUsage[]>([])
  const [daily, setDaily] = useState<DailyUsage[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const filters = getRangeDates(range)
      // Always request daily granularity in the main settings view so the
      // chart shows discrete day buckets (e.g. 3 points for "Last 3 days")
      // instead of a busy hourly breakdown. The expanded modal still lets
      // users switch to hourly/weekly/monthly.
      const initialGranularity: Granularity = 'day'
      const [
        summaryRes,
        projectRes,
        sessionRes,
        dailyRes,
        modelRes,
        providerRes,
        modelProviderRes
      ] = await Promise.all([
        window.api.tokenUsage.getSummary(filters),
        window.api.tokenUsage.getByProject(filters),
        window.api.tokenUsage.getBySession(filters),
        window.api.tokenUsage.getDailyUsage({ ...filters, granularity: initialGranularity }),
        window.api.tokenUsage.getByModel(filters),
        window.api.tokenUsage.getByProvider(filters),
        window.api.tokenUsage.getByModelProvider(filters)
      ])

      if (summaryRes.success && summaryRes.data) {
        setSummary(summaryRes.data)
      } else {
        setError(summaryRes.error || 'Failed to load summary')
      }
      if (projectRes.success && projectRes.data) setByProject(projectRes.data)
      if (sessionRes.success && sessionRes.data) setBySession(sessionRes.data)
      if (dailyRes.success && dailyRes.data) setDaily(dailyRes.data)
      if (modelRes.success && modelRes.data) setByModel(modelRes.data)
      if (providerRes.success && providerRes.data) setByProvider(providerRes.data)
      if (modelProviderRes.success && modelProviderRes.data)
        setByModelProvider(modelProviderRes.data)
    } catch (err: any) {
      setError(err?.message || 'Failed to load token usage')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [range])

  return {
    summary,
    byProject,
    bySession,
    byModel,
    byProvider,
    byModelProvider,
    daily,
    loading,
    error,
    reload: load
  }
}

function StatCard({
  label,
  value,
  icon: Icon,
  subtext,
  className
}: {
  label: string
  value: string
  icon: React.ElementType
  subtext?: string
  className?: string
}) {
  return (
    <div
      className={`rounded-xl border border-border bg-panel/30 p-3 flex items-start gap-3 ${className || ''}`}
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</p>
        <p className="text-lg font-semibold text-foreground truncate">{value}</p>
        {subtext && <p className="text-[10px] text-muted-foreground truncate">{subtext}</p>}
      </div>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-panel/20 py-12 text-center">
      <BarChart3 className="size-8 text-muted-foreground/50 mb-2" />
      <p className="text-sm text-muted-foreground">No token usage data yet.</p>
      <p className="text-[11px] text-muted-foreground/70">
        Start a chat to begin tracking usage across projects and sessions.
      </p>
    </div>
  )
}

export default function TokenUsageSettings(): React.JSX.Element {
  const [range, setRange] = useState<DateRange>('3d')
  const [tab, setTab] = useState<BreakdownTab>('project')
  const [isRangeOpen, setIsRangeOpen] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const resolvedTheme = useResolvedTheme()
  const {
    summary,
    byProject,
    bySession,
    byModel,
    byProvider,
    byModelProvider,
    daily,
    loading,
    error,
    reload
  } = useTokenUsage(range)

  const theme = useMemo(() => getChartTheme(), [resolvedTheme])

  // Smart granularity: 3d range uses hourly buckets; longer ranges stay daily.
  const granularity = useMemo<Granularity>(
    () => resolveChartGranularity(range, summary?.messageCount ?? 0),
    [range, summary?.messageCount]
  )

  const chartData = useMemo(() => {
    return {
      labels: daily.map((d) => d.date),
      datasets: [
        {
          label: 'Input tokens',
          data: daily.map((d) => d.inputTokens),
          borderColor: theme.semanticColors.primary,
          backgroundColor: (context: any) => {
            const { chart } = context
            if (!chart.chartArea) return theme.semanticColors.primary
            return createAreaGradient(chart.ctx, chart.chartArea, theme.semanticColors.primary)
          },
          fill: true,
          tension: 0.35,
          pointRadius: granularity === 'hour' ? 2 : 3,
          pointHoverRadius: granularity === 'hour' ? 4 : 5,
          borderWidth: 2
        },
        {
          label: 'Output tokens',
          data: daily.map((d) => d.outputTokens),
          borderColor: theme.semanticColors.accent,
          backgroundColor: (context: any) => {
            const { chart } = context
            if (!chart.chartArea) return theme.semanticColors.accent
            return createAreaGradient(chart.ctx, chart.chartArea, theme.semanticColors.accent, 0.22)
          },
          fill: true,
          tension: 0.35,
          pointRadius: granularity === 'hour' ? 2 : 3,
          pointHoverRadius: granularity === 'hour' ? 4 : 5,
          borderWidth: 2
        },
        {
          label: 'Cached tokens',
          data: daily.map((d) => d.cachedReadTokens || 0),
          borderColor: '#22d3ee',
          backgroundColor: (context: any) => {
            const { chart } = context
            if (!chart.chartArea) return '#22d3ee'
            return createAreaGradient(chart.ctx, chart.chartArea, '#22d3ee', 0.22)
          },
          fill: true,
          tension: 0.35,
          pointRadius: granularity === 'hour' ? 2 : 3,
          pointHoverRadius: granularity === 'hour' ? 4 : 5,
          borderWidth: 2
        }
      ]
    }
  }, [daily, theme, granularity])

  const chartOptions = useMemo(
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
            title: (items: any[]) => {
              if (!items.length) return ''
              const raw = items[0].label
              return formatChartLabel(raw, granularity)
            },
            label: (context: any) => {
              const label = context.dataset.label || ''
              const value = Number(context.parsed.y)
              return `${label}: ${formatNumber(value)}`
            }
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

  const hasData = summary && summary.totalTokens > 0

  return (
    <div className="space-y-5 animate-in fade-in duration-150 p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Token Usage
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Track usage across projects and chat sessions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              onClick={() => setIsRangeOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted/30 transition-colors"
            >
              <Calendar className="size-3.5 text-muted-foreground" />
              {RANGE_OPTIONS.find((r) => r.value === range)?.label}
              <ChevronDown className="size-3 text-muted-foreground" />
            </button>
            {isRangeOpen && (
              <div className="absolute right-0 top-full z-20 mt-1 w-36 rounded-lg border border-border bg-popover shadow-lg py-1">
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => {
                      setRange(opt.value)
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
            )}
          </div>
          <button
            onClick={() => void reload()}
            disabled={loading}
            aria-label="Refresh token usage"
            className="flex size-7 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {hasData && (
            <button
              onClick={() => setIsExpanded(true)}
              aria-label="Expand token usage dashboard"
              title="Expand dashboard"
              className="flex size-7 items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
            >
              <Maximize2 className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      {!hasData && !loading && !error && <EmptyState />}

      {hasData && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-3">
            <StatCard
              label="Total Tokens"
              value={formatNumber(summary!.totalTokens)}
              icon={BarChart3}
              subtext={`${formatNumber(summary!.inputTokens)} in · ${formatNumber(summary!.outputTokens)} out`}
            />
            <StatCard
              label="Cached Tokens"
              value={formatNumber(summary!.cachedReadTokens || 0)}
              icon={Layers}
              subtext="Tokens saved via caching"
            />
            <StatCard
              label="Sessions"
              value={formatNumber(summary!.sessionCount)}
              icon={MessageSquare}
              subtext={`${formatNumber(summary!.messageCount)} assistant messages`}
            />
            <StatCard label="Projects" value={formatNumber(summary!.projectCount)} icon={Folder} />
            <StatCard
              label="Avg per Message"
              value={
                summary!.messageCount > 0
                  ? formatNumber(Math.round(summary!.totalTokens / summary!.messageCount))
                  : '0'
              }
              icon={Layers}
              className="col-span-2"
            />
          </div>

          {/* Chart */}
          <div className="rounded-xl border border-border bg-panel/30 p-3">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">
              Daily Usage
            </p>
            <div className="h-52 w-full">
              {daily.length > 0 ? (
                <Line data={chartData} options={chartOptions} />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  No daily data for the selected range
                </div>
              )}
            </div>
          </div>

          {/* Breakdown tabs */}
          <div className="rounded-xl border border-border bg-panel/30 overflow-hidden">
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
                  className={`flex-1 px-2 py-2 text-xs font-medium transition-colors ${
                    tab === id
                      ? 'bg-accent/10 text-accent'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/20'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="max-h-64 overflow-y-auto">
              {tab === 'project' && (
                <table className="w-full text-xs">
                  <thead className="bg-muted/20 text-muted-foreground sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Project</th>
                      <th className="px-3 py-2 text-right font-medium">Messages</th>
                      <th className="px-3 py-2 text-right font-medium">Cached</th>
                      <th className="px-3 py-2 text-right font-medium">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byProject.map((p) => (
                      <tr key={p.projectId} className="hover:bg-muted/10">
                        <td className="px-3 py-2 text-foreground truncate max-w-[180px]">
                          {p.projectName}
                        </td>
                        <td className="px-3 py-2 text-right text-muted-foreground">
                          {formatNumber(p.messageCount)}
                        </td>
                        <td className="px-3 py-2 text-right text-muted-foreground text-cyan-400">
                          {formatNumber(p.cachedReadTokens || 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-foreground">
                          {formatNumber(p.totalTokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'session' && (
                <table className="w-full text-xs">
                  <thead className="bg-muted/20 text-muted-foreground sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Session</th>
                      <th className="px-3 py-2 text-right font-medium">Msgs</th>
                      <th className="px-3 py-2 text-right font-medium">Cached</th>
                      <th className="px-3 py-2 text-right font-medium">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {bySession.map((s) => (
                      <tr key={s.sessionId} className="hover:bg-muted/10">
                        <td className="px-3 py-2">
                          <div className="text-foreground truncate max-w-[180px]">
                            {s.sessionTitle}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate max-w-[180px]">
                            {s.projectName}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right text-muted-foreground">
                          {formatNumber(s.messageCount)}
                        </td>
                        <td className="px-3 py-2 text-right text-muted-foreground text-cyan-400">
                          {formatNumber(s.cachedReadTokens || 0)}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-foreground">
                          {formatNumber(s.totalTokens)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tab === 'model' && (
                <table className="w-full text-xs">
                  <thead className="bg-muted/20 text-muted-foreground sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Model</th>
                      <th className="px-3 py-2 text-right font-medium">In</th>
                      <th className="px-3 py-2 text-right font-medium">Out</th>
                      <th className="px-3 py-2 text-right font-medium">Cached</th>
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byModel.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-4 text-center text-muted-foreground text-[11px]"
                        >
                          No model data yet — send a chat to start tracking
                        </td>
                      </tr>
                    ) : (
                      byModel.map((m) => (
                        <tr key={m.modelId} className="hover:bg-muted/10">
                          <td className="px-3 py-2 text-foreground font-mono text-[10px] truncate max-w-[160px]">
                            {m.modelId}
                          </td>
                          <td className="px-3 py-2 text-right text-muted-foreground">
                            {formatNumber(m.inputTokens)}
                          </td>
                          <td className="px-3 py-2 text-right text-muted-foreground">
                            {formatNumber(m.outputTokens)}
                          </td>
                          <td className="px-3 py-2 text-right text-muted-foreground text-cyan-400">
                            {formatNumber(m.cachedReadTokens || 0)}
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-foreground">
                            {formatNumber(m.totalTokens)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {tab === 'provider' && (
                <table className="w-full text-xs">
                  <thead className="bg-muted/20 text-muted-foreground sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Provider</th>
                      <th className="px-3 py-2 text-right font-medium">In</th>
                      <th className="px-3 py-2 text-right font-medium">Out</th>
                      <th className="px-3 py-2 text-right font-medium">Cached</th>
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {byProvider.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-3 py-4 text-center text-muted-foreground text-[11px]"
                        >
                          No provider data yet — send a chat to start tracking
                        </td>
                      </tr>
                    ) : (
                      byProvider.map((p) => (
                        <tr key={p.providerId} className="hover:bg-muted/10">
                          <td className="px-3 py-2 text-foreground capitalize">{p.providerId}</td>
                          <td className="px-3 py-2 text-right text-muted-foreground">
                            {formatNumber(p.inputTokens)}
                          </td>
                          <td className="px-3 py-2 text-right text-muted-foreground">
                            {formatNumber(p.outputTokens)}
                          </td>
                          <td className="px-3 py-2 text-right text-muted-foreground text-cyan-400">
                            {formatNumber(p.cachedReadTokens || 0)}
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-foreground">
                            {formatNumber(p.totalTokens)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {/* Click outside to close range dropdown */}
      {isRangeOpen && <div className="fixed inset-0 z-10" onClick={() => setIsRangeOpen(false)} />}

      {/* Expanded dashboard modal */}
      {isExpanded && hasData && (
        <TokenUsageExpandedModal
          summary={summary!}
          byProject={byProject}
          bySession={bySession}
          byModel={byModel}
          byProvider={byProvider}
          byModelProvider={byModelProvider}
          daily={daily}
          range={range}
          loading={loading}
          onClose={() => setIsExpanded(false)}
          onRangeChange={setRange}
          onReload={reload}
        />
      )}
    </div>
  )
}
