export interface ChartTheme {
  text: string
  mutedText: string
  border: string
  grid: string
  tooltipBackground: string
  tooltipText: string
  palette: string[]
  translucentPalette: string[]
  /**
   * Semantic color lookup for datasets that explicitly request a named color
   * (accent/primary/success/warning/destructive/muted). Kept separate from the
   * categorical `palette` so slice distinction and semantic intent never conflict.
   */
  semanticColors: Record<string, string>
}

function getCSSVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

export function adjustOpacity(hslStr: string, alpha: number): string {
  // Match space-separated hsl: hsl(240 6% 90%)
  // Match comma-separated hsl: hsl(240, 6%, 90%)
  const match =
    hslStr.match(/hsl\s*\(\s*([\d.]+)\s+([\d.]+%)\s+([\d.]+%)\s*\)/i) ||
    hslStr.match(/hsl\s*\(\s*([\d.]+)\s*,\s*([\d.]+%)\s*,\s*([\d.]+%)\s*\)/i)
  if (match) {
    return `hsla(${match[1]}, ${match[2]}, ${match[3]}, ${alpha})`
  }
  return hslStr
}

/**
 * Builds a vertical gradient for chart area fills.
 *
 * The gradient fades from `topOpacity` of the base color at the top of the
 * chart area down to fully transparent at the bottom, giving line charts a
 * soft glow without competing with the line itself. Designed to be passed as
 * a Chart.js dataset `backgroundColor` callback.
 */
export function createAreaGradient(
  ctx: CanvasRenderingContext2D,
  chartArea: { top: number; bottom: number },
  color: string,
  topOpacity = 0.32
): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom)
  gradient.addColorStop(0, adjustOpacity(color, topOpacity))
  gradient.addColorStop(1, adjustOpacity(color, 0))
  return gradient
}

/**
 * Chart.js dataset shape for an `backgroundColor` callback that produces an
 * area-fill gradient once the chart area is known.
 */
export type AreaFillContext = {
  chart: { ctx: CanvasRenderingContext2D; chartArea?: { top: number; bottom: number } }
}

export function getChartTheme(): ChartTheme {
  const dataTheme =
    typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'dark'
  const isDark = dataTheme === 'dark' || dataTheme === 'dim'

  const text = getCSSVar('--foreground', isDark ? 'hsl(240 5% 96%)' : 'hsl(240 10% 4%)')
  const mutedText = getCSSVar('--muted-foreground', 'hsl(240 4% 46%)')
  const border = getCSSVar('--border', isDark ? 'hsl(240 4% 16%)' : 'hsl(240 6% 90%)')
  const grid = adjustOpacity(border, 0.5) // Semi-transparent border for grid lines

  const tooltipBackground = getCSSVar('--popover', isDark ? 'hsl(240 6% 10%)' : 'hsl(0 0% 100%)')
  const tooltipText = getCSSVar(
    '--popover-foreground',
    isDark ? 'hsl(240 5% 96%)' : 'hsl(240 10% 4%)'
  )

  // Categorical palette tuned for maximum adjacent-hue separation so neighbouring
  // pie/doughnut slices and multi-series lines never blur together. Hues are ordered
  // to alternate across the color wheel (green → blue → amber → violet → ...).
  // Two lightness sets keep saturation readable on dark vs. light backgrounds.
  const accent = getCSSVar('--accent', isDark ? 'hsl(160 84% 45%)' : 'hsl(160 84% 39%)')

  const darkPalette = [
    accent, // brand emerald (on-brand lead color)
    'hsl(217 91% 65%)', // blue
    'hsl(38 95% 58%)', // amber
    'hsl(259 90% 72%)', // violet
    'hsl(0 84% 67%)', // rose / red
    'hsl(189 94% 55%)', // cyan
    'hsl(25 95% 62%)', // orange
    'hsl(330 81% 68%)', // pink
    'hsl(84 78% 55%)', // lime
    'hsl(238 84% 72%)' // indigo
  ]

  const lightPalette = [
    accent, // brand emerald
    'hsl(217 83% 53%)', // blue
    'hsl(35 92% 45%)', // amber
    'hsl(259 70% 55%)', // violet
    'hsl(0 74% 51%)', // rose / red
    'hsl(189 90% 38%)', // cyan
    'hsl(22 90% 48%)', // orange
    'hsl(330 75% 52%)', // pink
    'hsl(84 68% 38%)', // lime
    'hsl(238 70% 58%)' // indigo
  ]

  const palette = isDark ? darkPalette : lightPalette
  const translucentPalette = palette.map((color) => adjustOpacity(color, 0.2))

  // Semantic colors stay aligned to the app's design tokens regardless of the
  // categorical palette ordering above.
  const semanticColors: Record<string, string> = {
    accent,
    primary: getCSSVar('--primary', isDark ? 'hsl(217 91% 65%)' : 'hsl(221 83% 53%)'),
    success: getCSSVar('--success', isDark ? 'hsl(142 71% 50%)' : 'hsl(142 71% 38%)'),
    warning: getCSSVar('--warning', isDark ? 'hsl(38 95% 58%)' : 'hsl(35 92% 45%)'),
    destructive: getCSSVar('--destructive', isDark ? 'hsl(0 84% 67%)' : 'hsl(0 74% 51%)'),
    muted: mutedText
  }

  return {
    text,
    mutedText,
    border,
    grid,
    tooltipBackground,
    tooltipText,
    palette,
    translucentPalette,
    semanticColors
  }
}
