export interface ChatSessionRowIpc {
  id: string
  project_id: string
  title: string
  is_archived: number
  created_at: string
  updated_at: string
  archived_at?: string | null
  selected_model?: string | null
  bound_terminal_session_id?: string | null
  playbook_id?: string | null
}

export interface ChatSessionIpc {
  chatSession: {
    list: (projectId: string) => Promise<ChatSessionRowIpc[]>
    create: (params: {
      projectId: string
      title?: string
      selectedModel?: string | null
    }) => Promise<ChatSessionRowIpc>
    delete: (id: string) => Promise<{ success: boolean }>
    rename: (id: string, title: string) => Promise<{ success: boolean }>
    updateModel: (id: string, model: string | null) => Promise<{ success: boolean }>
    updateBoundTerminal: (
      id: string,
      terminalSessionId: string | null
    ) => Promise<{ success: boolean }>
    updatePlaybook: (id: string, playbookId: string | null) => Promise<{ success: boolean }>
  }
}
