import type { Message } from '../../providers/types'
import type { WebExecutionBudget } from '../budget'
import type { ReasoningDisplayPart } from '../../providers/reasoning-utils'
import type { SearchRecord } from '../governor'
import type { ToolGovernorState } from '../governor'
import type { TargetCoverageEntry } from '../governor'
import type { RawResultStore } from '../compaction/raw-result-store'

/**
 * Interface for emitting agent execution events.
 * Bypasses direct Electron IPC dependency for unit testing and headless workers.
 */
export interface AgentEventEmitter {
  emit(channel: string, payload: any): void
}

/**
 * Implementation of AgentEventEmitter that wraps the Electron IPC event.
 */
export class ElectronAgentEventEmitter implements AgentEventEmitter {
  constructor(private event: any) {}

  emit(channel: string, payload: any): void {
    if (this.event && this.event.sender && typeof this.event.sender.send === 'function') {
      this.event.sender.send(channel, payload)
    } else {
      console.warn(
        `[ElectronAgentEventEmitter] event.sender.send is not available for channel "${channel}"`
      )
    }
  }
}

/**
 * Defines the shared execution context for an AgentRuntime execution run.
 *
 * Wraps all configuration, provider/model settings, session details, and
 * mutable loop state into a single cohesive object to adhere to the
 * Parameter Object Rule.
 */
export interface AgentExecutionContext {
  /** The event emitter to send streaming responses back to the renderer. */
  event: AgentEventEmitter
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
  /**
   * Bound terminal PTY session for this chat (Phase 13).
   * Terminal tools prefer this when the model omits sessionId.
   */
  boundTerminalSessionId?: string
  /** The maximum number of agent steps allowed. */
  maxSteps: number
  /** The project-aware system prompt generated for this run. */
  systemPrompt: string
  /** The absolute path of the project. */
  projectPath: string
  /** Project-relative subdirectory that scopes filesystem paths for this turn. */
  focusedRoot?: string
  /** Whether the agent should use English prompts for system/safety messages. */
  useEnglishPrompt: boolean
  /** The provider ID (e.g. 'gemini', 'agentrouter'). */
  providerId: string
  /** The parent run ID if this context belongs to a worker. */
  parentRunId?: string
  /** The tier of the model used in this run. */
  agentTier?: string
  /** Flag indicating if this is a worker execution run. */
  isWorker?: boolean

  // Mutable loop state:
  /** Current step index. */
  steps: number
  /** The reason why the agent stopped executing. */
  stoppedReason:
    | 'completed'
    | 'max_steps'
    | 'web_limit'
    | 'duplicate_loop'
    | 'total_tool_limit'
    | 'bounded_scope_complete'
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
  totalUsage: {
    inputTokens: number
    outputTokens: number
    cachedReadTokens: number
    cacheCreationTokens: number
  }
  /** The accumulated list of message history for the active LLM context. */
  messages: Message[]
  /** History of read line ranges for readFileLines tool redundancy checks. */
  readRangeHistory: Array<{ path: string; startLine: number; endLine: number; step: number }>
  /** Paths whose complete contents were already returned by readFile. */
  fullReadHistory: Set<string>
  /** History of successful file write operations to block redundant verification reads. */
  writeHistory: Array<{ path: string; toolName: string; success: boolean; step: number }>
  /** Targets located by grepFile (normalized pattern -> match coordinates). */
  locatedTargets: Map<string, Array<{ path: string; line: number; step: number }>>
  /** Successful recursive searches including their scope and requested output intent. */
  searchHistory: SearchRecord[]
  /** Run-local tool governance decisions, progress markers, and efficiency metrics. */
  toolGovernor: ToolGovernorState
  /** Ledger tracking discovered targets through inspection, modification, and verification. */
  targetCoverage: TargetCoverageEntry[]
  /** Tool names exposed to the model for the active run after dynamic filtering. */
  availableToolNames?: Set<string>
  /** In-memory store for raw tool results, used by the compaction layer (Phase 3C-A). */
  rawResults: RawResultStore
  /** Whether the user has disabled search/read and total tool call limits. */
  disableQuotaLimits?: boolean
  /** Active checkpoint consumed for this run and closed only after successful completion. */
  resumedCheckpointId?: string
  /** Stable fingerprints of tool calls already completed by a resumed checkpoint. */
  resumedExecutedToolFingerprints?: Set<string>
}
