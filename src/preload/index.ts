import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { AgentRateLimitedPayload } from '../../packages/shared/src/types/ipc'

const api = {
  terminal: {
    spawn: (request) => ipcRenderer.invoke('terminal:spawn', request),
    write: (sessionId, data) => ipcRenderer.send('terminal:write', { sessionId, data }),
    attach: (sessionId) => ipcRenderer.invoke('terminal:attach', { sessionId }),
    onData: (cb) => {
      const listener = (_: unknown, event: { sessionId: string; data: string }) => cb(event)
      ipcRenderer.on('terminal:data', listener)
      return () => {
        ipcRenderer.removeListener('terminal:data', listener)
      }
    },
    onExit: (cb) => {
      const listener = (
        _: unknown,
        event: { sessionId: string; exitCode: number | null; signal: string | number | null }
      ) => cb(event)
      ipcRenderer.on('terminal:exit', listener)
      return () => {
        ipcRenderer.removeListener('terminal:exit', listener)
      }
    },
    onError: (cb) => {
      const listener = (_: unknown, event: { sessionId: string; error: string }) => cb(event)
      ipcRenderer.on('terminal:error', listener)
      return () => {
        ipcRenderer.removeListener('terminal:error', listener)
      }
    },
    resize: (sessionId, cols, rows) =>
      ipcRenderer.send('terminal:resize', { sessionId, cols, rows }),
    list: (projectId) => ipcRenderer.invoke('terminal:list', { projectId }),
    kill: (sessionId) => ipcRenderer.invoke('terminal:kill', { sessionId }),
    rename: (sessionId, title) => ipcRenderer.invoke('terminal:rename', { sessionId, title }),
    getScrollback: (sessionId: string) =>
      ipcRenderer.invoke('terminal:get-scrollback', { sessionId }),
    respawn: (sessionId: string) => ipcRenderer.invoke('terminal:respawn', { sessionId })
  },
  agent: {
    execute: (
      agentId,
      prompt,
      model,
      options?: {
        projectId?: string
        messageId?: string
        sessionId?: string
        terminalSessionId?: string
        maxSteps?: number
        images?: Array<{ mimeType: string; data: string; fileName?: string }>
      }
    ) => ipcRenderer.invoke('agent:execute', { agentId, prompt, model, ...options }),
    classifyTask: (params) => ipcRenderer.invoke('agent:classify-task', params),
    onStream: (cb) => {
      const listener = (_: unknown, data: any) => cb(data)
      ipcRenderer.on('agent:stream', listener)
      return () => {
        ipcRenderer.removeListener('agent:stream', listener)
      }
    },
    onStreamEnd: (cb) => {
      const listener = (_: unknown, data: any) => cb(data)
      ipcRenderer.on('agent:stream-end', listener)
      return () => {
        ipcRenderer.removeListener('agent:stream-end', listener)
      }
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
    stop: (messageId) => ipcRenderer.invoke('agent:stop', messageId),
    onPermissionRequested: (cb) => {
      const listener = (
        _: unknown,
        data: {
          id: string
          agentId: string
          toolName: string
          toolCategory: 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'
          toolArgs: Record<string, unknown>
          riskLevel: 'safe' | 'caution' | 'destructive'
          description: string
        }
      ) => cb(data)
      ipcRenderer.on('permission:requested', listener)
      return () => {
        ipcRenderer.removeListener('permission:requested', listener)
      }
    },
    resolvePermission: (id: string, approved: boolean, alwaysAllow?: boolean) =>
      ipcRenderer.invoke('permission:resolve', { id, approved, alwaysAllow }),
    getAgents: () => ipcRenderer.invoke('agent:get-agents'),
    updateSafetyMode: (agentId: string, safetyMode: 'safe' | 'approval' | 'autonomous') =>
      ipcRenderer.invoke('agent:update-safety-mode', { agentId, safetyMode }),
    onSubtasksDecomposed: (cb) => {
      const listener = (_: unknown, data: any) => cb(data)
      ipcRenderer.on('agent:subtasks-decomposed', listener)
      return () => {
        ipcRenderer.removeListener('agent:subtasks-decomposed', listener)
      }
    },
    onSubtaskStatus: (cb) => {
      const listener = (_: unknown, data: any) => cb(data)
      ipcRenderer.on('agent:subtask-status', listener)
      return () => {
        ipcRenderer.removeListener('agent:subtask-status', listener)
      }
    },
    onSubtaskStream: (cb) => {
      const listener = (_: unknown, data: any) => cb(data)
      ipcRenderer.on('agent:subtask-stream', listener)
      return () => {
        ipcRenderer.removeListener('agent:subtask-stream', listener)
      }
    },
    onRateLimited: (cb) => {
      const listener = (_: unknown, data: AgentRateLimitedPayload) => cb(data)
      ipcRenderer.on('agent:rate-limited', listener)
      return () => {
        ipcRenderer.removeListener('agent:rate-limited', listener)
      }
    }
  },
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', { sql, params })
  },
  settings: {
    getApiKey: (keyName?: string) => ipcRenderer.invoke('settings:get-api-key', keyName),
    setApiKey: (key: string, keyName?: string) =>
      ipcRenderer.invoke('settings:set-api-key', key, keyName),
    testApiKey: (
      provider: string,
      key: string,
      customBaseUrl?: string,
      customModels?: Array<{ modelId: string }>
    ) => ipcRenderer.invoke('settings:test-api-key', provider, key, customBaseUrl, customModels),
    getSetting: (key: string) => ipcRenderer.invoke('settings:get-setting', key),
    setSetting: (key: string, value: string) =>
      ipcRenderer.invoke('settings:set-setting', key, value)
  },
  models: {
    list: () => ipcRenderer.invoke('models:list')
  },
  token: {
    getSessionBaseSize: (params: { sessionId: string; model: string }) =>
      ipcRenderer.invoke('token:get-session-base-size', params),
    estimate: (text: string) => ipcRenderer.invoke('token:estimate', text)
  },
  tokenUsage: {
    getSummary: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:summary', filters),
    getByProject: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:by-project', filters),
    getBySession: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      limit?: number
    }) => ipcRenderer.invoke('token-usage:by-session', filters),
    getDailyUsage: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:daily', filters),
    getByModel: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:by-model', filters),
    getByProvider: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:by-provider', filters),
    getByModelProvider: (filters?: { startDate?: string; endDate?: string; projectId?: string }) =>
      ipcRenderer.invoke('token-usage:by-model-provider', filters),
    getDailyByModel: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      granularity?: 'day' | 'week' | 'month'
    }) => ipcRenderer.invoke('token-usage:daily-by-model', filters)
  },
  project: {
    list: () => ipcRenderer.invoke('project:list'),
    create: (data: { id: string; name: string; path: string }) =>
      ipcRenderer.invoke('project:create', data),
    delete: (id: string) => ipcRenderer.invoke('project:delete', id)
  },
  dialog: {
    openDirectory: () => ipcRenderer.invoke('dialog:open-directory'),
    svgToPng: (svgString, width, height) =>
      ipcRenderer.invoke('export:svg-to-png', { svgString, width, height })
  },
  conversation: {
    list: (params: {
      sessionId: string
      limit?: number
      beforeId?: string
      beforeCreatedAt?: string
    }) => ipcRenderer.invoke('conversation:list', params),
    search: (params: { sessionId: string; query: string; limit?: number }) =>
      ipcRenderer.invoke('conversation:search', params),
    save: (data: {
      id: string
      sessionId: string
      projectId: string
      agentId: string
      role: string
      content: string
    }) => ipcRenderer.invoke('conversation:save', data),
    clear: (params: { sessionId: string }) => ipcRenderer.invoke('conversation:clear', params),
    editAndTruncate: (params: { sessionId: string; messageId: string }) =>
      ipcRenderer.invoke('conversation:edit-and-truncate', params),
    compact: (params: {
      sessionId: string
      projectId: string
      agentId: string
      selectedModel: string
    }): Promise<{
      success: boolean
      summary?: string
      error?: string
      preCompactTokens?: number
      postCompactTokens?: number
      reductionTokens?: number
      reductionPercent?: number
      archivedCount?: number
    }> => ipcRenderer.invoke('conversation:compact', params),
    getToolCalls: (conversationId: string, messageId: string) =>
      ipcRenderer.invoke('conversation:getToolCalls', { conversationId, messageId }),
    getLastModelUsage: (params: { sessionId: string; modelId: string }) =>
      ipcRenderer.invoke('conversation:getLastModelUsage', params)
  },
  chatSession: {
    list: (projectId: string) => ipcRenderer.invoke('chat-session:list', { projectId }),
    create: (params: { projectId: string; title?: string; selectedModel?: string | null }) =>
      ipcRenderer.invoke('chat-session:create', params),
    delete: (id: string) => ipcRenderer.invoke('chat-session:delete', { id }),
    rename: (id: string, title: string) => ipcRenderer.invoke('chat-session:rename', { id, title }),
    updateModel: (id: string, model: string | null) =>
      ipcRenderer.invoke('chat-session:update-model', { id, model }),
    updateBoundTerminal: (id: string, terminalSessionId: string | null) =>
      ipcRenderer.invoke('chat-session:update-bound-terminal', { id, terminalSessionId }),
    updatePlaybook: (id: string, playbookId: string | null) =>
      ipcRenderer.invoke('chat-session:update-playbook', { id, playbookId })
  },
  playbook: {
    list: (projectId: string) => ipcRenderer.invoke('playbook:list', { projectId }),
    matchPrompt: (params: {
      projectId: string
      playbookId: string
      terminalSessionId?: string | null
    }) => ipcRenderer.invoke('playbook:match-prompt', params)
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
      status: 'executing' | 'completed' | 'skipped' | 'failed'
      durationMs?: number
      resultSizeBytes?: number
    }) => ipcRenderer.invoke('tool-call:save', data),
    list: (params: { conversationId: string }) => ipcRenderer.invoke('tool-call:list', params),
    listBySession: (params: { sessionId: string }) =>
      ipcRenderer.invoke('tool-call:list-by-session', params)
  },
  customModel: {
    add: (params: {
      modelId: string
      displayName: string
      host?: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => ipcRenderer.invoke('custom-model:add', params),
    update: (params: {
      modelId: string
      displayName: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => ipcRenderer.invoke('custom-model:update', params),
    remove: (modelId: string) => ipcRenderer.invoke('custom-model:remove', modelId),
    list: () => ipcRenderer.invoke('custom-model:list')
  },
  customProvider: {
    add: (params: {
      id: string
      name: string
      baseUrl: string
      models: Array<{
        modelId: string
        displayName: string
        capabilities?: string[]
        contextWindow?: number
        maxOutput?: number
      }>
    }) => ipcRenderer.invoke('custom-provider:add', params),
    update: (params: {
      id: string
      name: string
      baseUrl: string
      models: Array<{
        modelId: string
        displayName: string
        capabilities?: string[]
        contextWindow?: number
        maxOutput?: number
      }>
    }) => ipcRenderer.invoke('custom-provider:update', params),
    remove: (id: string) => ipcRenderer.invoke('custom-provider:remove', { id }),
    list: () => ipcRenderer.invoke('custom-provider:list')
  },
  workspace: {
    rankFiles: (params: {
      projectPath: string
      directory?: string
      minLines?: number
      topN?: number
      excludeTests?: boolean
      includeBytes?: boolean
      extensions?: string[]
    }) => ipcRenderer.invoke('workspace:rank-files', params),
    listFiles: (params: { projectPath: string; maxDepth?: number; limit?: number }) =>
      ipcRenderer.invoke('workspace:list-files', params),
    listEditors: () => ipcRenderer.invoke('workspace:list-editors'),
    openFile: (params: {
      projectPath: string
      relativePath: string
      line?: number
      editorId?: string
    }) => ipcRenderer.invoke('workspace:open-file', params)
  },
  git: {
    changes: (params: { projectPath: string }) => ipcRenderer.invoke('git:changes', params),
    fileDiff: (params: {
      projectPath: string
      path: string
      kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'
      codes?: string
      staged?: boolean
    }) => ipcRenderer.invoke('git:file-diff', params)
  },
  mcp: {
    listServers: () => ipcRenderer.invoke('mcp:list-servers'),
    getServer: (id: string) => ipcRenderer.invoke('mcp:get-server', id),
    addServer: (params) => ipcRenderer.invoke('mcp:add-server', params),
    updateServer: (params) => ipcRenderer.invoke('mcp:update-server', params),
    removeServer: (id: string) => ipcRenderer.invoke('mcp:remove-server', { id }),
    setEnabled: (id: string, enabled: boolean) =>
      ipcRenderer.invoke('mcp:set-enabled', { id, enabled }),
    testConnection: (id: string) => ipcRenderer.invoke('mcp:test-connection', id),
    discoverTools: (id: string) => ipcRenderer.invoke('mcp:discover-tools', id),
    getStatus: (id: string) => ipcRenderer.invoke('mcp:get-status', id),
    getAllStatuses: () => ipcRenderer.invoke('mcp:get-all-statuses'),
    getCachedTools: (id: string) => ipcRenderer.invoke('mcp:get-cached-tools', id),
    refreshTools: (id: string) => ipcRenderer.invoke('mcp:refresh-tools', id),
    getLogs: (serverId: string, limit?: number) =>
      ipcRenderer.invoke('mcp:get-logs', { serverId, limit }),
    clearLogs: (serverId: string) => ipcRenderer.invoke('mcp:clear-logs', { serverId }),
    updateDisabledTools: (id: string, disabledTools: string[]) =>
      ipcRenderer.invoke('mcp:update-disabled-tools', { id, disabledTools }),
    getApiKeyStatus: (serverId: string) => ipcRenderer.invoke('mcp:get-api-key-status', serverId),
    setApiKey: (serverId: string, apiKey: string) =>
      ipcRenderer.invoke('mcp:set-api-key', { serverId, apiKey }),
    listRecipes: () => ipcRenderer.invoke('mcp:list-recipes'),
    setupFromRecipe: (params: { recipeId: string; apiKey: string; force?: boolean }) =>
      ipcRenderer.invoke('mcp:setup-from-recipe', params)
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
