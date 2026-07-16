import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, FolderOpen } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { renderFileIcon } from '@renderer/lib/file-icons'
import { truncatePathMiddle } from '@renderer/lib/truncate-path'

interface RankedFile {
  path: string
  lines: number
  bytes?: number
}

interface Props {
  projectPath: string | undefined
}

const THRESHOLD_LINES = 400
const TOP_N = 20

function formatNumber(value: number): string {
  return value.toLocaleString()
}

export default function CodebaseHealthPane({ projectPath }: Props): React.JSX.Element {
  const [files, setFiles] = useState<RankedFile[]>([])
  const [scannedFiles, setScannedFiles] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadFiles = useCallback(async () => {
    if (!projectPath) return

    setIsLoading(true)
    setError(null)

    try {
      const result = await window.api.workspace.rankFiles({
        projectPath,
        minLines: THRESHOLD_LINES,
        topN: TOP_N
      })

      if (!result.success) {
        setError(result.error ?? 'Failed to rank files')
        setFiles([])
        return
      }

      setFiles(result.large_files ?? [])
      setScannedFiles(result.scanned_files ?? 0)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setFiles([])
    } finally {
      setIsLoading(false)
    }
  }, [projectPath])

  useEffect(() => {
    setFiles([])
    setScannedFiles(0)
    setError(null)
    void loadFiles()
  }, [loadFiles])

  const handleOpenFile = useCallback(
    async (relativePath: string) => {
      if (!projectPath) return

      try {
        const result = await window.api.workspace.openFile({
          projectPath,
          relativePath
        })
        if (!result.success) {
          console.warn('Failed to open file:', result.error)
        }
      } catch (err) {
        console.warn('Failed to open file:', err)
      }
    },
    [projectPath]
  )

  if (!projectPath) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
        Select a project to view codebase health
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-muted-foreground">{error}</p>
        <button
          type="button"
          onClick={() => void loadFiles()}
          className="px-2.5 py-1 text-[10px] border border-border rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-muted-foreground">
            Threshold: {THRESHOLD_LINES} lines
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadFiles()}
          disabled={isLoading}
          className="flex items-center gap-1 px-2 py-1 text-[10px] border border-border/60 rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
          aria-label="Refresh codebase health"
        >
          <RefreshCw className={cn('size-3', isLoading && 'animate-spin')} />
          Refresh
        </button>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {isLoading && files.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
            Scanning files…
          </div>
        ) : files.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <FolderOpen className="size-6 text-muted-foreground/50 mb-2" />
            <p className="text-xs font-medium text-foreground">No large files found</p>
            <p className="text-[10px] text-muted-foreground mt-1">
              No source files above {THRESHOLD_LINES} lines
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="sticky top-0 z-10 grid grid-cols-[2.5rem_1fr_5rem] gap-2 border-b border-border bg-muted/55 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <span className="text-right">#</span>
              <span>File</span>
              <span className="text-right">Lines</span>
            </div>
            <ul>
              {files.map((file, index) => (
                <li key={file.path}>
                  <button
                    type="button"
                    onClick={() => handleOpenFile(file.path)}
                    className="w-full grid grid-cols-[2.5rem_1fr_5rem] gap-2 items-center px-3 py-1.5 text-[11px] hover:bg-muted/40 transition-colors cursor-pointer text-left"
                    title={`Open ${file.path}`}
                  >
                    <span className="text-right tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="relative z-0 flex size-4 shrink-0 items-center justify-center overflow-hidden opacity-90">
                        {renderFileIcon({
                          path: file.path,
                          isFolder: false,
                          className: 'size-3.5'
                        })}
                      </span>
                      <span className="truncate font-mono text-foreground/90">
                        {truncatePathMiddle(file.path, 42)}
                      </span>
                    </span>
                    <span className="text-right tabular-nums text-foreground/90">
                      {formatNumber(file.lines)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="border-t border-border px-3 py-2 text-[10px] text-muted-foreground shrink-0">
        Scanned {formatNumber(scannedFiles)} files
        {files.length > 0 && (
          <span className="ml-2">
            • Top {files.length} above {THRESHOLD_LINES} lines
          </span>
        )}
      </div>
    </div>
  )
}
