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
    execute: (agentId, prompt, model) =>
      ipcRenderer.invoke('agent:execute', { agentId, prompt, model }),
    onStream: (cb) => ipcRenderer.on('agent:stream', (_, data) => cb(data)),
    stop: (agentId) => ipcRenderer.invoke('agent:stop', agentId)
  },
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', { sql, params })
  },
  settings: {
    getApiKey: () => ipcRenderer.invoke('settings:get-api-key'),
    setApiKey: (key) => ipcRenderer.invoke('settings:set-api-key', key)
  },
  models: {
    list: () => ipcRenderer.invoke('models:list')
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
