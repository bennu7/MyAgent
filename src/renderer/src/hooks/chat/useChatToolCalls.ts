import { useEffect, useCallback } from 'react'
import { Message, ToolCall } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'

interface Options {
  messages: Message[]
  projectId?: string
  sessionId?: string | null
}

const EMPTY_MAP: Record<string, ToolCall[]> = {}

export function useChatToolCalls({ projectId, sessionId }: Options) {
  // Read tool calls from the global session store (scoped to the active session)
  const toolCallsMap = useChatSessionStore((s) =>
    sessionId ? (s.toolCallsBySession[sessionId] ?? EMPTY_MAP) : EMPTY_MAP
  )
  const setToolCallsForSession = useChatSessionStore((s) => s.setToolCallsForSession)
  const replaceToolCallsKey = useChatSessionStore((s) => s.replaceToolCallsKey)

  // Bulk load historical tool calls when session changes
  useEffect(() => {
    if (!sessionId || !projectId) return

    // Skip loading if the store already has tool calls for this session
    const cached = useChatSessionStore.getState().toolCallsBySession[sessionId]
    if (cached && Object.keys(cached).length > 0) return

    const loadBulk = async () => {
      try {
        const grouped = await window.api.toolCall.listBySession({ sessionId })
        for (const [msgId, rows] of Object.entries(grouped)) {
          setToolCallsForSession(sessionId, msgId, formatToolCalls(rows))
        }
      } catch (error) {
        console.error('Failed to bulk load tool calls:', error)
      }
    }
    loadBulk()
  }, [sessionId, projectId, setToolCallsForSession])

  // Session-aware callback for streaming live tool calls
  const setLiveToolCalls = useCallback(
    (sid: string, assistantMsgId: string, toolCalls: ToolCall[]) => {
      setToolCallsForSession(sid, assistantMsgId, toolCalls)
    },
    [setToolCallsForSession]
  )

  // Session-aware callback to replace temp ID with persisted ID after saving to DB
  const replacePersistedToolCalls = useCallback(
    (sid: string, tempId: string, persistedId: string, toolCalls: ToolCall[]) => {
      replaceToolCallsKey(sid, tempId, persistedId, toolCalls)
    },
    [replaceToolCallsKey]
  )

  return {
    toolCallsMap,
    setLiveToolCalls,
    replacePersistedToolCalls
  }
}

function formatToolCalls(rows: any[]): ToolCall[] {
  return rows.map((tc) => ({
    id: tc.id,
    step: tc.step,
    toolName: tc.tool_name ?? tc.toolName,
    toolArgs: typeof tc.tool_args === 'string' ? JSON.parse(tc.tool_args) : tc.tool_args,
    toolResult: tc.tool_result
      ? typeof tc.tool_result === 'string'
        ? JSON.parse(tc.tool_result)
        : tc.tool_result
      : undefined,
    status: tc.status,
    durationMs: tc.duration_ms ?? tc.durationMs ?? undefined,
    resultSizeBytes: tc.result_size_bytes ?? tc.resultSizeBytes ?? undefined
  }))
}
