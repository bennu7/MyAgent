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
