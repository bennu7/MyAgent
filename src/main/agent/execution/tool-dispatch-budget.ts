import { MAX_TOTAL_TOOL_CALLS_BY_TASK } from '../runtime'
import {
  evaluateToolCall,
  logGovernorMetrics,
  recordGovernorDecision,
  recordGovernorPerStepDropped
} from '../governor'
import { normalizePathValue, normalizeToolArgsForDedup } from '../runtime'
import { isWebToolName, normalizeWebBudgetQuery, normalizeWebBudgetUrl } from '../budget'

import type { AgentExecutionContext } from '../runtime'
import type { ToolCall } from '../../providers/types'
import { compressArgsForDB } from './tool-dispatch-persist'
import {
  DEDUP_EXEMPT_TOOLS,
  MAX_TOOL_CALLS_PER_STEP,
  MAX_TOOL_CALLS_PER_STEP_QUOTA_DISABLED,
  SEARCH_READ_TOOL_NAMES
} from './tool-dispatch-constants'
import type {
  PreBlockedToolState,
  ToolDispatchMutableState,
  ToolDispatchResult
} from './tool-dispatch-types'

export interface CheckCumulativeToolLimitInput {
  context: AgentExecutionContext
  currentToolCalls: ToolCall[]
}

/**
 * Returns an early ToolDispatchResult when the run has already exhausted its cumulative tool budget.
 */
export function checkCumulativeToolLimit({
  context,
  currentToolCalls
}: CheckCumulativeToolLimitInput): ToolDispatchResult | null {
  const maxTotalCalls = context.disableQuotaLimits
    ? 9999
    : MAX_TOTAL_TOOL_CALLS_BY_TASK[context.toolGovernor.taskType] || 12

  if (context.executedToolCalls.length < maxTotalCalls) {
    return null
  }

  console.warn(
    `Cumulative tool call limit reached: ${context.executedToolCalls.length}/${maxTotalCalls}. Forcing synthesis.`
  )

  for (let i = 0; i < currentToolCalls.length; i++) {
    recordGovernorDecision(context.toolGovernor, {
      action: 'force_synthesis',
      reason: 'total_tool_limit',
      result: { skipped: true }
    })
  }

  logGovernorMetrics(context)

  const warning = `Total tool call limit reached (${maxTotalCalls} calls). Stop making tool calls and synthesize your final answer from existing findings.`

  return {
    toolResults: currentToolCalls.map((tc) => ({
      callId: tc.id,
      name: tc.name,
      result: { warning, skipped: true }
    })),
    toolCallsToSave: context.projectId
      ? currentToolCalls.map((tc) => ({
          id: tc.id,
          projectId: context.projectId,
          agentId: context.agentId,
          step: context.steps + 1,
          toolName: tc.name,
          toolArgs: compressArgsForDB(tc.name, tc.args as Record<string, unknown>),
          toolResult: { warning, skipped: true },
          status: 'skipped',
          durationMs: 0,
          resultSizeBytes: 0,
          agentTier: context.agentTier,
          parentRunId: context.parentRunId
        }))
      : [],
    forceWebSynthesis: false,
    forcedSynthesisByWebResearch: false,
    forceFinalSynthesis: true,
    forcedFinalSynthesisReason: 'total_tool_limit'
  }
}

export interface ResolveMaxToolCallsPerStepInput {
  disableQuotaLimits?: boolean
}

/**
 * Resolves the per-step tool call cap for the active run settings.
 */
export function resolveMaxToolCallsPerStep({
  disableQuotaLimits = false
}: ResolveMaxToolCallsPerStepInput): number {
  return disableQuotaLimits ? MAX_TOOL_CALLS_PER_STEP_QUOTA_DISABLED : MAX_TOOL_CALLS_PER_STEP
}

/**
 * Caps the number of tool calls processed in a single model response step.
 */
export function capToolCallsPerStep(
  toolCalls: ToolCall[],
  context: ResolveMaxToolCallsPerStepInput
): ToolCall[] {
  const maxPerStep = resolveMaxToolCallsPerStep(context)
  if (toolCalls.length <= maxPerStep) {
    return toolCalls
  }

  console.warn(
    `Tool call limit exceeded: model requested ${toolCalls.length} calls, capping to ${maxPerStep}`
  )
  return toolCalls.slice(0, maxPerStep)
}

export interface PreComputeParallelBlockedStateInput {
  context: AgentExecutionContext
  parallelizable: Array<{ tc: ToolCall; index: number }>
  handledWebResearchInRound: { value: boolean }
}

/**
 * Pre-computes dedup, web budget, and quota state before parallel execution
 * to eliminate TOCTOU races on shared Sets/counters.
 */
export function preComputeParallelBlockedState({
  context,
  parallelizable,
  handledWebResearchInRound
}: PreComputeParallelBlockedStateInput): Map<string, PreBlockedToolState> {
  const preBlockedMap = new Map<string, PreBlockedToolState>()

  for (const { tc } of parallelizable) {
    const isDedupExempt = DEDUP_EXEMPT_TOOLS.has(tc.name)
    let isDuplicate = false
    let argsString = ''
    let webBlocked = false
    let quotaBlocked = false

    if (!isDedupExempt) {
      argsString = normalizeToolArgsForDedup(tc.name, tc.args)
      isDuplicate = context.executedToolCalls.some(
        (past) => past.name === tc.name && past.args === argsString
      )
      if (!isDuplicate) {
        context.executedToolCalls.push({ name: tc.name, args: argsString })
      }
    }

    const governorDecision = evaluateToolCall({
      toolCall: tc,
      context,
      canonicalArgs: argsString,
      isDuplicate
    })
    recordGovernorDecision(context.toolGovernor, governorDecision)
    const governorBlocked = governorDecision.action !== 'allow'

    if (governorBlocked) {
      context.executedToolCalls = context.executedToolCalls.filter(
        (past) => !(past.name === tc.name && past.args === argsString)
      )
    } else if (tc.name === 'readFileLines') {
      const tcArgs = tc.args as Record<string, unknown>
      const targetPath = normalizePathValue(String(tcArgs.path || ''))
      const startLine = Number(tcArgs.startLine || 1)
      const endLine = Number(tcArgs.endLine || startLine)
      context.readRangeHistory.push({
        path: targetPath,
        startLine,
        endLine,
        step: context.steps + 1
      })
    }

    if (
      !isDuplicate &&
      !governorBlocked &&
      (SEARCH_READ_TOOL_NAMES as readonly string[]).includes(tc.name)
    ) {
      context.searchToolCount++
      if (context.searchToolCount > context.maxSearchQuota && !context.disableQuotaLimits) {
        quotaBlocked = true
      }
    }

    if (!isDuplicate && !governorBlocked && isWebToolName(tc.name)) {
      if (tc.name === 'webResearch' && handledWebResearchInRound.value) {
        webBlocked = true
      }
      if (!webBlocked && tc.name === 'webResearch') {
        const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
        if (normalizedQuery && context.webBudget.seenQueries.has(normalizedQuery)) {
          webBlocked = true
        } else if (normalizedQuery) {
          context.webBudget.seenQueries.add(normalizedQuery)
        }
        if (!webBlocked) {
          handledWebResearchInRound.value = true
        }
      }
      if (!webBlocked && tc.name === 'webFetch') {
        const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
        if (normalizedUrl && context.webBudget.seenUrls.has(normalizedUrl)) {
          webBlocked = true
        } else if (normalizedUrl) {
          context.webBudget.seenUrls.add(normalizedUrl)
        }
      }
    }

    preBlockedMap.set(tc.id, {
      isDuplicate,
      argsString,
      webBlocked,
      quotaBlocked,
      governorDecision
    })
  }

  return preBlockedMap
}

export interface AppendPerStepDroppedWarningsInput {
  context: AgentExecutionContext
  currentToolCalls: ToolCall[]
  mutableState: ToolDispatchMutableState
}

/**
 * Adds warning results for tool calls dropped by the per-step cap.
 */
export function appendPerStepDroppedWarnings({
  context,
  currentToolCalls,
  mutableState
}: AppendPerStepDroppedWarningsInput): void {
  const maxPerStep = resolveMaxToolCallsPerStep(context)
  if (currentToolCalls.length <= maxPerStep) {
    return
  }

  recordGovernorPerStepDropped(context.toolGovernor, currentToolCalls.length - maxPerStep)

  for (let i = maxPerStep; i < currentToolCalls.length; i++) {
    const tc = currentToolCalls[i]
    recordGovernorDecision(context.toolGovernor, {
      action: 'skip_redundant',
      reason: 'per_step_tool_limit',
      result: { skipped: true }
    })
    mutableState.toolResults.push({
      callId: tc.id,
      name: tc.name,
      result: {
        warning: `Tool call limit per step reached (${maxPerStep}). "${tc.name}" was not executed. Consolidate your remaining work into fewer tool calls — batch related reads together and stop after the edit is done.`,
        skipped: true
      }
    })
  }
}
