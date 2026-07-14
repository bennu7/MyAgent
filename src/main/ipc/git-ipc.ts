import { execFile } from 'child_process'
import { promisify } from 'util'
import { ipcMain } from 'electron'

const execFileAsync = promisify(execFile)

const GIT_STATUS_BUFFER_BYTES = 1024 * 1024
const GIT_DIFF_BUFFER_BYTES = 5 * 1024 * 1024
const GIT_DIFF_TRUNCATE_BYTES = 50_000

export type GitChangeKind =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'untracked'
  | 'conflict'
  | 'other'

export interface GitChangeEntry {
  path: string
  kind: GitChangeKind
  staged: boolean
  codes: string
  insertions: number
  deletions: number
}

export interface GitChangesSnapshot {
  branch: string | null
  changes: GitChangeEntry[]
  count: number
  totalInsertions: number
  totalDeletions: number
  error?: string
}

export interface GitFileDiffResult {
  diff: string
  truncated?: boolean
  error?: string
}

interface LineStats {
  insertions: number
  deletions: number
}

function classifyPorcelainCodes(indexStatus: string, workTreeStatus: string): GitChangeKind {
  const combined = `${indexStatus}${workTreeStatus}`
  if (combined.includes('?')) return 'untracked'
  if (combined.includes('U') || combined === 'AA' || combined === 'DD') return 'conflict'
  if (indexStatus === 'A' || workTreeStatus === 'A') return 'added'
  if (indexStatus === 'D' || workTreeStatus === 'D') return 'deleted'
  if (indexStatus === 'R' || workTreeStatus === 'R' || combined.includes('R')) return 'renamed'
  if (indexStatus === 'M' || workTreeStatus === 'M') return 'modified'
  return 'other'
}

function parsePorcelainLine(line: string): GitChangeEntry | null {
  if (line.length < 4) return null

  const indexStatus = line[0] ?? ' '
  const workTreeStatus = line[1] ?? ' '
  let path = line.slice(3).trim()

  if (path.includes(' -> ')) {
    path = path.split(' -> ').pop()?.trim() ?? path
  }

  if (!path) return null

  const staged = indexStatus !== ' ' && indexStatus !== '?'
  const kind = classifyPorcelainCodes(indexStatus, workTreeStatus)

  return {
    path,
    kind,
    staged,
    codes: `${indexStatus}${workTreeStatus}`.trim() || '??',
    insertions: 0,
    deletions: 0
  }
}

/**
 * Parses `git diff --numstat` output into per-file insertion/deletion counts.
 * Binary files report "-" which we treat as zero line changes.
 */
function parseNumstat(stdout: string): Map<string, LineStats> {
  const stats = new Map<string, LineStats>()

  for (const line of stdout.trim().split('\n').filter(Boolean)) {
    const tabIndex = line.indexOf('\t')
    if (tabIndex === -1) continue

    const secondTab = line.indexOf('\t', tabIndex + 1)
    if (secondTab === -1) continue

    const addRaw = line.slice(0, tabIndex)
    const delRaw = line.slice(tabIndex + 1, secondTab)
    const path = line.slice(secondTab + 1).trim()
    if (!path) continue

    const insertions = addRaw === '-' ? 0 : Number.parseInt(addRaw, 10) || 0
    const deletions = delRaw === '-' ? 0 : Number.parseInt(delRaw, 10) || 0
    stats.set(path, { insertions, deletions })
  }

  return stats
}

/**
 * Lists individual untracked file paths. Porcelain status can collapse new
 * directories into a single `?? path/` row which cannot be diffed or line-counted.
 */
async function listUntrackedFiles(projectPath: string): Promise<string[]> {
  try {
    const { stdout } = await execFileAsync('git', ['ls-files', '--others', '--exclude-standard'], {
      cwd: projectPath,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
    })

    return stdout.trim().split('\n').filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Counts lines for untracked files in one wc invocation to avoid N separate processes.
 */
async function countUntrackedLines(
  projectPath: string,
  paths: string[]
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (paths.length === 0) return counts

  try {
    const { stdout } = await execFileAsync('wc', ['-l', ...paths], {
      cwd: projectPath,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
    })

    for (const line of stdout.trim().split('\n').filter(Boolean)) {
      if (line.trimEnd().endsWith(' total')) continue

      const match = line.match(/^\s*(\d+)\s+(.+)$/)
      if (!match) continue

      counts.set(match[2].trim(), Number.parseInt(match[1], 10) || 0)
    }
  } catch {
    // Non-fatal: untracked files simply show zero line counts.
  }

  return counts
}

function buildUntrackedEntries(paths: string[]): GitChangeEntry[] {
  return paths.map((path) => ({
    path,
    kind: 'untracked' as const,
    staged: false,
    codes: '??',
    insertions: 0,
    deletions: 0
  }))
}

/**
 * Merges tracked porcelain rows with expanded untracked files from ls-files.
 * Directory-only untracked rows from porcelain are dropped in favor of real files.
 */
function mergeChangeEntries(
  porcelainChanges: GitChangeEntry[],
  untrackedFiles: string[]
): GitChangeEntry[] {
  const tracked = porcelainChanges.filter((change) => change.kind !== 'untracked')
  const untracked = buildUntrackedEntries(untrackedFiles)

  return [...tracked, ...untracked].sort((a, b) => a.path.localeCompare(b.path))
}

function mergeLineStats(
  changes: GitChangeEntry[],
  numstat: Map<string, LineStats>,
  untrackedLines: Map<string, number>
): { changes: GitChangeEntry[]; totalInsertions: number; totalDeletions: number } {
  let totalInsertions = 0
  let totalDeletions = 0

  const enriched = changes.map((change) => {
    let insertions = 0
    let deletions = 0

    if (change.kind === 'untracked') {
      insertions = untrackedLines.get(change.path) ?? 0
    } else {
      const stats = numstat.get(change.path)
      if (stats) {
        insertions = stats.insertions
        deletions = stats.deletions
      }
    }

    totalInsertions += insertions
    totalDeletions += deletions

    return { ...change, insertions, deletions }
  })

  return { changes: enriched, totalInsertions, totalDeletions }
}

/**
 * Runs git diff and returns stdout even when git exits 1 for non-empty diffs.
 */
async function runGitDiff(args: string[], cwd: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      encoding: 'utf-8',
      maxBuffer: GIT_DIFF_BUFFER_BYTES
    })
    return stdout
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'stdout' in error) {
      const stdout = String((error as { stdout?: string }).stdout ?? '')
      if (stdout.trim()) return stdout
    }
    throw error
  }
}

function truncateDiffOutput(output: string): { diff: string; truncated?: boolean } {
  const trimmed = output.trim()
  if (!trimmed) {
    return { diff: 'No diff available' }
  }

  const byteLength = Buffer.byteLength(output, 'utf8')
  if (byteLength <= GIT_DIFF_TRUNCATE_BYTES) {
    return { diff: output }
  }

  return {
    diff: `${output.slice(0, GIT_DIFF_TRUNCATE_BYTES)}\n\n[truncated large diff output]`,
    truncated: true
  }
}

/**
 * Loads a per-file patch lazily when the user expands a row in the Changes panel.
 * Uses HEAD scope so staged and unstaged edits appear in one view.
 */
export async function queryGitFileDiff({
  projectPath,
  path,
  kind
}: {
  projectPath: string
  path: string
  kind: GitChangeKind
}): Promise<GitFileDiffResult> {
  try {
    const stdout =
      kind === 'untracked'
        ? await runGitDiff(['diff', '--no-index', '--', '/dev/null', path], projectPath)
        : await runGitDiff(['diff', 'HEAD', '--', path], projectPath)

    const { diff, truncated } = truncateDiffOutput(stdout)
    return { diff, truncated }
  } catch {
    return { diff: '', error: 'Failed to load file diff' }
  }
}

/**
 * Reads the working tree snapshot for the workspace Changes panel.
 * Batches porcelain status, branch name, numstat, and untracked line counts.
 */
export async function queryGitChanges(projectPath: string): Promise<GitChangesSnapshot> {
  try {
    const [{ stdout: statusOut }, { stdout: branchOut }, { stdout: numstatOut }, untrackedFiles] =
      await Promise.all([
        execFileAsync('git', ['status', '--porcelain'], {
          cwd: projectPath,
          encoding: 'utf-8',
          maxBuffer: GIT_STATUS_BUFFER_BYTES
        }),
        execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
          cwd: projectPath,
          encoding: 'utf-8',
          maxBuffer: 64 * 1024
        }).catch(() => ({ stdout: '' })),
        execFileAsync('git', ['diff', 'HEAD', '--numstat'], {
          cwd: projectPath,
          encoding: 'utf-8',
          maxBuffer: GIT_STATUS_BUFFER_BYTES
        }).catch(() => ({ stdout: '' })),
        listUntrackedFiles(projectPath)
      ])

    const porcelainChanges = statusOut
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(parsePorcelainLine)
      .filter((entry): entry is GitChangeEntry => entry !== null)

    const changes = mergeChangeEntries(porcelainChanges, untrackedFiles)
    const numstat = parseNumstat(numstatOut)
    const untrackedLines = await countUntrackedLines(projectPath, untrackedFiles)
    const {
      changes: enriched,
      totalInsertions,
      totalDeletions
    } = mergeLineStats(changes, numstat, untrackedLines)

    return {
      branch: branchOut.trim() || null,
      changes: enriched,
      count: enriched.length,
      totalInsertions,
      totalDeletions
    }
  } catch {
    return {
      branch: null,
      changes: [],
      count: 0,
      totalInsertions: 0,
      totalDeletions: 0,
      error: 'Git repository not found or git is not installed'
    }
  }
}

export function registerGitIpcHandlers(): void {
  ipcMain.handle('git:changes', async (_, { projectPath }: { projectPath: string }) => {
    if (!projectPath || typeof projectPath !== 'string') {
      return {
        branch: null,
        changes: [],
        count: 0,
        totalInsertions: 0,
        totalDeletions: 0,
        error: 'Project path is required'
      }
    }

    return queryGitChanges(projectPath)
  })

  ipcMain.handle(
    'git:file-diff',
    async (
      _,
      { projectPath, path, kind }: { projectPath: string; path: string; kind: GitChangeKind }
    ) => {
      if (!projectPath || !path) {
        return { diff: '', error: 'Project path and file path are required' }
      }

      return queryGitFileDiff({ projectPath, path, kind })
    }
  )
}
