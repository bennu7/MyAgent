import {
  recordGovernorRequests,
  logGovernorMetrics,
  resolveToolCallFocusedPaths
} from '../governor'
import type { AgentExecutionContext } from '../runtime'
import type { ToolCall } from '../../providers/types'
import { translateTerminalGitToolCall, getAvailableToolNames } from './terminal-command-translator'
import {
  appendPerStepDroppedWarnings,
  capToolCallsPerStep,
  checkCumulativeToolLimit
} from './tool-dispatch-budget'
import { loadAgentPermissions } from './tool-dispatch-permissions'
import { saveRunningToolCalls } from './tool-dispatch-persist'
import { executePartitionedToolCalls } from './tool-dispatch-partition'
import type { ToolDispatchMutableState, ToolDispatchResult } from './tool-dispatch-types'

export type { ForcedFinalSynthesisReason } from './tool-dispatch-types'
export { canRunToolCallInParallel } from './tool-dispatch-partition'
export { compressArgsForDB } from './tool-dispatch-persist'

/**
 * Dispatches and executes a set of tool calls for a single agentic loop step.
 *
 * Implements security checks, cross-step duplicate detection, search quotas,
 * terminal approval flows, and web tool execution tracking. Mutates context state
 * accordingly.
 */
export async function dispatchToolCalls(
  context: AgentExecutionContext,
  currentToolCalls: ToolCall[]
): Promise<ToolDispatchResult> {
  const availableToolNames = getAvailableToolNames(context)

  currentToolCalls = currentToolCalls.map((toolCall) =>
    resolveToolCallFocusedPaths({
      toolCall,
      focusedRoot: context.focusedRoot,
      projectRoot: context.projectPath
    })
  )

  currentToolCalls = currentToolCalls.map((toolCall) => {
    if (toolCall.name !== 'terminal_exec') {
      return toolCall
    }

    const command = String((toolCall.args as Record<string, unknown>).command ?? '')
    const translated = translateTerminalGitToolCall({
      command,
      toolCallId: toolCall.id,
      availableToolNames
    })

    if (translated.toolCall) {
      console.log(
        `[NATIVE_GIT_TRANSLATION] ${command} -> ${translated.toolCall.name} ${JSON.stringify(translated.toolCall.args)}`
      )
      return translated.toolCall
    }

    return toolCall
  })

  recordGovernorRequests(context.toolGovernor, currentToolCalls.length)

  const db = (await import('../../db')).default
  saveRunningToolCalls({ db, context, toolCalls: currentToolCalls })

  const totalLimitResult = checkCumulativeToolLimit({ context, currentToolCalls })
  if (totalLimitResult) {
    return totalLimitResult
  }

  const effectiveToolCalls = capToolCallsPerStep(currentToolCalls, context)

  const mutableState: ToolDispatchMutableState = {
    forceWebSynthesis: false,
    forcedSynthesisByWebResearch: false,
    forceFinalSynthesis: false,
    forcedFinalSynthesisReason: undefined,
    handledWebResearchInRound: { value: false },
    toolResults: [],
    toolCallsToSave: []
  }

  const { safetyMode, permissions } = loadAgentPermissions(db, context.agentId)

  await executePartitionedToolCalls({
    context,
    effectiveToolCalls,
    db,
    permissions,
    safetyMode,
    mutableState
  })

  appendPerStepDroppedWarnings({ context, currentToolCalls, mutableState })
  logGovernorMetrics(context)

  return {
    toolResults: mutableState.toolResults,
    toolCallsToSave: mutableState.toolCallsToSave,
    forceWebSynthesis: mutableState.forceWebSynthesis,
    forcedSynthesisByWebResearch: mutableState.forcedSynthesisByWebResearch,
    forceFinalSynthesis: mutableState.forceFinalSynthesis,
    forcedFinalSynthesisReason: mutableState.forcedFinalSynthesisReason
  }
}
