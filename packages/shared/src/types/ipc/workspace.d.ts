export interface WorkspaceIpc {
  workspace: {
    listFiles: (params: { projectPath: string; maxDepth?: number; limit?: number }) => Promise<{
      success: boolean
      items: Array<{ name: string; relativePath: string; type: 'file' | 'directory' }>
      error?: string
    }>
    rankFiles: (params: {
      projectPath: string
      directory?: string
      minLines?: number
      topN?: number
      excludeTests?: boolean
      includeBytes?: boolean
      extensions?: string[]
    }) => Promise<{
      success: boolean
      directory?: string
      scanned_files?: number
      threshold_lines?: number
      large_files?: Array<{ path: string; lines: number; bytes?: number }>
      total_large_files?: number
      scan_truncated?: boolean
      guidance?: string
      error?: string
    }>
    listEditors: () => Promise<{
      success: boolean
      editors: Array<{ id: string; label: string; cli: string }>
      defaultEditorId: string | null
      error?: string
    }>
    openFile: (params: {
      projectPath: string
      relativePath: string
      line?: number
      editorId?: string
    }) => Promise<{
      success: boolean
      method?: string
      editorId?: string
      error?: string
    }>
  }
}
