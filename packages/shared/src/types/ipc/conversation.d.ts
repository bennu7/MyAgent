export interface ConversationIpc {
  conversation: {
    list: (params: {
      sessionId: string
      limit?: number
      beforeId?: string
      beforeCreatedAt?: string
    }) => Promise<
      Array<{
        id: string
        session_id: string | null
        project_id: string
        agent_id: string
        role: 'user' | 'assistant'
        content: string
        tool_calls: string | null
        created_at: string
        input_tokens?: number | null
        output_tokens?: number | null
        is_summary?: number | null
        is_archived?: number | null
        is_compacted?: number | null
        duration_ms?: number | null
        reasoning?: string | null
        reasoning_parts?: string | null
        attachments?: string | null
      }>
    >
    search: (params: { sessionId: string; query: string; limit?: number }) => Promise<
      Array<{
        id: string
        session_id: string | null
        project_id: string
        agent_id: string
        role: 'user' | 'assistant'
        content: string
        tool_calls: string | null
        created_at: string
        input_tokens?: number | null
        output_tokens?: number | null
        is_summary?: number | null
        is_archived?: number | null
        is_compacted?: number | null
        duration_ms?: number | null
        reasoning?: string | null
        reasoning_parts?: string | null
        attachments?: string | null
      }>
    >
    save: (data: {
      id: string
      sessionId: string
      projectId: string
      agentId: string
      role: string
      content: string
    }) => Promise<{ success: boolean }>
    clear: (params: { sessionId: string }) => Promise<{ success: boolean }>
    editAndTruncate: (params: {
      sessionId: string
      messageId: string
    }) => Promise<{ success: boolean; archivedIds?: string[]; error?: string }>
    compact: (params: {
      sessionId: string
      projectId: string
      agentId: string
      selectedModel: string
    }) => Promise<{
      success: boolean
      summary?: string
      error?: string
      preCompactTokens?: number
      postCompactTokens?: number
      reductionTokens?: number
      reductionPercent?: number
      archivedCount?: number
    }>
    getToolCalls: (
      conversationId: string,
      messageId: string
    ) => Promise<
      Array<{
        id: string
        conversation_id: string
        project_id: string
        agent_id: string
        step: number
        tool_name: string
        tool_args: string
        tool_result: string | null
        status: 'running' | 'success' | 'failed' | 'skipped'
        created_at: string
      }>
    >
    getLastModelUsage: (params: {
      sessionId: string
      modelId: string
    }) => Promise<{ inputTokens: number; outputTokens: number; cachedReadTokens: number } | null>
  }
}
