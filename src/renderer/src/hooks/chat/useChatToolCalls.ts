import { useState, useEffect, useCallback, useRef } from 'react'
import { Message, ToolCall } from '../../types/chat'

interface Options {
  messages: Message[]
  projectId?: string
}

export function useChatToolCalls({ messages, projectId }: Options) {
  const [toolCallsMap, setToolCallsMap] = useState<Record<string, ToolCall[]>>({})
  // Track last processed message count to avoid re-running on every streaming chunk.
  const lastProcessedCountRef = useRef(0)

  // Load historical tool calls from DB for assistant messages.
  // Only triggers when new messages are appended (not when existing content updates during streaming).
  useEffect(() => {
    const loadToolCalls = async () => {
      if (!projectId) return

      // Only process messages we haven't seen yet
      const newMessages = messages.slice(lastProcessedCountRef.current)
      if (newMessages.length === 0) return

      lastProcessedCountRef.current = messages.length

      const newToolCallsMap: Record<string, ToolCall[]> = {}

      for (const msg of newMessages) {
        if (msg.role === 'assistant' && !toolCallsMap[msg.id]) {
          try {
            const toolCalls = (await window.electron.ipcRenderer.invoke('tool-call:list', {
              conversationId: msg.id,
              projectId
            })) as any[]

            if (toolCalls && Array.isArray(toolCalls) && toolCalls.length > 0) {
              newToolCallsMap[msg.id] = toolCalls.map((tc: any) => ({
                id: tc.id,
                step: tc.step,
                toolName: tc.tool_name,
                toolArgs:
                  typeof tc.tool_args === 'string' ? JSON.parse(tc.tool_args) : tc.tool_args,
                toolResult: tc.tool_result
                  ? typeof tc.tool_result === 'string'
                    ? JSON.parse(tc.tool_result)
                    : tc.tool_result
                  : undefined,
                status: tc.status,
                durationMs: tc.duration_ms ?? undefined,
                resultSizeBytes: tc.result_size_bytes ?? undefined
              }))
            }
          } catch (error) {
            console.error(`Failed to load tool calls for message ${msg.id}:`, error)
          }
        }
      }

      if (Object.keys(newToolCallsMap).length > 0) {
        setToolCallsMap((prev) => ({ ...prev, ...newToolCallsMap }))
      }
    }

    loadToolCalls()
  }, [messages.length, projectId])

  // Dipanggil oleh useAgentExecution saat streaming berlangsung
  const setLiveToolCalls = useCallback((assistantMsgId: string, toolCalls: ToolCall[]) => {
    setToolCallsMap((prev) => ({ ...prev, [assistantMsgId]: toolCalls }))
  }, [])

  // Dipanggil oleh useAgentExecution setelah stream end dan DB selesai menyimpan
  const replacePersistedToolCalls = useCallback((persistedId: string, toolCalls: ToolCall[]) => {
    setToolCallsMap((prev) => {
      const next = { ...prev }
      delete next[persistedId] // hapus key lama (assistantMsgId sementara)
      next[persistedId] = toolCalls
      return next
    })
  }, [])

  return {
    toolCallsMap,
    setLiveToolCalls,
    replacePersistedToolCalls
  }
}
