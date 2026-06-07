import { ChartSpecV1 } from './chart-spec'
import { VISUAL_LIMITS } from './visual-limits'
import { getChartTheme } from '../theme/chart-theme'

export interface NormalizedDataset {
  label: string
  data: Array<number | null>
  backgroundColor: string | string[]
  borderColor: string | string[]
  borderWidth?: number
  fill?: boolean
  tension?: number
  stack?: string
  pointRadius?: number
  pointHoverRadius?: number
}

export interface NormalizedChartSpec {
  type: 'doughnut' | 'pie' | 'bar' | 'line' | 'polarArea' | 'radar'
  title: string
  description: string
  labels: string[]
  datasets: NormalizedDataset[]
  options: {
    indexAxis?: 'x' | 'y'
    showLegend: boolean
    legendPosition: 'top' | 'right' | 'bottom' | 'left'
    beginAtZero: boolean
    stacked: boolean
    showGrid: boolean
    showPoints: boolean
    animation: boolean
    aspectRatio?: number
    min?: number
    max?: number
    percentage: boolean
  }
  tableData: {
    headers: string[]
    rows: Array<Array<string | number | null>>
  }
  warnings: string[]
}

/**
 * Normalizes a validated ChartSpecV1 spec into a format directly consumable by Chart.js components,
 * applying color mappings, theme adaptations, downsampling, and generating tabular data.
 */
export function normalizeChartSpec(spec: ChartSpecV1): NormalizedChartSpec {
  const theme = getChartTheme()
  const warnings: string[] = []

  // 1. Normalize chart type
  let type: 'doughnut' | 'pie' | 'bar' | 'line' | 'polarArea' | 'radar' = 'bar'
  let indexAxis: 'x' | 'y' | undefined = spec.options?.indexAxis

  if (spec.type === 'horizontalBar') {
    type = 'bar'
    indexAxis = 'y'
  } else if (spec.type === 'area') {
    type = 'line'
  } else {
    type = spec.type as any
  }

  // 2. Perform Downsampling if data point count is large
  let labels = [...spec.labels]
  let datasetsSource = spec.datasets.map((d) => ({
    ...d,
    data: [...d.data]
  }))

  const maxPointsAllowed = VISUAL_LIMITS.line.maxPoints
  const warningPointsThreshold = VISUAL_LIMITS.line.warningPoints

  if (labels.length > maxPointsAllowed) {
    warnings.push(
      `Dataset truncated from ${labels.length} to ${maxPointsAllowed} points for stability.`
    )
    labels = labels.slice(0, maxPointsAllowed)
    datasetsSource = datasetsSource.map((d) => ({
      ...d,
      data: d.data.slice(0, maxPointsAllowed)
    }))
  }

  // Systematic downsampling for line/bar charts if > 1000 points to keep UI fluid
  if (labels.length > 1000 && (type === 'line' || type === 'bar')) {
    const factor = Math.ceil(labels.length / 1000)
    warnings.push(
      `Data systematically downsampled (1 out of ${factor} points shown) for performance.`
    )

    const newLabels: string[] = []
    const newDatasets = datasetsSource.map(() => [] as Array<number | null>)

    for (let i = 0; i < labels.length; i += factor) {
      newLabels.push(labels[i])
      datasetsSource.forEach((d, idx) => {
        newDatasets[idx].push(d.data[i])
      })
    }

    // Make sure we include the last element if it was skipped
    if ((labels.length - 1) % factor !== 0) {
      newLabels.push(labels[labels.length - 1])
      datasetsSource.forEach((d, idx) => {
        newDatasets[idx].push(d.data[labels.length - 1])
      })
    }

    labels = newLabels
    datasetsSource = datasetsSource.map((d, idx) => ({
      ...d,
      data: newDatasets[idx]
    }))
  } else if (labels.length > warningPointsThreshold) {
    warnings.push(
      `Large data detected (${labels.length} points). Point markers disabled for performance.`
    )
  }

  // 3. Resolve Colors and Dataset Properties
  const isRadialSingle = ['doughnut', 'pie', 'polarArea'].includes(type)
  const normalizedDatasets: NormalizedDataset[] = datasetsSource.map((ds, datasetIdx) => {
    let baseColor = theme.palette[datasetIdx % theme.palette.length]
    let translucentColor = theme.translucentPalette[datasetIdx % theme.translucentPalette.length]

    // Resolve explicit color if provided
    if (ds.color && ds.color !== 'auto') {
      const colorMap: Record<string, number> = {
        accent: 0,
        primary: 1,
        success: 2,
        warning: 3,
        destructive: 4,
        muted: 5
      }
      const colorIdx = colorMap[ds.color] ?? 0
      baseColor = theme.palette[colorIdx]
      translucentColor = theme.translucentPalette[colorIdx]
    }

    let backgroundColor: string | string[] = translucentColor
    let borderColor: string | string[] = baseColor
    let borderWidth = 2
    let fill = ds.fill ?? (spec.type === 'area' ? true : false)
    const tension = ds.tension ?? 0.3

    // For line/area charts
    if (type === 'line') {
      backgroundColor = translucentColor
      borderColor = baseColor
      borderWidth = fill ? 2 : 2.5
    }

    // For pie/doughnut/polarArea, each slice/segment should have a different color
    if (isRadialSingle) {
      const sliceColors: string[] = []
      const sliceBorderColors: string[] = []

      labels.forEach((_, labelIdx) => {
        const c = theme.palette[labelIdx % theme.palette.length]
        sliceColors.push(c)
        sliceBorderColors.push(theme.border) // Use theme border to separate slices cleanly
      })

      backgroundColor = sliceColors
      borderColor = sliceBorderColors
      borderWidth = 1.5
    }

    // Determine point radius for lines
    let pointRadius = 3
    let pointHoverRadius = 5
    if (type === 'line') {
      const showPoints = spec.options?.showPoints ?? labels.length <= warningPointsThreshold
      pointRadius = showPoints ? 3 : 0
      pointHoverRadius = showPoints ? 5 : 4
    }

    return {
      label: ds.label || `Dataset ${datasetIdx + 1}`,
      data: ds.data,
      backgroundColor,
      borderColor,
      borderWidth,
      fill,
      tension,
      stack: ds.stack,
      pointRadius,
      pointHoverRadius
    }
  })

  // 4. Resolve Chart Options
  const showLegend =
    spec.options?.showLegend ?? (isRadialSingle ? true : normalizedDatasets.length > 1)
  const legendPosition = spec.options?.legendPosition ?? 'bottom'
  const beginAtZero = spec.options?.beginAtZero ?? true
  const stacked = spec.options?.stacked ?? false
  const showGrid = spec.options?.showGrid ?? true
  const showPoints = spec.options?.showPoints ?? true
  const animation = spec.options?.animation ?? false // Disabled by default for stability
  const aspectRatio = spec.options?.aspectRatio
  const min = spec.options?.min
  const max = spec.options?.max
  const percentage = spec.options?.percentage ?? false

  // 5. Generate Accessible Table Data Model
  const headers = ['Label', ...normalizedDatasets.map((d) => d.label)]
  const rows: Array<Array<string | number | null>> = labels.map((label, labelIdx) => {
    const rowValues = normalizedDatasets.map((d) => d.data[labelIdx])
    return [label, ...rowValues]
  })

  return {
    type,
    title: spec.title || 'Data Chart',
    description: spec.description || '',
    labels,
    datasets: normalizedDatasets,
    options: {
      indexAxis,
      showLegend,
      legendPosition,
      beginAtZero,
      stacked,
      showGrid,
      showPoints,
      animation,
      aspectRatio,
      min,
      max,
      percentage
    },
    tableData: {
      headers,
      rows
    },
    warnings
  }
}
