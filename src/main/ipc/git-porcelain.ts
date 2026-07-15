export type GitChangeKind =
  'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'

export interface ParsedPorcelainEntry {
  path: string
  kind: GitChangeKind
  staged: boolean
  codes: string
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

/**
 * Parses one `git status --porcelain` line into a change entry.
 *
 * Git uses "XY PATH" where PATH starts after the two status characters and any
 * separator spaces. When the work-tree status (Y) is a space, some git versions
 * emit only one space before PATH (e.g. "M src/main.tsx"). slice(3) would drop
 * the first path character in that case, so we trim leading whitespace after XY.
 */
export function parsePorcelainLine(line: string): ParsedPorcelainEntry | null {
  if (line.length < 3) return null

  const indexStatus = line[0] ?? ' '
  const workTreeStatus = line[1] ?? ' '
  let path = line.slice(2).trimStart()

  if (path.startsWith('"') && path.endsWith('"')) {
    path = path.slice(1, -1)
  }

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
    // Keep both XY characters so staged-only (`M `) and unstaged-only (` M`) stay distinct.
    codes: indexStatus === '?' && workTreeStatus === '?' ? '??' : `${indexStatus}${workTreeStatus}`
  }
}
