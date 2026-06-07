import { NormalizedChartSpec } from './chart-normalizer'
import { getChartTheme } from '../theme/chart-theme'

export interface CompiledChartConfig {
  data: {
    labels: string[]
    datasets: Array<{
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
    }>
  }
  options: any
}

/**
 * Compiles a NormalizedChartSpec into clean options and data payloads compatible with Chart.js canvas elements.
 * This function resolves actual color values at execution time matching the active application theme.
 */
export function compileChartConfig(normalized: NormalizedChartSpec): CompiledChartConfig {
  const theme = getChartTheme()
  const { type, labels, datasets, options } = normalized

  // Compile datasets payload
  const compiledData = {
    labels,
    datasets: datasets.map((d) => ({
      label: d.label,
      data: d.data,
      backgroundColor: d.backgroundColor,
      borderColor: d.borderColor,
      borderWidth: d.borderWidth,
      fill: d.fill,
      tension: d.tension,
      stack: d.stack,
      pointRadius: d.pointRadius,
      pointHoverRadius: d.pointHoverRadius
    }))
  }

  // Compile Chart.js options
  const baseOptions: any = {
    responsive: true,
    maintainAspectRatio: options.aspectRatio !== undefined,
    aspectRatio: options.aspectRatio,
    animation: options.animation ? { duration: 400 } : false,
    indexAxis: options.indexAxis,
    plugins: {
      legend: {
        display: options.showLegend,
        position: options.legendPosition,
        labels: {
          color: theme.text,
          boxWidth: 12,
          font: {
            family: 'Outfit, Inter, sans-serif',
            size: 11,
            weight: '500'
          }
        }
      },
      title: {
        display: false
      },
      tooltip: {
        enabled: true,
        backgroundColor: theme.tooltipBackground,
        titleColor: theme.tooltipText,
        bodyColor: theme.tooltipText,
        borderColor: theme.border,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        titleFont: {
          family: 'Outfit, Inter, sans-serif',
          size: 12,
          weight: 'bold'
        },
        bodyFont: {
          family: 'Outfit, Inter, sans-serif',
          size: 11
        },
        callbacks: {
          label: (context: any) => {
            let label = context.dataset.label || ''
            if (label) {
              label += ': '
            }
            if (context.parsed.y !== null && context.parsed.y !== undefined) {
              label += options.percentage ? `${context.parsed.y}%` : context.parsed.y
            } else if (
              context.parsed.x !== null &&
              context.parsed.x !== undefined &&
              options.indexAxis === 'y'
            ) {
              label += options.percentage ? `${context.parsed.x}%` : context.parsed.x
            } else if (context.parsed !== null && context.parsed !== undefined) {
              label += options.percentage ? `${context.parsed}%` : context.parsed
            }
            return label
          }
        }
      }
    }
  }

  // Configure scales based on chart type
  const isRadial = ['polarArea', 'radar'].includes(type)
  const isPieOrDoughnut = ['pie', 'doughnut'].includes(type)

  if (isPieOrDoughnut) {
    baseOptions.scales = {}
  } else if (isRadial) {
    baseOptions.scales = {
      r: {
        grid: {
          color: theme.grid
        },
        angleLines: {
          color: theme.grid
        },
        pointLabels: {
          color: theme.mutedText,
          font: {
            family: 'Outfit, Inter, sans-serif',
            size: 10
          }
        },
        ticks: {
          color: theme.mutedText,
          backdropColor: 'transparent',
          font: {
            family: 'Outfit, Inter, sans-serif',
            size: 9
          }
        }
      }
    }
  } else {
    // Cartesian scales for Bar / Line charts
    const valueScale: any = {
      grid: {
        display: options.showGrid,
        color: theme.grid
      },
      border: {
        color: theme.border
      },
      ticks: {
        color: theme.mutedText,
        font: {
          family: 'Outfit, Inter, sans-serif',
          size: 10
        }
      },
      stacked: options.stacked,
      beginAtZero: options.beginAtZero
    }

    if (options.min !== undefined) valueScale.min = options.min
    if (options.max !== undefined) valueScale.max = options.max
    if (options.percentage) {
      valueScale.ticks.callback = (val: any) => `${val}%`
    }

    const categoryScale: any = {
      grid: {
        display: options.showGrid && type !== 'bar', // Hide vertical grid lines in bar charts for a cleaner look
        color: theme.grid
      },
      border: {
        color: theme.border
      },
      ticks: {
        color: theme.mutedText,
        font: {
          family: 'Outfit, Inter, sans-serif',
          size: 10
        }
      },
      stacked: options.stacked
    }

    if (options.indexAxis === 'y') {
      baseOptions.scales = {
        x: valueScale,
        y: categoryScale
      }
    } else {
      baseOptions.scales = {
        x: categoryScale,
        y: valueScale
      }
    }
  }

  return {
    data: compiledData,
    options: baseOptions
  }
}
