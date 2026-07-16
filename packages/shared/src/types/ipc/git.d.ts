export interface GitIpc {
  git: {
    changes: (params: { projectPath: string }) => Promise<{
      branch: string | null
      changes: Array<{
        path: string
        kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'
        staged: boolean
        codes: string
        insertions: number
        deletions: number
      }>
      count: number
      totalInsertions: number
      totalDeletions: number
      error?: string
    }>
    fileDiff: (params: {
      projectPath: string
      path: string
      kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'
      codes?: string
      staged?: boolean
    }) => Promise<{
      diff: string
      truncated?: boolean
      error?: string
    }>
  }
}
