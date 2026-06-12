/**
 * Exports diagram elements (Mermaid SVGs or HTML canvases) to PNG/SVG image downloads.
 */
export async function exportImage(
  kind: 'mermaid' | 'chart',
  container: HTMLElement | null,
  title?: string
): Promise<void> {
  if (!container) return
  try {
    if (kind === 'mermaid') {
      const contentArea = container.querySelector('.rich-preview-content')
      const svgEl = contentArea ? contentArea.querySelector('svg') : null
      if (!svgEl) return

      // 1. Get computed HSL styles for theme variables
      const rootStyle = getComputedStyle(document.documentElement)
      const computedBackground = rootStyle.getPropertyValue('--background').trim() || '#ffffff'
      const computedForeground = rootStyle.getPropertyValue('--foreground').trim() || '#000000'
      const computedPanel = rootStyle.getPropertyValue('--panel').trim() || '#f4f4f5'
      const computedBorder = rootStyle.getPropertyValue('--border').trim() || '#e4e4e7'
      const computedAccentForeground =
        rootStyle.getPropertyValue('--accent-foreground').trim() || '#ffffff'
      const computedMutedForeground =
        rootStyle.getPropertyValue('--muted-foreground').trim() || '#71717a'

      // 2. Clone the SVG element
      const clonedSvg = svgEl.cloneNode(true) as SVGSVGElement

      // 3. Create style element and resolve CSS variables inline
      const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      styleEl.textContent = `
        svg {
          background-color: ${computedBackground};
        }
        /* Alternating row backgrounds (Mermaid v10 & v11 compatibility) */
        .attributeBoxOdd, [class*="attributeBoxOdd"], rect.attributeBoxOdd,
        .row-rect-odd path:not([fill="none"]), [class*="row-rect-odd"] path:not([fill="none"]) {
          fill: ${computedPanel} !important;
          stroke: ${computedBorder} !important;
        }
        .attributeBoxEven, [class*="attributeBoxEven"], rect.attributeBoxEven,
        .row-rect-even path:not([fill="none"]), [class*="row-rect-even"] path:not([fill="none"]) {
          fill: ${computedBackground} !important;
          stroke: ${computedBorder} !important;
        }
        /* Alternating row borders (Mermaid v11) */
        .row-rect-odd path:not([stroke="none"]), [class*="row-rect-odd"] path:not([stroke="none"]),
        .row-rect-even path:not([stroke="none"]), [class*="row-rect-even"] path:not([stroke="none"]) {
          stroke: ${computedBorder} !important;
        }
        text, tspan, .nodeLabel, .label, .labelText, span, div {
          font-family: 'Inter', system-ui, -apple-system, sans-serif !important;
          font-size: 14px !important;
          line-height: 1.2 !important;
        }
        text, tspan {
          fill: ${computedForeground} !important;
        }
        .nodeLabel, .label, .labelText, span, div {
          color: ${computedForeground} !important;
        }
        foreignObject, foreignobject {
          overflow: visible !important;
        }
        /* Force dark text inside sequence diagram yellow notes for readability */
        .noteText, .noteText tspan, [class*="noteText"], [class*="noteText"] tspan {
          fill: #09090b !important;
        }
        .entityLabel, [class*="entityLabel"] {
          fill: ${computedAccentForeground} !important;
        }
        .relationshipLabel, [class*="relationshipLabel"] {
          fill: ${computedMutedForeground} !important;
        }
        .relationshipLine, [class*="relationshipLine"], path.relationshipLine, path {
          stroke: ${computedForeground} !important;
        }
        marker path, [class*="marker"] path, [id^="er-"] path {
          fill: ${computedForeground} !important;
          stroke: ${computedForeground} !important;
        }
      `
      clonedSvg.insertBefore(styleEl, clonedSvg.firstChild)

      // 4. Set explicit width/height
      const bbox = svgEl.getBoundingClientRect()
      const widthAttr = svgEl.getAttribute('width')
      const heightAttr = svgEl.getAttribute('height')

      const wVal = widthAttr && !widthAttr.includes('%') ? parseFloat(widthAttr) : bbox.width || 800
      const hVal =
        heightAttr && !heightAttr.includes('%') ? parseFloat(heightAttr) : bbox.height || 600

      clonedSvg.setAttribute('width', String(wVal))
      clonedSvg.setAttribute('height', String(hVal))

      // 5. Serialize SVG to XML string
      const svgString = new XMLSerializer().serializeToString(clonedSvg)

      // 6. Call main process to render to PNG offscreen (bypasses canvas tainting)
      try {
        const res = await window.api.dialog.svgToPng(svgString, wVal, hVal)
        if (res.success && res.dataUrl) {
          const link = document.createElement('a')
          link.href = res.dataUrl
          link.download = `${title || 'diagram'}.png`
          link.click()
        } else {
          throw new Error(res.error || 'Failed to generate PNG from main process')
        }
      } catch (err) {
        console.warn('Offscreen PNG export failed, falling back to SVG download:', err)
        const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `${title || 'diagram'}.svg`
        link.click()
        URL.revokeObjectURL(url)
      }
    } else {
      const canvasEl = container.querySelector('canvas')
      if (!canvasEl) return
      const url = canvasEl.toDataURL('image/png')
      const link = document.createElement('a')
      link.href = url
      link.download = `${title || 'chart'}.png`
      link.click()
    }
  } catch (err) {
    console.error('Failed to export image:', err)
  }
}

/**
 * Compiles a table structure of rows and headers into a CSV download.
 */
export function exportCsv(
  tableData: { headers: string[]; rows: Array<Array<string | number | null>> } | undefined,
  title?: string
): void {
  if (!tableData) return
  try {
    const csvRows: string[] = []

    // Build header
    csvRows.push(tableData.headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(','))

    // Build rows
    for (const row of tableData.rows) {
      csvRows.push(
        row
          .map((val) => {
            if (val === null || val === undefined) return ''
            return typeof val === 'number' ? val : `"${String(val).replace(/"/g, '""')}"`
          })
          .join(',')
      )
    }

    const csvContent = csvRows.join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${title || 'chart_data'}.csv`
    link.click()
    URL.revokeObjectURL(url)
  } catch (err) {
    console.error('Failed to export CSV:', err)
  }
}
