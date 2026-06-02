export type Theme = 'system' | 'light' | 'dark' | 'dim'

export interface ThemeConfig {
  id: Theme
  label: string
  icon: string
  description: string
}

export const THEMES: ThemeConfig[] = [
  {
    id: 'system',
    label: 'System',
    icon: '💻',
    description: 'Follow system settings'
  },
  {
    id: 'light',
    label: 'Light',
    icon: '☀️',
    description: 'Light theme'
  },
  {
    id: 'dark',
    label: 'Dark',
    icon: '🌙',
    description: 'Dark theme'
  },
  {
    id: 'dim',
    label: 'Dim',
    icon: '🔆',
    description: 'Low contrast dark theme'
  }
] as const

export function resolveTheme(theme: Theme): 'light' | 'dark' | 'dim' {
  if (theme !== 'system') return theme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(resolved: 'light' | 'dark' | 'dim'): void {
  document.documentElement.dataset.theme = resolved
}
