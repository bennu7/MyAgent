import React, { useState, useRef } from 'react'
import {
  Copy,
  Check,
  Download,
  FileSpreadsheet,
  LineChart,
  GitMerge,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Maximize2
} from 'lucide-react'
import { Button } from '../ui/button'
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../ui/tooltip'
import { ScrollArea } from '../ui/scroll-area'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { cn } from '@renderer/lib/utils'
import { RichPreviewModal } from './RichPreviewModal'

export interface RichPreviewShellProps {
  kind: 'mermaid' | 'chart'
  title?: string
  source: string
  error?: { message: string } | null
  warnings?: string[]
  defaultTab?: 'preview' | 'source' | 'data'
  tableData?: {
    headers: string[]
    rows: Array<Array<string | number | null>>
  }
  children: React.ReactNode
}

/**
 * Shared wrapper for charts and diagrams, providing toolbar control, exports, copy actions, and warnings.
 */
export function RichPreviewShell({
  kind,
  title,
  source,
  error,
  warnings = [],
  defaultTab = 'preview',
  tableData,
  children
}: RichPreviewShellProps) {
  const [activeTab, setActiveTab] = useState<'preview' | 'source' | 'data'>(defaultTab)
  const [copied, setCopied] = useState(false)
  const [warningsOpen, setWarningsOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const handleCopySource = async () => {
    try {
      await navigator.clipboard.writeText(source)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy source:', err)
    }
  }

  const handleDownloadImage = () => {
    if (!containerRef.current) return
    try {
      if (kind === 'mermaid') {
        const contentArea = containerRef.current.querySelector('.rich-preview-content')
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

        // Use attribute value if valid numeric/px, otherwise fallback to bounding box size
        const wVal =
          widthAttr && !widthAttr.includes('%') ? parseFloat(widthAttr) : bbox.width || 800
        const hVal =
          heightAttr && !heightAttr.includes('%') ? parseFloat(heightAttr) : bbox.height || 600

        clonedSvg.setAttribute('width', String(wVal))
        clonedSvg.setAttribute('height', String(hVal))

        // 5. Serialize SVG to XML string
        const svgString = new XMLSerializer().serializeToString(clonedSvg)

        // 6. Call main process to render to PNG offscreen (bypasses canvas tainting)
        window.api.dialog
          .svgToPng(svgString, wVal, hVal)
          .then((res) => {
            if (res.success && res.dataUrl) {
              const link = document.createElement('a')
              link.href = res.dataUrl
              link.download = `${title || 'diagram'}.png`
              link.click()
            } else {
              throw new Error(res.error || 'Failed to generate PNG from main process')
            }
          })
          .catch((err) => {
            console.warn('Offscreen PNG export failed, falling back to SVG download:', err)
            try {
              const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
              const url = URL.createObjectURL(blob)
              const link = document.createElement('a')
              link.href = url
              link.download = `${title || 'diagram'}.svg`
              link.click()
              URL.revokeObjectURL(url)
            } catch (fallbackErr) {
              console.error('SVG fallback download failed:', fallbackErr)
            }
          })
      } else {
        const canvasEl = containerRef.current.querySelector('canvas')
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

  const handleDownloadCsv = () => {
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

  const hasData = kind === 'chart' && tableData && tableData.rows.length > 0

  return (
    <TooltipProvider>
      <section
        ref={containerRef}
        className="my-4 overflow-hidden rounded-xl border border-border bg-panel text-panel-foreground shadow-sm max-w-full"
      >
        {/* Header Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-2">
          {/* Left: Info */}
          <div className="flex items-center gap-2 overflow-hidden min-w-0">
            {kind === 'mermaid' ? (
              <GitMerge className="h-4 w-4 shrink-0 text-accent" />
            ) : (
              <LineChart className="h-4 w-4 shrink-0 text-accent" />
            )}
            <span className="truncate text-xs font-semibold tracking-wide text-foreground">
              {title || (kind === 'mermaid' ? 'Diagram Preview' : 'Chart Visualization')}
            </span>
            {warnings.length > 0 && (
              <div className="flex items-center shrink-0">
                <AlertTriangle className="h-3.5 w-3.5 text-warning animate-pulse" />
              </div>
            )}
          </div>

          {/* Right: Controls & Tabs */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            {/* Tabs Trigger */}
            <div className="flex h-8 items-center rounded-lg bg-muted p-1 text-muted-foreground">
              <button
                onClick={() => setActiveTab('preview')}
                disabled={!!error}
                className={cn(
                  'inline-flex items-center justify-center rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                  activeTab === 'preview' && !error
                    ? 'bg-background text-foreground shadow-sm'
                    : 'hover:text-foreground'
                )}
              >
                Preview
              </button>
              <button
                onClick={() => setActiveTab('source')}
                className={cn(
                  'inline-flex items-center justify-center rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                  activeTab === 'source'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'hover:text-foreground'
                )}
              >
                Source
              </button>
              {hasData && (
                <button
                  onClick={() => setActiveTab('data')}
                  className={cn(
                    'inline-flex items-center justify-center rounded-md px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                    activeTab === 'data'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'hover:text-foreground'
                  )}
                >
                  Data
                </button>
              )}
            </div>

            <div className="h-4 w-[1px] bg-border mx-1 shrink-0" />

            {/* Quick Actions */}
            <div className="flex items-center gap-1">
              {/* Copy Source */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 rounded-md cursor-pointer hover:bg-muted"
                    onClick={handleCopySource}
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-success" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Copy Raw Source</TooltipContent>
              </Tooltip>

              {/* Download Image (SVG/PNG) */}
              {!error && activeTab === 'preview' && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-md cursor-pointer hover:bg-muted"
                      onClick={handleDownloadImage}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {kind === 'mermaid' ? 'Download PNG Diagram' : 'Download PNG Image'}
                  </TooltipContent>
                </Tooltip>
              )}

              {/* Maximize/Fullscreen preview */}
              {!error && activeTab === 'preview' && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-md cursor-pointer hover:bg-muted"
                      onClick={() => setIsModalOpen(true)}
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Fullscreen Inspector</TooltipContent>
                </Tooltip>
              )}

              {/* Export CSV (Charts only) */}
              {hasData && activeTab === 'data' && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 rounded-md cursor-pointer hover:bg-muted"
                      onClick={handleDownloadCsv}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export CSV Data</TooltipContent>
                </Tooltip>
              )}
            </div>
          </div>
        </div>

        {/* Warnings Collapsible */}
        {warnings.length > 0 && (
          <Collapsible
            open={warningsOpen}
            onOpenChange={setWarningsOpen}
            className="border-b border-border bg-warning/5 text-warning-foreground"
          >
            <CollapsibleTrigger asChild>
              <button className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-medium hover:bg-warning/10 cursor-pointer">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" />
                  <span>Warnings ({warnings.length})</span>
                </div>
                {warningsOpen ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-3 py-2 border-t border-warning/10 text-xs space-y-1 bg-warning/5">
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-muted-foreground">
                  <span className="text-warning shrink-0 select-none">•</span>
                  <p>{w}</p>
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Content Shell */}
        <div className="relative w-full">
          {error ? (
            <div className="p-4">{children}</div>
          ) : activeTab === 'preview' ? (
            <div
              onClick={() => setIsModalOpen(true)}
              className="rich-preview-content p-4 flex items-center justify-center overflow-x-auto cursor-zoom-in hover:bg-muted/10 transition-colors max-h-[320px] [&_svg]:max-h-[280px] [&_svg]:w-auto"
              title="Click to open Fullscreen Inspector"
            >
              {children}
            </div>
          ) : activeTab === 'source' ? (
            <ScrollArea className="h-72 w-full bg-code border-t border-border/10 font-mono text-xs text-code-foreground select-all">
              <pre className="p-4 overflow-x-auto whitespace-pre">
                <code>{source}</code>
              </pre>
            </ScrollArea>
          ) : (
            /* Data Tab (Table Grid) */
            hasData &&
            tableData && (
              <ScrollArea className="h-72 w-full border-t border-border/10">
                <div className="p-4">
                  <table className="w-full border-collapse text-left text-xs text-muted-foreground">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 font-medium text-foreground">
                        {tableData.headers.map((h, i) => (
                          <th key={i} className="p-2 border border-border font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tableData.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className="border-b border-border hover:bg-muted/30 transition-colors"
                        >
                          {row.map((val, cIdx) => (
                            <td
                              key={cIdx}
                              className="p-2 border border-border font-mono text-foreground/80"
                            >
                              {val === null ? (
                                <span className="text-muted-foreground/40 italic">null</span>
                              ) : (
                                String(val)
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </ScrollArea>
            )
          )}
        </div>
        {isModalOpen && (
          <RichPreviewModal
            title={title || (kind === 'mermaid' ? 'Diagram Preview' : 'Chart Visualization')}
            onClose={() => setIsModalOpen(false)}
            kind={kind}
          >
            {children}
          </RichPreviewModal>
        )}
      </section>
    </TooltipProvider>
  )
}
