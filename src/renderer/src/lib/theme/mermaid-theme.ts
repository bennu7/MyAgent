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

  // Readability strategy: node fill uses an elevated dark/light surface (--panel/--muted)
  // paired with --foreground text, so contrast holds in BOTH themes automatically
  // (dark surface + light text in dark mode, light surface + dark text in light mode).
  // The accent color is used only for borders/edges as a highlight, never as a fill
  // behind text — saturated fills behind light text were the source of the contrast issue.
  const surface = getCSSVar('--panel', isDark ? '#18181b' : '#fafafa')
  const surfaceAlt = getCSSVar('--muted', isDark ? '#27272a' : '#f4f4f5')
  const fg = getCSSVar('--foreground', isDark ? '#f4f4f5' : '#09090b')
  const mutedFg = getCSSVar('--muted-foreground', '#a1a1aa')
  const accent = getCSSVar('--accent', '#3f3f46')
  const border = getCSSVar('--border', isDark ? '#3f3f46' : '#d4d4d8')
  const bg = getCSSVar('--background', isDark ? '#09090b' : '#ffffff')

  return {
    theme: 'base',
    themeVariables: {
      fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
      background: bg,

      // Primary nodes — dark/light surface fill, subtle border, high-contrast text.
      // nodeBorder uses --border (not accent) so the default node looks calm;
      // accent is reserved for highlighted/important nodes via inline style.
      primaryColor: surface,
      primaryBorderColor: border,
      primaryTextColor: fg,
      mainBkg: surface,
      nodeBorder: border,
      nodeTextColor: fg,

      // Secondary nodes — alternate surface so adjacent nodes stay distinguishable
      secondaryColor: surfaceAlt,
      secondaryBorderColor: border,
      secondaryTextColor: fg,

      // Tertiary nodes — base background with subtle border
      tertiaryColor: bg,
      tertiaryBorderColor: border,
      tertiaryTextColor: fg,

      // Edges & labels — accent-tinted lines that read on any background
      lineColor: isDark ? mutedFg : border,
      textColor: fg,
      titleColor: fg,
      edgeLabelBackground: getCSSVar('--popover', isDark ? '#18181b' : '#ffffff'),

      // Clusters / subgraphs — slightly recessed surface with clear border
      clusterBkg: isDark ? bg : surfaceAlt,
      clusterBorder: border,

      // ER Diagram attribute alternating row backgrounds
      attributeBackgroundColorOdd: surface,
      attributeBackgroundColorEven: bg,

      // --- Sequence diagram ---
      // Actors: surface fill + accent border + light text (same contrast strategy)
      actorBkg: surface,
      actorBorder: accent,
      actorTextColor: fg,
      actorLineColor: mutedFg,
      // Message lines & their labels must read on the diagram background
      signalColor: mutedFg,
      signalTextColor: fg,
      // alt/opt/loop label tabs
      labelBoxBkgColor: surfaceAlt,
      labelBoxBorderColor: border,
      labelTextColor: fg,
      loopTextColor: fg,
      // alt/opt section background — keep it the base background so light text stays readable
      altSectionBkgColor: bg,
      // Activation bars
      activationBkgColor: surfaceAlt,
      activationBorderColor: accent,
      sequenceNumberColor: bg,

      // --- Notes (shared by sequence, state, flowchart) ---
      // Default mermaid note is light yellow with dark text — unreadable against our
      // light text. Force a surface fill + light text + accent border instead.
      noteBkgColor: surfaceAlt,
      noteTextColor: fg,
      noteBorderColor: accent,

      // --- State diagram ---
      labelColor: fg,
      // --- Class diagram ---
      classText: fg
    }
  }
}
