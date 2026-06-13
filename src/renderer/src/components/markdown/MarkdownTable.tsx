import React, { useRef, useState, useEffect } from 'react'
import { Check, Copy, Maximize2, Minimize2 } from 'lucide-react'
import { HorizontalOverflow } from '../ui/horizontal-overflow'
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip'

/**
 * Wrapper around HTML table with copy-to-clipboard and expand/collapse controls.
 * Designed to be used as the `table` component override in ReactMarkdown.
 */
export function MarkdownTable({ children }: { children: React.ReactNode }): React.JSX.Element {
  const tableRef = useRef<HTMLTableElement>(null)
  const [copied, setCopied] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [canExpand, setCanExpand] = useState(false)

  const handleCopy = async () => {
    const tableText = tableRef.current?.innerText
    if (!tableText) return

    try {
      await navigator.clipboard.writeText(tableText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      console.error('Failed to copy table:', error)
    }
  }

  const maxHeightCollapsed = 320
  // Measure content height to show expand button dynamically
  useEffect(() => {
    if (tableRef.current) {
      setCanExpand(tableRef.current.scrollHeight > maxHeightCollapsed)
    }
  }, [children, maxHeightCollapsed])

  return (
    <div className="group/table relative my-5 w-full mr-auto min-w-0 rounded-md border border-border/80 bg-panel/30 shadow-sm overflow-hidden">
      {/* Control Buttons (Expand/Collapse & Copy) */}
      <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1.5 opacity-60 group-hover/table:opacity-100 hover:opacity-100 transition-opacity">
        {canExpand && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                className="rounded-md border border-border/70 bg-panel/90 p-1.5 text-muted-foreground shadow-sm hover:text-foreground"
                aria-label={isExpanded ? 'Collapse table height' : 'Expand table height'}
              >
                {isExpanded ? (
                  <Minimize2 className="size-3.5" />
                ) : (
                  <Maximize2 className="size-3.5" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" align="center" className="text-[10px] px-2 py-1">
              {isExpanded ? 'Collapse table' : 'Expand table'}
            </TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy table"
              className="rounded-md border border-border/70 bg-panel/90 p-1.5 text-muted-foreground shadow-sm hover:text-foreground"
            >
              {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" align="center" className="text-[10px] px-2 py-1">
            {copied ? 'Copied!' : 'Copy table'}
          </TooltipContent>
        </Tooltip>
      </div>

      <HorizontalOverflow
        ariaLabel="Scrollable table"
        className="rounded-[inherit] transition-all duration-200"
        style={isExpanded ? undefined : { maxHeight: `${maxHeightCollapsed}px` }}
      >
        <table
          ref={tableRef}
          className="w-full min-w-[48rem] border-separate border-spacing-0 text-[13px] leading-5 text-muted-foreground"
        >
          {children}
        </table>
      </HorizontalOverflow>

      {/* Bottom Fade Gradient for Collapsed Preview */}
      {canExpand && !isExpanded && (
        <div className="pointer-events-none absolute bottom-0 inset-x-0 h-8 bg-gradient-to-t from-panel/90 to-transparent z-10" />
      )}
    </div>
  )
}
