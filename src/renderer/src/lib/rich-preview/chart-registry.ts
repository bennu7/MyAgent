import {
  Chart as ChartJS,
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Decimation,
  DoughnutController,
  PieController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  PolarAreaController,
  RadarController,
  RadialLinearScale,
  Title,
  Tooltip
} from 'chart.js'

let isRegistered = false

/**
 * Registers only the necessary Chart.js components globally to keep production asset bundles tree-shaken and lightweight.
 */
export function registerChartComponents(): void {
  if (isRegistered) return

  ChartJS.register(
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    Decimation,
    DoughnutController,
    PieController,
    Filler,
    Legend,
    LinearScale,
    LineController,
    LineElement,
    PointElement,
    PolarAreaController,
    RadarController,
    RadialLinearScale,
    Title,
    Tooltip
  )

  isRegistered = true
}
