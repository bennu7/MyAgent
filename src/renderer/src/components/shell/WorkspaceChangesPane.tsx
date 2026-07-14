import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, GitBranch, ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { renderFileIcon } from '@renderer/lib/file-icons'
import { truncatePathMiddle } from '@renderer/lib/truncate-path'

type GitChangeKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'untracked'
  | 'conflict'
  | 'other'

interface GitChangeEntry {
  path: string
  kind: GitChangeKind
  staged: boolean
  codes: string
  insertions: number
  deletions: number
}

interface GitChangesSnapshot {
  branch: string | null
  changes: GitChangeEntry[]
  count: number
  totalInsertions: number
  totalDeletions: number
  error?: string
}

interface FileDiffState {
  diff: string
  truncated?: boolean
  error?: string
}

interface Props {
  projectPath: string | undefined
  onCountChange?: (count: number) => void
}

const KIND_META: Record<GitChangeKind, { label: string; className: string }> = {
  modified: { label: 'M', className: 'text-amber-500' },
  added: { label: 'A', className: 'text-green-500' },
  deleted: { label: 'D', className: 'text-red-500' },
  renamed: { label: 'R', className: 'text-blue-500' },
  untracked: { label: '?', className: 'text-muted-foreground' },
  conflict: { label: '!', className: 'text-destructive' },
  other: { label: '·', className: 'text-muted-foreground' }
}

function splitFilePath(path: string): { name: string; parent: string | null } {
  const normalized = path.replace(/\\/g, '/')
  const slashIndex = normalized.lastIndexOf('/')
  if (slashIndex === -1) {
    return { name: path, parent: null }
  }
  return {
    name: normalized.slice(slashIndex + 1),
    parent: normalized.slice(0, slashIndex)
  }
}

function DiffPreview({ content }: { content: string }): React.JSX.Element {
  const lines = content.split('\n')

  return (
    <pre className="text-[10px] leading-relaxed font-mono overflow-x-auto p-2.5 bg-code/40 rounded-md border border-code-border max-h-64 overflow-y-auto">
      {lines.map((line, index) => (
        <div
          key={`${index}-${line.slice(0, 8)}`}
          className={cn(
            'whitespace-pre',
            line.startsWith('+') && !line.startsWith('+++') && 'text-green-500 bg-green-500/5',
            line.startsWith('-') && !line.startsWith('---') && 'text-red-500 bg-red-500/5',
            line.startsWith('@@') && 'text-blue-400',
            (line.startsWith('diff ') || line.startsWith('index ')) && 'text-muted-foreground'
          )}
        >
          {line || ' '}
        </div>
      ))}
    </pre>
  )
}

function LineCountBadge({
  insertions,
  deletions
}: {
  insertions: number
  deletions: number
}): React.JSX.Element | null {
  if (insertions === 0 && deletions === 0) return null

  return (
    <span className="shrink-0 flex items-center gap-1 font-mono text-[10px] tabular-nums">
      {insertions > 0 && <span className="text-green-500">+{insertions}</span>}
      {deletions > 0 && <span className="text-red-500">-{deletions}</span>}
    </span>
  )
}

export default function WorkspaceChangesPane({
  projectPath,
  onCountChange
}: Props): React.JSX.Element {
  const [snapshot, setSnapshot] = useState<GitChangesSnapshot | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [expandedPath, setExpandedPath] = useState<string | null>(null)
  const [loadingDiffPath, setLoadingDiffPath] = useState<string | null>(null)
  const [diffByPath, setDiffByPath] = useState<Record<string, FileDiffState>>({})
  const diffCacheRef = useRef<Record<string, FileDiffState>>({})

  const loadChanges = useCallback(async () => {
    if (!projectPath) {
      setSnapshot(null)
      onCountChange?.(0)
      return
    }

    setIsLoading(true)
    try {
      const result = await window.api.git.changes({ projectPath })
      setSnapshot(result)
      onCountChange?.(result.count)
      setExpandedPath(null)
      diffCacheRef.current = {}
      setDiffByPath({})
    } catch {
      setSnapshot({
        branch: null,
        changes: [],
        count: 0,
        totalInsertions: 0,
        totalDeletions: 0,
        error: 'Failed to load git changes'
      })
      onCountChange?.(0)
    } finally {
      setIsLoading(false)
    }
  }, [projectPath, onCountChange])

  useEffect(() => {
    void loadChanges()
  }, [loadChanges])

  const loadFileDiff = useCallback(
    async (change: GitChangeEntry) => {
      if (!projectPath) return

      const cached = diffCacheRef.current[change.path]
      if (cached) {
        setDiffByPath((prev) => ({ ...prev, [change.path]: cached }))
        return
      }

      setLoadingDiffPath(change.path)
      try {
        const result = await window.api.git.fileDiff({
          projectPath,
          path: change.path,
          kind: change.kind
        })
        diffCacheRef.current[change.path] = result
        setDiffByPath((prev) => ({ ...prev, [change.path]: result }))
      } catch {
        const errorState: FileDiffState = { diff: '', error: 'Failed to load diff' }
        diffCacheRef.current[change.path] = errorState
        setDiffByPath((prev) => ({ ...prev, [change.path]: errorState }))
      } finally {
        setLoadingDiffPath(null)
      }
    },
    [projectPath]
  )

  const toggleExpand = useCallback(
    (change: GitChangeEntry) => {
      setExpandedPath((current) => {
        const next = current === change.path ? null : change.path
        if (next) {
          void loadFileDiff(change)
        }
        return next
      })
    },
    [loadFileDiff]
  )

  if (!projectPath) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
        Select a project to view git changes
      </div>
    )
  }

  if (snapshot?.error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-muted-foreground">{snapshot.error}</p>
        <button
          type="button"
          onClick={() => void loadChanges()}
          className="px-2.5 py-1 text-[10px] border border-border rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-1.5 min-w-0">
            <GitBranch className="size-3 shrink-0" />
            <span className="truncate font-mono">{snapshot?.branch ?? '—'}</span>
          </div>
          {snapshot && snapshot.count > 0 && (
            <span className="shrink-0 flex items-center gap-1 font-mono text-[10px] tabular-nums border-l border-border/50 pl-2">
              {snapshot.totalInsertions > 0 && (
                <span className="text-green-500">+{snapshot.totalInsertions}</span>
              )}
              {snapshot.totalDeletions > 0 && (
                <span className="text-red-500">-{snapshot.totalDeletions}</span>
              )}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void loadChanges()}
          disabled={isLoading}
          className="flex items-center gap-1 px-2 py-1 text-[10px] border border-border/60 rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
          aria-label="Refresh changes"
        >
          <RefreshCw className={cn('size-3', isLoading && 'animate-spin')} />
          Refresh
        </button>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {isLoading && !snapshot ? (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
            Loading changes…
          </div>
        ) : snapshot && snapshot.count === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <p className="text-xs font-medium text-foreground">No uncommitted changes</p>
            <p className="text-[10px] text-muted-foreground mt-1">Working tree is clean</p>
          </div>
        ) : (
          <ul className="py-1">
            {snapshot?.changes.map((change) => {
              const meta = KIND_META[change.kind]
              const { name, parent } = splitFilePath(change.path)
              const isExpanded = expandedPath === change.path
              const diffState = diffByPath[change.path]
              const isDiffLoading = loadingDiffPath === change.path

              return (
                <li
                  key={`${change.codes}-${change.path}`}
                  className="border-b border-border/30 last:border-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(change)}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-[11px] hover:bg-muted/40 transition-colors cursor-pointer text-left"
                    aria-expanded={isExpanded}
                  >
                    <ChevronRight
                      className={cn(
                        'size-3 shrink-0 text-muted-foreground transition-transform',
                        isExpanded && 'rotate-90'
                      )}
                    />
                    <span
                      className={cn(
                        'w-4 shrink-0 text-center font-mono font-semibold text-[10px]',
                        meta.className
                      )}
                    >
                      {meta.label}
                    </span>
                    <span className="shrink-0 flex items-center opacity-90">
                      {renderFileIcon({
                        path: change.path,
                        isFolder: false,
                        className: 'w-3.5 h-3.5'
                      })}
                    </span>
                    <span className="flex-1 min-w-0 flex items-baseline gap-1.5 overflow-hidden">
                      <span className="truncate font-mono font-medium text-foreground/90">
                        {name}
                      </span>
                      {parent && (
                        <span
                          className="truncate text-[10px] text-muted-foreground"
                          title={change.path}
                        >
                          {truncatePathMiddle(parent, 28)}
                        </span>
                      )}
                    </span>
                    <LineCountBadge insertions={change.insertions} deletions={change.deletions} />
                    {change.staged && (
                      <span className="shrink-0 text-[9px] uppercase tracking-wide text-muted-foreground border border-border/60 rounded px-1 py-0.5">
                        staged
                      </span>
                    )}
                  </button>

                  {isExpanded && (
                    <div className="px-3 pb-2.5 pl-9">
                      {isDiffLoading && !diffState ? (
                        <div className="flex items-center gap-2 py-3 text-[10px] text-muted-foreground">
                          <Loader2 className="size-3 animate-spin" />
                          Loading diff…
                        </div>
                      ) : diffState?.error ? (
                        <p className="py-2 text-[10px] text-destructive">{diffState.error}</p>
                      ) : diffState?.diff ? (
                        <DiffPreview content={diffState.diff} />
                      ) : (
                        <p className="py-2 text-[10px] text-muted-foreground">No diff available</p>
                      )}
                      {diffState?.truncated && (
                        <p className="mt-1 text-[9px] text-muted-foreground">
                          Diff truncated — file is large
                        </p>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
