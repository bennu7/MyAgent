import type { Message } from '../providers/types'
import type { WebExecutionBudget } from './web-budget'
import type { ReasoningDisplayPart } from '../providers/reasoning-utils'

/**
 * Defines the shared execution context for an AgentRuntime execution run.
 *
 * Wraps all configuration, provider/model settings, session details, and
 * mutable loop state into a single cohesive object to adhere to the
 * Parameter Object Rule.
 */
export interface AgentExecutionContext {
  /** The Electron IPC event to send streaming responses back to the renderer. */
  event: any
  /** Unique ID of the agent configuration. */
  agentId: string
  /** The initial user prompt. */
  prompt: string
  /** The selected LLM model name. */
  selectedModel: string
  /** The optional SQLite ID of the current project. */
  projectId?: string
  /** The unique message ID of the assistant's response. */
  messageId: string
  /** The optional session ID of the conversation thread. */
  sessionId?: string
  /** The maximum number of agent steps allowed. */
  maxSteps: number
  /** The project-aware system prompt generated for this run. */
  systemPrompt: string
  /** The absolute path of the project. */
  projectPath: string
  /** Whether the agent should use English prompts for system/safety messages. */
  useEnglishPrompt: boolean
  /** The provider ID (e.g. 'gemini', 'agentrouter'). */
  providerId: string

  // Mutable loop state:
  /** Current step index. */
  steps: number
  /** The reason why the agent stopped executing. */
  stoppedReason: 'completed' | 'max_steps' | 'web_limit' | 'duplicate_loop'
  /** The final assembled markdown text response. */
  fullResponse: string
  /** The active search and fetch budget trackers for web tools. */
  webBudget: WebExecutionBudget
  /** Array of executed tool calls used for cross-step loop detection. */
  executedToolCalls: Array<{ name: string; args: string }>
  /** Cumulative count of duplicate tool calls detected across the whole run. */
  duplicateToolCallCount: number
  /** Results of all executed tools collected for building synthesis fallback. */
  lastToolResultsForFallback: Array<{ name: string; result: Record<string, unknown> }>
  /** Number of searchCode and readFile operations executed in this run. */
  searchToolCount: number
  /** Adaptive maximum allowed searchCode and readFile operations. */
  maxSearchQuota: number
  /** The accumulated reasoning display blocks. */
  reasoningParts: ReasoningDisplayPart[]
  /** Number of characters of reasoning emitted so far. */
  reasoningChars: number
  /** Monotonically increasing counter for reasoning display IDs. */
  reasoningSequence: number
  /** Total token usage accumulated across all provider calls. */
  totalUsage: { inputTokens: number; outputTokens: number }
  /** The accumulated list of message history for the active LLM context. */
  messages: Message[]
}
