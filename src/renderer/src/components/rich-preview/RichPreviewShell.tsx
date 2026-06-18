import React, { useState, useRef } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { RichPreviewModal } from './RichPreviewModal'
import { RichPreviewToolbar } from './RichPreviewToolbar'
import { RichPreviewSourceTab } from './RichPreviewSourceTab'
import { RichPreviewDataTab } from './RichPreviewDataTab'
import { exportImage, exportCsv } from './RichPreviewExport'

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
  const lastScrollTopRef = useRef<number | null>(null)

  // Restore scroll position after modal closes to prevent layout/focus jump to top
  React.useLayoutEffect(() => {
    if (!isModalOpen && lastScrollTopRef.current !== null) {
      const scrollContainer = containerRef.current?.closest('.overflow-y-auto')
      if (scrollContainer) {
        const savedScrollTop = lastScrollTopRef.current
        scrollContainer.scrollTop = savedScrollTop

        // Double-check on next frames to combat asynchronous browser layout/focus reflows
        requestAnimationFrame(() => {
          if (scrollContainer) {
            scrollContainer.scrollTop = savedScrollTop
          }
        })
      }
      lastScrollTopRef.current = null
    }
  }, [isModalOpen])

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
    void exportImage(kind, containerRef.current, title)
  }

  const handleDownloadCsv = () => {
    exportCsv(tableData, title)
  }

  const hasData = kind === 'chart' && tableData && tableData.rows.length > 0

  return (
    <section
      ref={containerRef}
      className="my-4 overflow-hidden rounded-xl border border-border bg-panel text-panel-foreground shadow-sm w-full mr-auto"
    >
      <RichPreviewToolbar
        kind={kind}
        title={title}
        error={error}
        warnings={warnings}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        hasData={!!hasData}
        copied={copied}
        onCopySource={handleCopySource}
        onDownloadImage={handleDownloadImage}
        onDownloadCsv={handleDownloadCsv}
        onMaximize={() => setIsModalOpen(true)}
      />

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
          <RichPreviewSourceTab source={source} />
        ) : (
          /* Data Tab (Table Grid) */
          hasData && tableData && <RichPreviewDataTab tableData={tableData} />
        )}
      </div>

      {isModalOpen && (
        <RichPreviewModal
          title={title || (kind === 'mermaid' ? 'Diagram Preview' : 'Chart Visualization')}
          onClose={() => {
            const scrollContainer = containerRef.current?.closest('.overflow-y-auto')
            if (scrollContainer) {
              lastScrollTopRef.current = scrollContainer.scrollTop
            }
            setIsModalOpen(false)
          }}
          kind={kind}
        >
          {children}
        </RichPreviewModal>
      )}
    </section>
  )
}
