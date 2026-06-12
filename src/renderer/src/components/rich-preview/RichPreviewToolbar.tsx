import React from 'react'
import {
  Copy,
  Check,
  Download,
  FileSpreadsheet,
  LineChart,
  GitMerge,
  AlertTriangle,
  Maximize2
} from 'lucide-react'
import { Button } from '../ui/button'
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../ui/tooltip'
import { cn } from '@renderer/lib/utils'

interface RichPreviewToolbarProps {
  kind: 'mermaid' | 'chart'
  title?: string
  error?: { message: string } | null
  warnings: string[]
  activeTab: 'preview' | 'source' | 'data'
  setActiveTab: (tab: 'preview' | 'source' | 'data') => void
  hasData: boolean
  copied: boolean
  onCopySource: () => void
  onDownloadImage: () => void
  onDownloadCsv: () => void
  onMaximize: () => void
}

export function RichPreviewToolbar({
  kind,
  title,
  error,
  warnings,
  activeTab,
  setActiveTab,
  hasData,
  copied,
  onCopySource,
  onDownloadImage,
  onDownloadCsv,
  onMaximize
}: RichPreviewToolbarProps): React.JSX.Element {
  return (
    <TooltipProvider>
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
                  onClick={onCopySource}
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
                    onClick={onDownloadImage}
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
                    onClick={onMaximize}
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
                    onClick={onDownloadCsv}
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
    </TooltipProvider>
  )
}
