import type { TaskType } from '../runtime/model-routing'
import type { ToolDefinition } from '../../providers/types'

const WRITE_TOOL_NAMES = new Set([
  'createFile',
  'createFiles',
  'createFolder',
  'createFolders',
  'editFile',
  'patchFile'
])

export interface CapabilityPreflightResult {
  allowed: boolean
  reason?: string
  availableWriteTools: string[]
}

/**
 * Distinguishes prompts that only require analysis/synthesis from prompts that
 * must mutate the workspace before the run can be considered successful.
 */
export function requiresWorkspaceMutation(taskType: TaskType): boolean {
  return (
    taskType === 'targeted_edit' ||
    taskType === 'large_refactor' ||
    taskType === 'greenfield_scaffold'
  )
}

/**
 * Ensures action-oriented tasks have at least one real write capability before
 * the model can spend its budget inspecting files it will never be able to edit.
 */
export function evaluateCapabilityPreflight({
  taskType,
  tools
}: {
  taskType: TaskType
  tools: ToolDefinition[]
}): CapabilityPreflightResult {
  const availableWriteTools = tools
    .map((tool) => tool.name)
    .filter((name) => WRITE_TOOL_NAMES.has(name))
  const requiresWrite = requiresWorkspaceMutation(taskType)

  if (requiresWrite && availableWriteTools.length === 0) {
    return {
      allowed: false,
      reason:
        'This task requires source changes, but the active agent has no createFile/createFiles, editFile, or patchFile capability.',
      availableWriteTools
    }
  }

  return { allowed: true, availableWriteTools }
}
