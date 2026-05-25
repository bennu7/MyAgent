export interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  contextWindow?: number
}

export interface IpcApi {
  terminal: {
    spawn: (opts: unknown) => Promise<string>
    write: (id: string, data: string) => void
    onData: (callback: (data: string) => void) => void
    resize: (id: string, cols: number, rows: number) => void
    list: () => Promise<unknown[]>
  }
  agent: {
    execute: (
      agentId: string,
      prompt: string,
      model?: string,
      options?: { projectId?: string; messageId?: string }
    ) => Promise<unknown>
    onStream: (callback: (data: { chunk: string; messageId: string }) => void) => () => void
    onStreamEnd: (
      callback: (data: {
        messageId: string
        assistantId?: string
        usage?: { inputTokens: number; outputTokens: number }
        durationMs?: number
      }) => void
    ) => () => void
    onCompressing: (
      callback: (data: {
        messageId: string
        status: 'started'
        contextLimit: number
        reserve: number
      }) => void
    ) => () => void
    onCompressed: (
      callback: (data: {
        messageId: string
        status: 'completed'
        estimatedTokens: number
        contextLimit: number
      }) => void
    ) => () => void
    onToolCall: (
      callback: (data: {
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'executing'
      }) => void
    ) => () => void
    onToolCallComplete: (
      callback: (data: {
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'completed'
        result: unknown
      }) => void
    ) => () => void
    stop: (agentId: string) => Promise<void>
  }
  db: {
    query: <T = unknown>(sql: string, params?: unknown[]) => Promise<T[]>
  }
  settings: {
    getApiKey: (keyName?: string) => Promise<string | null>
    setApiKey: (key: string, keyName?: string) => Promise<void>
  }
  models: {
    list: () => Promise<{ success: boolean; models: GeminiModel[] }>
  }
  token: {
    getSessionBaseSize: (params: {
      projectId?: string
      agentId?: string
      model: string
    }) => Promise<{
      success: boolean
      baseTokens: number
      contextLimit: number
      budget: number
      reserve: number
    }>
    estimate: (text: string) => Promise<{ success: boolean; tokens: number }>
  }
  project: {
    list: () => Promise<
      Array<{ id: string; name: string; path: string; created_at: string; updated_at: string }>
    >
    create: (data: { id: string; name: string; path: string }) => Promise<{
      id: string
      name: string
      path: string
      created_at: string
      updated_at: string
    }>
    delete: (id: string) => Promise<{ success: boolean }>
  }
  dialog: {
    openDirectory: () => Promise<string | null>
  }
  conversation: {
    list: (params: { projectId: string; agentId?: string; limit?: number }) => Promise<
      Array<{
        id: string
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
        duration_ms?: number | null
      }>
    >
    save: (data: {
      id: string
      projectId: string
      agentId: string
      role: string
      content: string
    }) => Promise<{ success: boolean }>
    clear: (params: { projectId: string; agentId?: string }) => Promise<{ success: boolean }>
  }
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
      status: 'executing' | 'completed'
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
  }
  customModel: {
    add: (
      modelId: string,
      displayName: string,
      provider?: string
    ) => Promise<{ success: boolean; model: unknown }>
    remove: (modelId: string) => Promise<{ success: boolean }>
    list: () => Promise<{ success: boolean; models: unknown[] }>
  }
}

declare global {
  interface Window {
    api: IpcApi
    electron: {
      process: {
        versions: {
          electron: string
          chrome: string
          node: string
          [key: string]: string
        }
      }
      ipcRenderer: {
        send: (channel: string, ...args: unknown[]) => void
        on: (channel: string, func: (...args: unknown[]) => void) => void
        invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
      }
    }
  }
}
