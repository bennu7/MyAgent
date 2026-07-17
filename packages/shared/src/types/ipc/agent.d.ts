import type { AgentRateLimitedPayload } from './shared'

export interface AgentIpc {
  agent: {
    execute: (
      agentId: string,
      prompt: string,
      model?: string,
      options?: {
        projectId?: string
        messageId?: string
        sessionId?: string
        /** Bound terminal PTY for this run (Phase 13 session binding). */
        terminalSessionId?: string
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
}
