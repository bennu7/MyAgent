import type { DateRange, Granularity } from '../types/token-usage'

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
 */
export function resolveChartGranularity(_range: DateRange, _totalMessages?: number): Granularity {
  return 'day'
}

/**
 * Format the x-axis label based on granularity.
 */
export function formatChartLabel(date: string, granularity: Granularity): string {
  if (granularity === 'hour') {
    const parts = date.split(' ')
    if (parts.length === 2) {
      return parts[1]
    }
    return date
  }
  if (granularity === 'week') {
    const parts = date.split('-W')
    return parts.length === 2 ? `W${parts[1]}` : date
  }
  if (granularity === 'month') {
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
  const parts = date.split('-')
  return parts.length === 3 ? `${parts[1]}-${parts[2]}` : date
}

/**
 * Filter x-axis labels for hourly buckets to prevent crowding.
 */
export function shouldShowHourlyLabel(
  index: number,
  total: number,
  granularity: Granularity
): boolean {
  if (granularity !== 'hour') return true
  const stride = Math.max(1, Math.ceil(total / 8))
  return index % stride === 0
}
