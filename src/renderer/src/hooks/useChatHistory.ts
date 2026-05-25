import { useCallback } from 'react'

// Tipe ini harus match dengan interface Message di ChatPanel.tsx
export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  agentName?: string
  timestamp: Date
  inputTokens?: number
  outputTokens?: number
  isSummary?: boolean
}

export function useChatHistory() {
  const loadHistory = useCallback(
    async (projectId: string, agentId: string, agentName: string): Promise<Message[]> => {
      if (!projectId || !agentId) return []
      try {
        const rows = await window.api.conversation.list({ projectId, agentId, limit: 200 })
        return rows.map((row) => ({
          id: row.id,
          role: row.role as 'user' | 'assistant',
          content: row.content,
          agentName:
            row.role === 'assistant'
              ? row.content.startsWith('Error:')
                ? 'System'
                : agentName
              : undefined,
          timestamp: new Date(row.created_at),
          inputTokens: row.input_tokens || undefined,
          outputTokens: row.output_tokens || undefined,
          isSummary: row.is_summary === 1
        }))
      } catch {
        return []
      }
    },
    []
  )

  const clearHistory = useCallback(async (projectId: string, agentId?: string): Promise<void> => {
    if (!projectId) return
    await window.api.conversation.clear({ projectId, agentId })
  }, [])

  return { loadHistory, clearHistory }
}
