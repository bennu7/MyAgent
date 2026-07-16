import type Database from 'better-sqlite3'
import type { ToolGovernorDecision } from '../governor'

export type ToolDispatchDatabase = Database.Database

export type ForcedFinalSynthesisReason =
  'duplicate_loop' | 'total_tool_limit' | 'bounded_scope_complete'

export interface AgentPermissions {
  terminal: boolean
  write: boolean
  delete: boolean
  web?: boolean
  mcp?: boolean
}

export interface PreBlockedToolState {
  isDuplicate: boolean
  argsString: string
  webBlocked: boolean
  quotaBlocked: boolean
  governorDecision: ToolGovernorDecision
}

export interface ToolDispatchResult {
  toolResults: any[]
  toolCallsToSave: any[]
  forceWebSynthesis: boolean
  forcedSynthesisByWebResearch: boolean
  forceFinalSynthesis: boolean
  forcedFinalSynthesisReason?: ForcedFinalSynthesisReason
}

/**
 * Mutable per-dispatch state shared across parallel and sequential tool execution.
 * Passed by reference so executeSingleToolCall can update synthesis flags and result arrays.
 */
export interface ToolDispatchMutableState {
  forceWebSynthesis: boolean
  forcedSynthesisByWebResearch: boolean
  forceFinalSynthesis: boolean
  forcedFinalSynthesisReason?: ForcedFinalSynthesisReason
  handledWebResearchInRound: { value: boolean }
  toolResults: any[]
  toolCallsToSave: any[]
}
