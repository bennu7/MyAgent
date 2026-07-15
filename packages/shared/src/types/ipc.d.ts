export interface WorkerResult {
  success: boolean
  summary: string
  changed: string[]
  validation?: string
  risk?: string
  needsEscalation?: boolean
  error?: string
}

export interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  contextWindow?: number
  maxOutput?: number
}

/**
 * Payload emitted from the main process when an agent run hits an HTTP 429
 * / rate limit. The renderer surfaces this through the `RateLimitBanner` and
 * stores it in `chat-session-store` so the user can resume or discard the
 * checkpoint after the cooldown ends.
 */
export interface AgentRateLimitedPayload {
  /** ID of the user message that initiated the agent run which hit the limit */
  messageId: string
  /** Conversation session ID — defaults to the active session if absent */
  sessionId: string
  /** Composite model ID that produced the 429 (e.g. `provider:model`) */
  model: string
  /** Provider ID that produced the 429 */
  provider: string
  /** Suggested cooldown in milliseconds (Retry-After header or fallback) */
  retryAfterMs: number
  /** Checkpoint ID the user can resume from; absent when no checkpoint was saved */
  checkpointId?: string
  /** Number of tool calls that already finished before the failure */
  toolsCompleted: number
  /** Number of tool calls the model requested but did not execute yet */
  toolsPending: number
}

export interface IpcApi {
  terminal: {
    spawn: (request: {
      projectId: string
      cwd?: string
      shell?: string
      cols?: number
      rows?: number
      title?: string
      agentId?: string
    }) => Promise<{
      id: string
      projectId: string
      shell: string
      cwd: string
      status: 'active' | 'detached' | 'ended'
      pid?: number
      title?: string
      startedAt: string
    }>
    write: (sessionId: string, data: string) => void
    attach: (sessionId: string) => Promise<{
      session: {
        id: string
        projectId: string
        shell: string
        cwd: string
        status: 'active' | 'detached' | 'ended'
        pid?: number
        title?: string
        startedAt: string
      }
      buffer: string[]
    }>
    onData: (callback: (event: { sessionId: string; data: string }) => void) => () => void
    onExit: (
      callback: (event: {
        sessionId: string
        exitCode: number | null
        signal: string | number | null
      }) => void
    ) => () => void
    onError: (callback: (event: { sessionId: string; error: string }) => void) => () => void
    resize: (sessionId: string, cols: number, rows: number) => void
    list: (projectId?: string) => Promise<
      Array<{
        id: string
        projectId: string
        shell: string
        cwd: string
        status: 'active' | 'detached' | 'ended'
        pid?: number
        title?: string
        startedAt: string
        endedAt?: string | null
        exitCode?: number | null
        signal?: number | string | null
      }>
    >
    kill: (sessionId: string) => Promise<{ success: boolean }>
    rename: (sessionId: string, title: string) => Promise<{ success: boolean }>
  }
  agent: {
    execute: (
      agentId: string,
      prompt: string,
      model?: string,
      options?: {
        projectId?: string
        messageId?: string
        sessionId?: string
        maxSteps?: number
        images?: Array<{ mimeType: string; data: string; fileName?: string }>
      }
    ) => Promise<unknown>
    classifyTask: (params: { prompt: string }) => Promise<{
      success: boolean
      taskType: string
      recommendedTier: 'fast' | 'standard' | 'powerful'
      reason: string
    }>
    onStream: (
      callback: (data: {
        chunk: string
        messageId: string
        sessionId?: string
        isReasoning?: boolean
        isReplace?: boolean
        reasoningPart?: {
          id: string
          step: number
          kind: 'provider_summary' | 'provider_reasoning' | 'assistant_narration'
          content: string
          truncated?: boolean
        }
      }) => void
    ) => () => void
    onStreamEnd: (
      callback: (data: {
        messageId: string
        assistantId?: string
        usage?: {
          inputTokens: number
          outputTokens: number
          cachedReadTokens?: number
          cacheCreationTokens?: number
        }
        durationMs?: number
        stoppedReason?:
          | 'completed'
          | 'max_steps'
          | 'web_limit'
          | 'duplicate_loop'
          | 'total_tool_limit'
          | 'bounded_scope_complete'
        steps?: number
        maxSteps?: number
        sessionId?: string
      }) => void
    ) => () => void
    onCompressing: (
      callback: (data: {
        messageId: string
        status: 'started'
        contextLimit: number
        reserve: number
        maxOutputLimit?: number
        sessionId?: string
      }) => void
    ) => () => void
    onCompressed: (
      callback: (data: {
        messageId: string
        status: 'completed'
        estimatedTokens: number
        contextLimit: number
        sessionId?: string
      }) => void
    ) => () => void
    onToolCall: (
      callback: (data: {
        toolCallId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'executing'
        sessionId?: string
      }) => void
    ) => () => void
    onToolCallComplete: (
      callback: (data: {
        toolCallId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        messageId: string
        status: 'completed' | 'skipped' | 'failed'
        result: unknown
        durationMs: number
        resultSizeBytes: number
        sessionId?: string
      }) => void
    ) => () => void
    stop: (messageId: string) => Promise<{ success: boolean; error?: string }>
    onPermissionRequested: (
      callback: (data: {
        id: string
        agentId: string
        toolName: string
        toolCategory: 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'
        toolArgs: Record<string, unknown>
        riskLevel: 'safe' | 'caution' | 'destructive'
        description: string
      }) => void
    ) => () => void
    resolvePermission: (
      id: string,
      approved: boolean,
      alwaysAllow?: boolean
    ) => Promise<{ success: boolean; error?: string }>
    getAgents: () => Promise<
      Array<{
        id: string
        name: string
        role: string
        safety_mode: string
        permissions: string
      }>
    >
    updateSafetyMode: (
      agentId: string,
      safetyMode: 'safe' | 'approval' | 'autonomous'
    ) => Promise<{ success: boolean; error?: string }>
    onSubtasksDecomposed: (
      callback: (data: {
        messageId: string
        sessionId?: string
        subtasks: Array<{
          id: string
          title: string
          description: string
          workerType: 'coder' | 'research'
          status: 'pending' | 'executing' | 'completed' | 'failed'
        }>
      }) => void
    ) => () => void
    onSubtaskStatus: (
      callback: (data: {
        messageId: string
        sessionId?: string
        subtaskId: string
        status: 'executing' | 'completed' | 'failed'
        result?: string
      }) => void
    ) => () => void
    onSubtaskStream: (
      callback: (data: {
        messageId: string
        sessionId?: string
        subtaskId: string
        chunk: string
      }) => void
    ) => () => void
    onRateLimited: (callback: (data: AgentRateLimitedPayload) => void) => () => void
  }
  db: {
    query: <T = unknown>(sql: string, params?: unknown[]) => Promise<T[]>
  }
  settings: {
    getApiKey: (keyName?: string) => Promise<string | null>
    setApiKey: (key: string, keyName?: string) => Promise<void>
    testApiKey: (
      provider: string,
      key: string,
      customBaseUrl?: string,
      customModels?: Array<{ modelId: string }>
    ) => Promise<{ success: boolean; message: string }>
    getSetting: (key: string) => Promise<string | null>
    setSetting: (key: string, value: string) => Promise<{ success: boolean }>
  }
  models: {
    list: () => Promise<{ success: boolean; models: GeminiModel[] }>
  }
  token: {
    getSessionBaseSize: (params: { sessionId: string; model: string }) => Promise<{
      success: boolean
      baseTokens: number
      contextLimit: number
      budget: number
      autoCompactTriggerBudget: number
      autoCompactTargetBudget: number
      manualCompactTargetBudget: number
      reserve: number
    }>
    estimate: (text: string) => Promise<{ success: boolean; tokens: number }>
  }
  tokenUsage: {
    getSummary: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: {
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
        sessionCount: number
        projectCount: number
      }
      error?: string
    }>
    getByProject: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        projectId: string
        projectName: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getBySession: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      limit?: number
    }) => Promise<{
      success: boolean
      data?: Array<{
        sessionId: string
        sessionTitle: string
        projectId: string
        projectName: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
        lastUsedAt: string
      }>
      error?: string
    }>
    getDailyUsage: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      granularity?: 'hour' | 'day' | 'week' | 'month'
    }) => Promise<{
      success: boolean
      data?: Array<{
        date: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByModel: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        modelId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByProvider: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByModelProvider: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        modelId: string
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getDailyByModel: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      granularity?: 'hour' | 'day' | 'week' | 'month'
    }) => Promise<{
      success: boolean
      data?: Array<{
        date: string
        modelId: string
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
      }>
      error?: string
    }>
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
    svgToPng: (
      svgString: string,
      width: number,
      height: number
    ) => Promise<{ success: boolean; dataUrl?: string; error?: string }>
  }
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
  chatSession: {
    list: (projectId: string) => Promise<
      Array<{
        id: string
        project_id: string
        title: string
        is_archived: number
        created_at: string
        updated_at: string
        archived_at?: string | null
        selected_model?: string | null
      }>
    >
    create: (params: {
      projectId: string
      title?: string
      selectedModel?: string | null
    }) => Promise<{
      id: string
      project_id: string
      title: string
      is_archived: number
      created_at: string
      updated_at: string
      selected_model?: string | null
    }>
    delete: (id: string) => Promise<{ success: boolean }>
    rename: (id: string, title: string) => Promise<{ success: boolean }>
    updateModel: (id: string, model: string | null) => Promise<{ success: boolean }>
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
      status: 'executing' | 'completed' | 'skipped' | 'failed'
      durationMs?: number
      resultSizeBytes?: number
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
    listBySession: (params: { sessionId: string }) => Promise<
      Record<
        string,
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
          duration_ms?: number | null
          result_size_bytes?: number | null
        }>
      >
    >
  }
  customModel: {
    add: (params: {
      modelId: string
      displayName: string
      host?: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => Promise<{ success: boolean; model: unknown }>
    update: (params: {
      modelId: string
      displayName: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => Promise<{ success: boolean }>
    remove: (modelId: string) => Promise<{ success: boolean }>
    list: () => Promise<{ success: boolean; models: unknown[] }>
  }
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
    }) => Promise<{
      success: boolean
      provider: { id: string; name: string; base_url: string; created_at: string }
    }>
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
    }) => Promise<{
      success: boolean
      provider: { id: string; name: string; base_url: string; created_at: string } | null
    }>
    remove: (id: string) => Promise<{ success: boolean }>
    list: () => Promise<{
      success: boolean
      providers: Array<{ id: string; name: string; base_url: string; created_at: string }>
    }>
  }
  workspace: {
    listFiles: (params: { projectPath: string; maxDepth?: number; limit?: number }) => Promise<{
      success: boolean
      items: Array<{ name: string; relativePath: string; type: 'file' | 'directory' }>
      error?: string
    }>
    listEditors: () => Promise<{
      success: boolean
      editors: Array<{ id: string; label: string; cli: string }>
      defaultEditorId: string | null
      error?: string
    }>
    openFile: (params: {
      projectPath: string
      relativePath: string
      line?: number
      editorId?: string
    }) => Promise<{
      success: boolean
      method?: string
      editorId?: string
      error?: string
    }>
  }
  git: {
    changes: (params: { projectPath: string }) => Promise<{
      branch: string | null
      changes: Array<{
        path: string
        kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'
        staged: boolean
        codes: string
        insertions: number
        deletions: number
      }>
      count: number
      totalInsertions: number
      totalDeletions: number
      error?: string
    }>
    fileDiff: (params: {
      projectPath: string
      path: string
      kind: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict' | 'other'
      codes?: string
      staged?: boolean
    }) => Promise<{
      diff: string
      truncated?: boolean
      error?: string
    }>
  }
  mcp: {
    listServers: () => Promise<{
      success: boolean
      servers: Array<{
        id: string
        name: string
        description?: string
        enabled: boolean
        transport: 'http' | 'stdio' | 'sse' | 'internal'
        url?: string
        command?: string
        args?: string[]
        cwd?: string
        headers?: Record<string, string>
        env?: Record<string, string>
        allowedTools?: string[]
        disabledTools?: string[]
        timeoutMs: number
        sortOrder: number
        isBuiltin: boolean
        createdAt: string
        updatedAt: string
        status: {
          serverId: string
          state: 'idle' | 'connecting' | 'connected' | 'error'
          connected: boolean
          lastError: string | null
          toolCount: number | null
          lastCheckedAt: string | null
        } | null
      }>
      error?: string
    }>
    getServer: (id: string) => Promise<{ success: boolean; server?: unknown; error?: string }>
    addServer: (params: {
      id: string
      name: string
      description?: string
      transport: 'http' | 'stdio' | 'sse' | 'internal'
      url?: string
      command?: string
      args?: string[]
      cwd?: string
      headers?: Record<string, string>
      env?: Record<string, string>
      allowedTools?: string[]
      disabledTools?: string[]
      timeoutMs?: number
    }) => Promise<{ success: boolean; server?: unknown; error?: string }>
    updateServer: (params: {
      id: string
      name?: string
      description?: string
      transport?: 'http' | 'stdio' | 'sse' | 'internal'
      url?: string
      command?: string
      args?: string[]
      cwd?: string
      headers?: Record<string, string>
      env?: Record<string, string>
      allowedTools?: string[]
      disabledTools?: string[]
      timeoutMs?: number
    }) => Promise<{ success: boolean; server?: unknown; error?: string }>
    removeServer: (id: string) => Promise<{ success: boolean; error?: string }>
    setEnabled: (id: string, enabled: boolean) => Promise<{ success: boolean; error?: string }>
    testConnection: (id: string) => Promise<{
      success: boolean
      status: {
        serverId: string
        state: 'idle' | 'connecting' | 'connected' | 'error'
        connected: boolean
        lastError: string | null
        toolCount: number | null
        lastCheckedAt: string | null
      }
      tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    discoverTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    getStatus: (id: string) => Promise<{
      serverId: string
      state: 'idle' | 'connecting' | 'connected' | 'error'
      connected: boolean
      lastError: string | null
      toolCount: number | null
      lastCheckedAt: string | null
    }>
    getAllStatuses: () => Promise<
      Array<{
        serverId: string
        state: 'idle' | 'connecting' | 'connected' | 'error'
        connected: boolean
        lastError: string | null
        toolCount: number | null
        lastCheckedAt: string | null
      }>
    >
    getCachedTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    refreshTools: (id: string) => Promise<{
      success: boolean
      tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>
      error?: string
    }>
    getLogs: (
      serverId: string,
      limit?: number
    ) => Promise<{
      success: boolean
      logs: Array<{
        id: string
        serverId: string
        level: 'info' | 'warn' | 'error'
        message: string
        metadata?: Record<string, unknown>
        createdAt: string
      }>
      error?: string
    }>
    clearLogs: (serverId: string) => Promise<{ success: boolean; cleared?: number; error?: string }>
    updateDisabledTools: (
      id: string,
      disabledTools: string[]
    ) => Promise<{
      success: boolean
      error?: string
    }>
    getApiKeyStatus: (serverId: string) => Promise<{
      success: boolean
      configured: boolean
      masked: string | null
      error?: string
    }>
    setApiKey: (
      serverId: string,
      apiKey: string
    ) => Promise<{
      success: boolean
      configured: boolean
      masked: string | null
      error?: string
    }>
    listRecipes: () => Promise<{
      success: boolean
      recipes: Array<{
        id: string
        serverId: string
        name: string
        description: string
        transport: 'http' | 'stdio' | 'sse' | 'internal'
        requiresApiKey: boolean
        preferredTools: string[]
        disabledToolsByDefault: string[]
        alreadyInstalled: boolean
        apiKeyConfigured: boolean
        enabled: boolean
      }>
      error?: string
    }>
    setupFromRecipe: (params: { recipeId: string; apiKey: string; force?: boolean }) => Promise<{
      success: boolean
      recipe: string
      serverId: string
      created: boolean
      updated: boolean
      corrections: string[]
      testConnection?: {
        success: boolean
        status: {
          serverId: string
          state: 'idle' | 'connecting' | 'connected' | 'error'
          connected: boolean
          lastError: string | null
          toolCount: number | null
          lastCheckedAt: string | null
        }
        tools?: Array<{ name: string; description?: string }>
        error?: string
      }
      toolsDiscovered: number
      disabledTools: string[]
      preferredTools: string[]
      error?: string
    }>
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
