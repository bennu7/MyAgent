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
    execute: (agentId: string, prompt: string, model?: string) => Promise<unknown>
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
