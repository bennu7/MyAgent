export interface ChartTheme {
  text: string
  mutedText: string
  border: string
  grid: string
  tooltipBackground: string
  tooltipText: string
  palette: string[]
  translucentPalette: string[]
}

function getCSSVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function adjustOpacity(hslStr: string, alpha: number): string {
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

  // Semantic color palette in order
  const semanticTokens = [
    '--accent',
    '--primary',
    '--success',
    '--warning',
    '--destructive',
    '--muted-foreground'
  ]

  const fallbacks = [
    'hsl(160 84% 39%)', // accent (teal/emerald)
    'hsl(221 83% 53%)', // primary (blue)
    'hsl(142 71% 45%)', // success (green)
    'hsl(38 92% 50%)', // warning (yellow/orange)
    'hsl(0 84% 60%)', // destructive (red)
    'hsl(240 4% 46%)' // muted-foreground (gray)
  ]

  const palette = semanticTokens.map((token, i) => getCSSVar(token, fallbacks[i]))
  const translucentPalette = palette.map((color) => adjustOpacity(color, 0.2))

  return {
    text,
    mutedText,
    border,
    grid,
    tooltipBackground,
    tooltipText,
    palette,
    translucentPalette
  }
}
