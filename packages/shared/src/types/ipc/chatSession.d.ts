export interface ChatSessionIpc {
  chatSession: {
    list: (projectId: string) => Promise<
      Array<{
        id: string
        project_id: string
        title: string
        is_archived: number
        created_at: string
        updated_at: string
        archived_at?: string | null
        selected_model?: string | null
      }>
    >
    create: (params: {
      projectId: string
      title?: string
      selectedModel?: string | null
    }) => Promise<{
      id: string
      project_id: string
      title: string
      is_archived: number
      created_at: string
      updated_at: string
      selected_model?: string | null
    }>
    delete: (id: string) => Promise<{ success: boolean }>
    rename: (id: string, title: string) => Promise<{ success: boolean }>
    updateModel: (id: string, model: string | null) => Promise<{ success: boolean }>
  }
}
