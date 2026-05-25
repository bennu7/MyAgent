import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

const api = {
  terminal: {
    spawn: (opts) => ipcRenderer.invoke('terminal:spawn', opts),
    write: (id, data) => ipcRenderer.send('terminal:write', { id, data }),
    onData: (cb) => ipcRenderer.on('terminal:data', (_, data) => cb(data)),
    resize: (id, cols, rows) => ipcRenderer.send('terminal:resize', { id, cols, rows }),
    list: () => ipcRenderer.invoke('terminal:list')
  },
  agent: {
    execute: (agentId, prompt, model, options?: { projectId?: string; messageId?: string }) =>
      ipcRenderer.invoke('agent:execute', { agentId, prompt, model, ...options }),
    onStream: (cb) => {
      ipcRenderer.on('agent:stream', (_, data) => cb(data))
      return () => ipcRenderer.removeListener('agent:stream', (_, data) => cb(data))
    },
    onStreamEnd: (cb) => {
      ipcRenderer.on('agent:stream-end', (_, data) => cb(data))
      return () => ipcRenderer.removeListener('agent:stream-end', (_, data) => cb(data))
    },
    onCompressing: (cb) => {
      const listener = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('agent:compressing', listener)
      return () => ipcRenderer.removeListener('agent:compressing', listener)
    },
    onCompressed: (cb) => {
      const listener = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('agent:compressed', listener)
      return () => ipcRenderer.removeListener('agent:compressed', listener)
    },
    onToolCall: (cb) => {
      const listener = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('agent:tool-call', listener)
      return () => ipcRenderer.removeListener('agent:tool-call', listener)
    },
    onToolCallComplete: (cb) => {
      const listener = (_: unknown, data: unknown) => cb(data)
      ipcRenderer.on('agent:tool-call-complete', listener)
      return () => ipcRenderer.removeListener('agent:tool-call-complete', listener)
    },
    stop: (messageId) => ipcRenderer.invoke('agent:stop', messageId)
  },
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', { sql, params })
  },
  settings: {
    getApiKey: (keyName?: string) => ipcRenderer.invoke('settings:get-api-key', keyName),
    setApiKey: (key: string, keyName?: string) =>
      ipcRenderer.invoke('settings:set-api-key', key, keyName)
  },
  models: {
    list: () => ipcRenderer.invoke('models:list')
  },
  token: {
    getSessionBaseSize: (params: { projectId?: string; agentId?: string; model: string }) =>
      ipcRenderer.invoke('token:get-session-base-size', params),
    estimate: (text: string) => ipcRenderer.invoke('token:estimate', text)
  },
  project: {
    list: () => ipcRenderer.invoke('project:list'),
    create: (data: { id: string; name: string; path: string }) =>
      ipcRenderer.invoke('project:create', data),
    delete: (id: string) => ipcRenderer.invoke('project:delete', id)
  },
  dialog: {
    openDirectory: () => ipcRenderer.invoke('dialog:open-directory')
  },
  conversation: {
    list: (params: { projectId: string; agentId?: string; limit?: number }) =>
      ipcRenderer.invoke('conversation:list', params),
    save: (data: {
      id: string
      projectId: string
      agentId: string
      role: string
      content: string
    }) => ipcRenderer.invoke('conversation:save', data),
    clear: (params: { projectId: string; agentId?: string }) =>
      ipcRenderer.invoke('conversation:clear', params)
  },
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
    }) => ipcRenderer.invoke('tool-call:save', data),
    list: (params: { conversationId: string }) => ipcRenderer.invoke('tool-call:list', params)
  },
  customModel: {
    add: (modelId: string, displayName: string, provider?: string) =>
      ipcRenderer.invoke('custom-model:add', { modelId, displayName, provider }),
    remove: (modelId: string) => ipcRenderer.invoke('custom-model:remove', { modelId }),
    list: () => ipcRenderer.invoke('custom-model:list')
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
