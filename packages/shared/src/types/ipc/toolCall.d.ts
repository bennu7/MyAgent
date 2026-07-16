export interface ToolCallIpc {
  toolCall: {
    save: (data: {
      id: string
      conversationId: string
      projectId: string
      agentId: string
      step: number
      toolName: string
      toolArgs: Record<string, unknown>
      toolResult?: unknown
      status: 'executing' | 'completed' | 'skipped' | 'failed'
      durationMs?: number
      resultSizeBytes?: number
    }) => Promise<{ success: boolean }>
    list: (params: { conversationId: string }) => Promise<
      Array<{
        id: string
        conversation_id: string
        project_id: string
        agent_id: string
        step: number
        tool_name: string
        tool_args: Record<string, unknown>
        tool_result: unknown | null
        status: string
        created_at: string
      }>
    >
    listBySession: (params: { sessionId: string }) => Promise<
      Record<
        string,
        Array<{
          id: string
          conversation_id: string
          project_id: string
          agent_id: string
          step: number
          tool_name: string
          tool_args: Record<string, unknown>
          tool_result: unknown | null
          status: string
          created_at: string
          duration_ms?: number | null
          result_size_bytes?: number | null
        }>
      >
    >
  }
}
