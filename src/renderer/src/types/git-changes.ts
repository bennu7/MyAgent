import type { ParsedDiffLine } from '@renderer/lib/parse-unified-diff'

export type GitChangeKind =
  'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'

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

export interface GitChangesBadgeSummary {
  branch: string
  count: number
  totalInsertions: number
  totalDeletions: number
}

export interface FileDiffState {
  diff: string
  parsedLines: ParsedDiffLine[]
  lineSummary: string | null
  truncated?: boolean
  error?: string
}
