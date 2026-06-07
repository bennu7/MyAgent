export type SupportedChartType =
  | 'doughnut'
  | 'pie'
  | 'bar'
  | 'horizontalBar'
  | 'line'
  | 'area'
  | 'polarArea'
  | 'radar'

export type ChartSemanticColor =
  | 'accent'
  | 'primary'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'muted'
  | 'auto'

export interface ChartDatasetSpec {
  label: string
  data: Array<number | null>
  color?: ChartSemanticColor
  fill?: boolean
  tension?: number
  stack?: string
}

export interface ChartOptionsSpec {
  showLegend?: boolean
  legendPosition?: 'top' | 'right' | 'bottom' | 'left'
  beginAtZero?: boolean
  stacked?: boolean
  showGrid?: boolean
  showPoints?: boolean
  animation?: boolean
  aspectRatio?: number
  min?: number
  max?: number
  indexAxis?: 'x' | 'y'
  percentage?: boolean
}

export interface ChartSpecV1 {
  version: 1
  type: SupportedChartType
  title?: string
  description?: string
  labels: string[]
  datasets: ChartDatasetSpec[]
  options?: ChartOptionsSpec
}
