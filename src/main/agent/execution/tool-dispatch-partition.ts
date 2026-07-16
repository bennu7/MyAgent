import { getToolCategory } from '../../tools/tool-categories'
import { isExternalToolName } from '../budget'
import type { AgentExecutionContext } from '../runtime'
import type { ToolCall } from '../../providers/types'
import { preComputeParallelBlockedState } from './tool-dispatch-budget'
import {
  LOCAL_MUTATION_TOOL_NAMES,
  MAX_CONCURRENT_READ,
  MAX_CONCURRENT_WEB
} from './tool-dispatch-constants'
import type {
  AgentPermissions,
  ToolDispatchDatabase,
  ToolDispatchMutableState
} from './tool-dispatch-types'
import { executeSingleToolCall } from './tool-executor'

/**
 * Runs async task factories in chunks of `limit` at a time using Promise.allSettled.
 * Preserves result order and isolates per-task errors.
 */
export async function runConcurrentCapped<T>(
  tasks: Array<() => Promise<T>>,
  limit: number
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = []
  for (let i = 0; i < tasks.length; i += limit) {
    const chunk = tasks.slice(i, i + limit).map((fn) => fn())
    results.push(...(await Promise.allSettled(chunk)))
  }
  return results
}

/**
 * Returns whether a tool call can safely execute in the parallel read/web/MCP
 * batch. Local mutations intentionally stay sequential even when they touch
 * different files because the model may emit dependent operations in one step
 * (for example createFolder -> createFile -> patchFile).
 */
export function canRunToolCallInParallel(toolName: string): boolean {
  if (LOCAL_MUTATION_TOOL_NAMES.has(toolName)) return false
  if (toolName === 'terminal_read_output' || toolName === 'terminal_read_session_history') {
    return false
  }
  const category = getToolCategory(toolName)
  return ['read', 'web', 'mcp'].includes(category)
}

export interface PartitionToolCallsResult {
  parallelizable: Array<{ tc: ToolCall; index: number }>
  sequential: ToolCall[]
}

export function partitionToolCalls(toolCalls: ToolCall[]): PartitionToolCallsResult {
  const parallelizable: Array<{ tc: ToolCall; index: number }> = []
  const sequential: ToolCall[] = []

  for (let i = 0; i < toolCalls.length; i++) {
    const tc = toolCalls[i]
    if (canRunToolCallInParallel(tc.name)) {
      parallelizable.push({ tc, index: i })
    } else {
      sequential.push(tc)
    }
  }

  return { parallelizable, sequential }
}

export interface ExecutePartitionedToolCallsInput {
  context: AgentExecutionContext
  effectiveToolCalls: ToolCall[]
  db: ToolDispatchDatabase
  permissions: AgentPermissions
  safetyMode: string
  mutableState: ToolDispatchMutableState
}

/**
 * Partitions tool calls into parallel and sequential batches, then executes both.
 */
export async function executePartitionedToolCalls({
  context,
  effectiveToolCalls,
  db,
  permissions,
  safetyMode,
  mutableState
}: ExecutePartitionedToolCallsInput): Promise<void> {
  const { parallelizable, sequential } = partitionToolCalls(effectiveToolCalls)

  if (parallelizable.length > 0) {
    const preBlockedMap = preComputeParallelBlockedState({
      context,
      parallelizable,
      handledWebResearchInRound: mutableState.handledWebResearchInRound
    })

    const webGroup = parallelizable.filter(({ tc }) => isExternalToolName(tc.name))
    const readGroup = parallelizable.filter(({ tc }) => !isExternalToolName(tc.name))

    const executeWithPreBlocked = (tc: ToolCall) =>
      executeSingleToolCall({
        context,
        toolCall: tc,
        db,
        permissions,
        safetyMode,
        preBlocked: preBlockedMap.get(tc.id),
        mutableState
      })

    const [readSettled, webSettled] = await Promise.all([
      runConcurrentCapped(
        readGroup.map(
          ({ tc }) =>
            () =>
              executeWithPreBlocked(tc)
        ),
        MAX_CONCURRENT_READ
      ),
      runConcurrentCapped(
        webGroup.map(
          ({ tc }) =>
            () =>
              executeWithPreBlocked(tc)
        ),
        MAX_CONCURRENT_WEB
      )
    ])

    for (const [idx, s] of readSettled.entries()) {
      if (s.status === 'rejected') {
        console.error(`[Parallel dispatch] Tool ${readGroup[idx].tc.name} rejected:`, s.reason)
      }
    }
    for (const [idx, s] of webSettled.entries()) {
      if (s.status === 'rejected') {
        console.error(`[Parallel dispatch] Tool ${webGroup[idx].tc.name} rejected:`, s.reason)
      }
    }
  }

  for (const tc of sequential) {
    await executeSingleToolCall({
      context,
      toolCall: tc,
      db,
      permissions,
      safetyMode,
      mutableState
    })
  }
}
