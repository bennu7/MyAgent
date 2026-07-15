import { useCallback, useEffect, useRef, useState } from 'react'
import {
  RefreshCw,
  GitBranch,
  ChevronRight,
  ChevronDown,
  Loader2,
  UnfoldVertical,
  FoldVertical
} from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import {
  readStoredChangesEditorId,
  resolveChangesEditorId,
  writeStoredChangesEditorId,
  type ChangesExternalEditorOption
} from '@renderer/lib/changes-external-editor'
import { renderExternalEditorIcon } from '@renderer/lib/external-editor-icons'
import { renderFileIcon } from '@renderer/lib/file-icons'
import { truncatePathMiddle } from '@renderer/lib/truncate-path'
import { mapWithConcurrency } from '@renderer/lib/map-with-concurrency'
import { buildParsedFileDiff, type ParsedDiffLine } from '@renderer/lib/parse-unified-diff'
import { useGitChangesStore } from '@renderer/stores/git-changes-store'
import type { FileDiffState, GitChangeEntry, GitChangeKind } from '@renderer/types/git-changes'

const DIFF_LOAD_CONCURRENCY = 3
const BULK_LOAD_MIN_VISIBLE_MS = 450

function ChangesEditorPicker({
  editors,
  selectedEditorId,
  onSelectEditor
}: {
  editors: ChangesExternalEditorOption[]
  selectedEditorId: string | null
  onSelectEditor: (editorId: string) => void
}): React.JSX.Element | null {
  if (editors.length === 0) return null

  const selectedEditor = editors.find((editor) => editor.id === selectedEditorId) ?? editors[0]

  if (editors.length === 1) {
    return (
      <span
        className="flex max-w-[8.5rem] items-center gap-1 truncate px-1.5 text-[10px] text-muted-foreground"
        title={selectedEditor.label}
      >
        {renderExternalEditorIcon({ editorId: selectedEditor.id })}
        <span className="truncate">{selectedEditor.label}</span>
      </span>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex max-w-[8.5rem] items-center gap-1 rounded-md border border-border/60 px-1.5 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground cursor-pointer"
          aria-label="Select external editor"
        >
          {renderExternalEditorIcon({ editorId: selectedEditor.id })}
          <span className="truncate">{selectedEditor.label}</span>
          <ChevronDown className="size-3 shrink-0 opacity-70" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[10rem]">
        {editors.map((editor) => (
          <DropdownMenuItem
            key={editor.id}
            className={cn(
              'flex items-center gap-2 text-xs cursor-pointer',
              editor.id === selectedEditor.id && 'bg-accent/10 text-accent-foreground'
            )}
            onClick={() => onSelectEditor(editor.id)}
          >
            {renderExternalEditorIcon({ editorId: editor.id })}
            <span className="truncate">{editor.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

interface Props {
  projectPath: string | undefined
  onCountChange?: (count: number) => void
}

const KIND_META: Record<GitChangeKind, { label: string; className: string; title: string }> = {
  modified: { label: 'M', className: 'text-amber-500', title: 'Modified' },
  added: { label: 'A', className: 'text-green-500', title: 'Added (staged)' },
  deleted: { label: 'D', className: 'text-red-500', title: 'Deleted' },
  renamed: { label: 'R', className: 'text-blue-500', title: 'Renamed' },
  untracked: {
    label: 'N',
    className: 'text-green-500',
    title: 'New file (untracked)'
  },
  conflict: { label: '!', className: 'text-destructive', title: 'Merge conflict' },
  other: { label: '·', className: 'text-muted-foreground', title: 'Changed' }
}

function ChangeFileLabel({ path }: { path: string }): React.JSX.Element {
  const displayPath = truncatePathMiddle(path, 48)

  return (
    <span
      className="relative z-10 min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-foreground/90 pl-0.5"
      title={path}
    >
      {displayPath}
    </span>
  )
}

function DiffGutterCell({
  value,
  tone = 'muted',
  onOpenLine
}: {
  value: number | null
  tone?: 'muted' | 'add' | 'delete'
  onOpenLine?: (lineNumber: number) => void
}): React.JSX.Element {
  const isClickable = value !== null && onOpenLine !== undefined

  if (!isClickable) {
    return (
      <span
        className={cn(
          'w-9 shrink-0 pr-1.5 text-right tabular-nums select-none border-r border-border/40',
          tone === 'add' && 'text-green-600/75',
          tone === 'delete' && 'text-red-600/75',
          tone === 'muted' && 'text-muted-foreground/55'
        )}
      >
        {value ?? ''}
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onOpenLine(value)
      }}
      title={`Open at line ${value}`}
      aria-label={`Open file at line ${value}`}
      className={cn(
        'w-9 shrink-0 pr-1.5 text-right tabular-nums select-none border-r border-border/40 cursor-pointer transition-colors hover:underline hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/60',
        tone === 'add' && 'text-green-600/75 hover:text-green-600',
        tone === 'delete' && 'text-red-600/75 hover:text-red-600',
        tone === 'muted' && 'text-muted-foreground/55 hover:text-foreground'
      )}
    >
      {value}
    </button>
  )
}

function DiffLineRow({
  line,
  onOpenLine
}: {
  line: ParsedDiffLine
  onOpenLine?: (lineNumber: number) => void
}): React.JSX.Element {
  if (line.kind === 'meta') {
    return (
      <div className="px-2 py-px whitespace-pre text-muted-foreground min-w-0">{line.content}</div>
    )
  }

  if (line.kind === 'hunk') {
    return (
      <div className="flex min-w-0 bg-blue-500/6 text-blue-600">
        <DiffGutterCell value={null} />
        <DiffGutterCell value={null} />
        <span className="flex-1 pl-2 py-px whitespace-pre min-w-0">{line.content}</span>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex min-w-0',
        line.kind === 'add' && 'bg-green-500/8',
        line.kind === 'delete' && 'bg-red-500/8'
      )}
    >
      <DiffGutterCell
        value={line.oldLineNumber}
        tone={line.kind === 'delete' ? 'delete' : 'muted'}
        onOpenLine={onOpenLine}
      />
      <DiffGutterCell
        value={line.newLineNumber}
        tone={line.kind === 'add' ? 'add' : 'muted'}
        onOpenLine={onOpenLine}
      />
      <span
        className={cn(
          'flex-1 pl-2 py-px whitespace-pre min-w-0',
          line.kind === 'add' && 'text-green-600',
          line.kind === 'delete' && 'text-red-600',
          line.kind === 'context' && 'text-foreground/85'
        )}
      >
        {line.content || ' '}
      </span>
    </div>
  )
}

function DiffPreview({
  parsedLines,
  onOpenLine
}: {
  parsedLines: ParsedDiffLine[]
  onOpenLine?: (lineNumber: number) => void
}): React.JSX.Element {
  return (
    <div className="text-[10px] leading-relaxed font-mono overflow-x-auto rounded-md border border-border/70 bg-muted/30 text-foreground/85 max-h-64 overflow-y-auto">
      <div className="sticky top-0 z-10 flex border-b border-border/60 bg-muted/55 backdrop-blur-sm text-[9px] uppercase tracking-wide text-muted-foreground">
        <span className="w-9 shrink-0 pr-1.5 text-right border-r border-border/40">Old</span>
        <span className="w-9 shrink-0 pr-1.5 text-right border-r border-border/40">New</span>
        <span className="flex-1 pl-2 py-1">Line</span>
      </div>
      {parsedLines.map((line, index) => (
        <DiffLineRow
          key={`${index}-${line.kind}-${line.content.slice(0, 12)}`}
          line={line}
          onOpenLine={onOpenLine}
        />
      ))}
    </div>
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

function ChangeFileRowTrailing({
  change,
  changedLineSummary
}: {
  change: GitChangeEntry
  changedLineSummary: string | null
}): React.JSX.Element | null {
  const showCounts = change.insertions > 0 || change.deletions > 0

  if (!showCounts && !change.staged && !changedLineSummary) {
    return null
  }

  return (
    <span className="ml-auto flex min-w-0 max-w-[46%] items-center justify-end gap-1.5 overflow-hidden">
      {changedLineSummary && (
        <span
          className="min-w-0 flex-1 truncate text-right font-mono text-[9px] tabular-nums text-blue-600/90"
          title={`Changed lines: ${changedLineSummary}`}
        >
          {changedLineSummary}
        </span>
      )}
      <span className="flex shrink-0 items-center gap-1.5">
        <LineCountBadge insertions={change.insertions} deletions={change.deletions} />
        {change.staged && (
          <span className="text-[9px] uppercase tracking-wide text-muted-foreground border border-border/60 rounded px-1 py-0.5">
            staged
          </span>
        )}
      </span>
    </span>
  )
}

export default function WorkspaceChangesPane({
  projectPath,
  onCountChange
}: Props): React.JSX.Element {
  const snapshot = useGitChangesStore((s) => (s.projectPath === projectPath ? s.snapshot : null))
  const isLoading = useGitChangesStore((s) => (s.projectPath === projectPath ? s.isLoading : false))
  const isRefreshing = useGitChangesStore((s) =>
    s.projectPath === projectPath ? s.isRefreshing : false
  )
  const refreshGitChanges = useGitChangesStore((s) => s.refresh)
  const getCachedFileDiff = useGitChangesStore((s) => s.getCachedFileDiff)
  const setCachedFileDiff = useGitChangesStore((s) => s.setCachedFileDiff)

  const isInitialLoading = isLoading && !snapshot

  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(() => new Set())
  const [loadingDiffPaths, setLoadingDiffPaths] = useState<Set<string>>(() => new Set())
  const [diffLoadProgress, setDiffLoadProgress] = useState<{
    loaded: number
    total: number
  } | null>(null)
  const [diffByPath, setDiffByPath] = useState<Record<string, FileDiffState>>({})
  const [detectedEditors, setDetectedEditors] = useState<ChangesExternalEditorOption[]>([])
  const [selectedEditorId, setSelectedEditorId] = useState<string | null>(null)

  const lastReportedCountRef = useRef<number | null>(null)

  useEffect(() => {
    setExpandedPaths(new Set())
    setLoadingDiffPaths(new Set())
    setDiffLoadProgress(null)
    setDiffByPath({})
    lastReportedCountRef.current = null
  }, [projectPath])

  useEffect(() => {
    let cancelled = false

    const loadEditors = async (): Promise<void> => {
      try {
        const result = await window.api.workspace.listEditors()
        if (cancelled || !result.success) return

        const editors = result.editors.map((editor) => ({
          id: editor.id,
          label: editor.label
        }))

        setDetectedEditors(editors)
        setSelectedEditorId(
          resolveChangesEditorId({
            editors,
            defaultEditorId: result.defaultEditorId,
            storedEditorId: readStoredChangesEditorId()
          })
        )
      } catch (err) {
        console.warn('Failed to detect external editors:', err)
      }
    }

    void loadEditors()

    return () => {
      cancelled = true
    }
  }, [projectPath])

  useEffect(() => {
    if (!projectPath || !snapshot?.changes) return

    const changesByPath = new Map(snapshot.changes.map((change) => [change.path, change]))

    setExpandedPaths((current) => {
      const next = new Set([...current].filter((path) => changesByPath.has(path)))
      return next.size === current.size ? current : next
    })

    setDiffByPath((current) => {
      if (Object.keys(current).length === 0) return current

      const next: Record<string, FileDiffState> = {}
      for (const [path, _state] of Object.entries(current)) {
        const change = changesByPath.get(path)
        if (!change) continue

        const cached = getCachedFileDiff(projectPath, change)
        if (cached) {
          next[path] = cached
        }
      }

      return Object.keys(next).length === Object.keys(current).length &&
        Object.entries(next).every(([path, state]) => current[path] === state)
        ? current
        : next
    })
  }, [snapshot, projectPath, getCachedFileDiff])

  useEffect(() => {
    const count = snapshot?.count ?? 0
    if (lastReportedCountRef.current === count) return
    lastReportedCountRef.current = count
    onCountChange?.(count)
  }, [snapshot?.count, onCountChange])

  const handleRefresh = useCallback(async () => {
    if (!projectPath) return
    await refreshGitChanges({ projectPath })
  }, [projectPath, refreshGitChanges])

  const loadFileDiff = useCallback(
    async (change: GitChangeEntry) => {
      if (!projectPath) return

      const cached = getCachedFileDiff(projectPath, change)
      if (cached) {
        setDiffByPath((prev) => ({ ...prev, [change.path]: cached }))
        return
      }

      setLoadingDiffPaths((prev) => new Set(prev).add(change.path))
      try {
        const result = await window.api.git.fileDiff({
          projectPath,
          path: change.path,
          kind: change.kind,
          codes: change.codes,
          staged: change.staged
        })
        const parsed = buildParsedFileDiff(result)
        setCachedFileDiff({ projectPath, change, diff: parsed })
        setDiffByPath((prev) => ({ ...prev, [change.path]: parsed }))
      } catch {
        const errorState = buildParsedFileDiff({ diff: '', error: 'Failed to load diff' })
        setCachedFileDiff({ projectPath, change, diff: errorState })
        setDiffByPath((prev) => ({ ...prev, [change.path]: errorState }))
      } finally {
        setLoadingDiffPaths((prev) => {
          const next = new Set(prev)
          next.delete(change.path)
          return next
        })
      }
    },
    [projectPath, getCachedFileDiff, setCachedFileDiff]
  )

  const toggleExpand = useCallback(
    (change: GitChangeEntry) => {
      setExpandedPaths((current) => {
        const next = new Set(current)
        if (next.has(change.path)) {
          next.delete(change.path)
        } else {
          next.add(change.path)
          void loadFileDiff(change)
        }
        return next
      })
    },
    [loadFileDiff]
  )

  const expandAll = useCallback(async () => {
    const changes = snapshot?.changes ?? []
    if (changes.length === 0 || !projectPath) return

    setExpandedPaths(new Set(changes.map((change) => change.path)))

    const pending = changes.filter((change) => !getCachedFileDiff(projectPath, change))
    if (pending.length === 0) return

    setDiffLoadProgress({ loaded: 0, total: pending.length })
    const startedAt = Date.now()

    await mapWithConcurrency({
      items: pending,
      concurrency: DIFF_LOAD_CONCURRENCY,
      mapper: async (change) => {
        await loadFileDiff(change)
        setDiffLoadProgress((current) =>
          current ? { ...current, loaded: Math.min(current.loaded + 1, current.total) } : null
        )
      }
    })

    const elapsed = Date.now() - startedAt
    if (elapsed < BULK_LOAD_MIN_VISIBLE_MS) {
      await new Promise((resolve) => setTimeout(resolve, BULK_LOAD_MIN_VISIBLE_MS - elapsed))
    }

    setDiffLoadProgress(null)
  }, [snapshot?.changes, projectPath, loadFileDiff, getCachedFileDiff])

  const collapseAll = useCallback(() => {
    setExpandedPaths(new Set())
    setDiffLoadProgress(null)
  }, [])

  const changeCount = snapshot?.changes.length ?? 0
  const allExpanded = changeCount > 0 && expandedPaths.size === changeCount
  const isBulkDiffLoading = diffLoadProgress !== null

  const toggleExpandAll = useCallback(() => {
    if (allExpanded) {
      collapseAll()
    } else {
      void expandAll()
    }
  }, [allExpanded, collapseAll, expandAll])

  const handleSelectEditor = useCallback((editorId: string) => {
    setSelectedEditorId(editorId)
    writeStoredChangesEditorId(editorId)
  }, [])

  const openFileAtLine = useCallback(
    async (relativePath: string, lineNumber: number) => {
      if (!projectPath || lineNumber <= 0) return

      try {
        const result = await window.api.workspace.openFile({
          projectPath,
          relativePath,
          line: lineNumber,
          editorId: selectedEditorId ?? undefined
        })
        if (!result.success) {
          console.warn('Failed to open file at line:', result.error)
        }
      } catch (err) {
        console.warn('Failed to open file at line:', err)
      }
    },
    [projectPath, selectedEditorId]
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
          onClick={() => void handleRefresh()}
          className="px-2.5 py-1 text-[10px] border border-border rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="shell-dock-panel flex flex-1 flex-col min-h-0 overflow-hidden">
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
          {isBulkDiffLoading && diffLoadProgress && (
            <span className="shrink-0 flex items-center gap-1.5 rounded-md border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent tabular-nums animate-in fade-in duration-150">
              <Loader2 className="size-3 animate-spin" />
              Diffs {diffLoadProgress.loaded}/{diffLoadProgress.total}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <ChangesEditorPicker
            editors={detectedEditors}
            selectedEditorId={selectedEditorId}
            onSelectEditor={handleSelectEditor}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleExpandAll}
                disabled={isInitialLoading || changeCount === 0 || isBulkDiffLoading}
                className={cn(
                  'flex items-center justify-center size-6 rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                  isBulkDiffLoading
                    ? 'border-accent/30 bg-accent/10 text-accent'
                    : 'border-border/60 hover:bg-muted/80 text-muted-foreground hover:text-foreground'
                )}
                aria-label={
                  isBulkDiffLoading
                    ? 'Loading git change diffs'
                    : allExpanded
                      ? 'Collapse git changes'
                      : 'Expand git changes'
                }
              >
                {isBulkDiffLoading ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : allExpanded ? (
                  <FoldVertical className="size-3" />
                ) : (
                  <UnfoldVertical className="size-3" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-[10px] px-2 py-1">
              {isBulkDiffLoading && diffLoadProgress
                ? `Loading diffs ${diffLoadProgress.loaded}/${diffLoadProgress.total}`
                : allExpanded
                  ? 'Collapse git changes'
                  : 'Expand git changes'}
            </TooltipContent>
          </Tooltip>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isInitialLoading}
            className="flex items-center gap-1 px-2 py-1 text-[10px] border border-border/60 rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Refresh changes"
          >
            <RefreshCw className={cn('size-3', isRefreshing && 'animate-spin')} />
            Refresh
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {isInitialLoading ? (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
            Loading changes…
          </div>
        ) : snapshot && snapshot.count === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <p className="text-xs font-medium text-foreground">No uncommitted changes</p>
            <p className="text-[10px] text-muted-foreground mt-1">Working tree is clean</p>
          </div>
        ) : (
          <ul className="overflow-x-hidden py-1">
            {snapshot?.changes.map((change) => {
              const meta = KIND_META[change.kind]
              const isExpanded = expandedPaths.has(change.path)
              const diffState = diffByPath[change.path]
              const isDiffLoading = loadingDiffPaths.has(change.path)
              const changedLineSummary = diffState?.lineSummary ?? null

              return (
                <li
                  key={`${change.codes}-${change.path}`}
                  className="border-b border-border/30 last:border-0"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(change)}
                    className="w-full flex items-center gap-1.5 overflow-hidden px-3 py-1.5 text-[11px] hover:bg-muted/40 transition-colors cursor-pointer text-left min-w-0"
                    aria-expanded={isExpanded}
                  >
                    <ChevronRight
                      className={cn(
                        'size-3 shrink-0 text-muted-foreground transition-transform',
                        isExpanded && 'rotate-90'
                      )}
                    />
                    <span
                      title={meta.title}
                      className={cn(
                        'w-4 shrink-0 text-center font-mono font-semibold text-[10px]',
                        meta.className
                      )}
                    >
                      {meta.label}
                    </span>
                    <span className="relative z-0 flex size-4 shrink-0 items-center justify-center overflow-hidden opacity-90">
                      {renderFileIcon({
                        path: change.path,
                        isFolder: false,
                        className: 'size-3.5'
                      })}
                    </span>
                    <ChangeFileLabel path={change.path} />
                    <ChangeFileRowTrailing
                      change={change}
                      changedLineSummary={changedLineSummary}
                    />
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
                      ) : diffState?.diff && diffState.diff !== 'No diff available' ? (
                        <>
                          {change.kind === 'deleted' && (
                            <p className="mb-1.5 text-[9px] text-muted-foreground">
                              File deleted — open in editor is unavailable
                            </p>
                          )}
                          <DiffPreview
                            parsedLines={diffState.parsedLines}
                            onOpenLine={
                              change.kind === 'deleted'
                                ? undefined
                                : (lineNumber) => void openFileAtLine(change.path, lineNumber)
                            }
                          />
                        </>
                      ) : (
                        <p className="py-2 text-[10px] text-muted-foreground">
                          {change.kind === 'deleted'
                            ? 'File deleted — no diff content available'
                            : 'No diff available'}
                        </p>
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
