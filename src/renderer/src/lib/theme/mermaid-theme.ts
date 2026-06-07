export interface MermaidTheme {
  theme: 'base' | 'dark' | 'default' | 'forest' | 'neutral'
  themeVariables: Record<string, string>
}

function getCSSVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

export function getMermaidTheme(): MermaidTheme {
  const dataTheme = document.documentElement.dataset.theme
  const isDark = dataTheme === 'dark' || dataTheme === 'dim'

  return {
    theme: 'base',
    themeVariables: {
      fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
      background: getCSSVar('--background', isDark ? '#09090b' : '#ffffff'),
      primaryColor: getCSSVar('--accent', '#10b981'),
      primaryBorderColor: getCSSVar('--border', isDark ? '#27272a' : '#e4e4e7'),
      primaryTextColor: getCSSVar('--foreground', isDark ? '#f4f4f5' : '#09090b'),
      secondaryColor: getCSSVar('--muted', isDark ? '#27272a' : '#f4f4f5'),
      secondaryBorderColor: getCSSVar('--border', isDark ? '#27272a' : '#e4e4e7'),
      secondaryTextColor: getCSSVar('--muted-foreground', '#71717a'),
      tertiaryColor: getCSSVar('--panel', isDark ? '#18181b' : '#fafafa'),
      tertiaryBorderColor: getCSSVar('--border', isDark ? '#27272a' : '#e4e4e7'),
      tertiaryTextColor: getCSSVar('--muted-foreground', '#71717a'),
      lineColor: getCSSVar('--border', isDark ? '#3f3f46' : '#d4d4d8'),
      textColor: getCSSVar('--foreground', isDark ? '#f4f4f5' : '#09090b'),
      mainBkg: getCSSVar('--accent', '#10b981'),
      nodeBorder: getCSSVar('--border', isDark ? '#27272a' : '#e4e4e7'),
      clusterBkg: getCSSVar('--panel', isDark ? '#18181b' : '#fafafa'),
      clusterBorder: getCSSVar('--border', isDark ? '#27272a' : '#e4e4e7'),
      titleColor: getCSSVar('--foreground', isDark ? '#f4f4f5' : '#09090b'),
      edgeLabelBackground: getCSSVar('--popover', isDark ? '#18181b' : '#ffffff'),
      nodeTextColor: getCSSVar('--foreground', isDark ? '#f4f4f5' : '#09090b'),
      // ER Diagram attribute alternating row backgrounds
      attributeBackgroundColorOdd: getCSSVar('--panel', isDark ? '#18181b' : '#fafafa'),
      attributeBackgroundColorEven: getCSSVar('--background', isDark ? '#09090b' : '#ffffff')
    }
  }
}
