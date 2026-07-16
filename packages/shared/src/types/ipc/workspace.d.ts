export interface WorkspaceIpc {
  workspace: {
    listFiles: (params: { projectPath: string; maxDepth?: number; limit?: number }) => Promise<{
      success: boolean
      items: Array<{ name: string; relativePath: string; type: 'file' | 'directory' }>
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
