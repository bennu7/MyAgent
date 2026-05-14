export interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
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
    onStream: (callback: (data: unknown) => void) => void
    stop: (agentId: string) => Promise<void>
  }
  db: {
    query: <T = unknown>(sql: string, params?: unknown[]) => Promise<T[]>
  }
  settings: {
    getApiKey: () => Promise<string | null>
    setApiKey: (key: string) => Promise<void>
  }
  models: {
    list: () => Promise<{ success: boolean; models: GeminiModel[] }>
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
