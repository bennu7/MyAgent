import { normalizePathValue } from '../runtime/model-routing'
import { getUninspectedTargets, getArchitectureContextPriority } from './target-coverage'
import type { AgentExecutionContext } from '../runtime/context'
import type { ToolCall } from '../../providers/types'
import { skipDecision, type ToolGovernorDecision } from './tool-governor'

const ARCHITECTURE_SUPPORTING_READ_LIMIT = 5
/** Effectively unlimited supporting reads when Disable Quota/Budget Limits is on. */
const ARCHITECTURE_SUPPORTING_READ_LIMIT_QUOTA_DISABLED = 9999
const FILE_INSPECTION_TOOLS = new Set(['readFile', 'readFileLines', 'grepFile', 'getFileOutline'])

export function isArchitectureAnalysis(prompt: string): boolean {
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('arsitektur') ||
    normalized.includes('architecture') ||
    normalized.includes('struktur project') ||
    normalized.includes('project structure')
  )
}

/**
 * Controls optional architecture exploration after explicit targets are known.
 *
 * Required files always win. Supporting reads are restricted to a small set of
 * high-signal files so implementation details such as auth helpers do not crowd
 * out README, entry points, configuration, types, or core orchestrators.
 */
export function evaluateArchitectureSupportingRead({
  toolCall,
  context
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
}): ToolGovernorDecision | undefined {
  if (
    context.toolGovernor.taskType !== 'codebase_analysis' ||
    !isArchitectureAnalysis(context.prompt) ||
    !FILE_INSPECTION_TOOLS.has(toolCall.name)
  ) {
    return undefined
  }

  const path = normalizePathValue(String((toolCall.args as Record<string, unknown>).path || ''))
  if (!path) return undefined

  const existingTarget = context.targetCoverage.find((target) => target.path === path)
  if (existingTarget?.obligation === 'required') return undefined

  const focusedRoot = normalizePathValue(context.focusedRoot || '')
  if (focusedRoot && path !== focusedRoot && !path.startsWith(`${focusedRoot}/`)) {
    return undefined
  }

  // A path already deferred as low-priority cannot re-enter through a different
  // inspection tool (e.g. grepFile after a skipped readFile). Rejecting it here
  // keeps a single skip decision authoritative for the rest of the run.
  if (context.toolGovernor.skippedSupportingPaths.has(path)) {
    return skipDecision({
      reason: 'low_priority_supporting_context',
      message: context.useEnglishPrompt
        ? `Skipped low-priority architecture context "${path}". This path was already deferred — prefer README, entry points, configuration, shared types, or core orchestrators.`
        : `Konteks arsitektur berprioritas rendah "${path}" dilewati. Path ini sudah ditunda sebelumnya — prioritaskan README, entry point, konfigurasi, shared types, atau orchestrator inti.`
    })
  }

  const uninspectedRequired = getUninspectedTargets(context.targetCoverage)
  if (uninspectedRequired.length > 0) {
    return skipDecision({
      reason: 'required_targets_first',
      message: context.useEnglishPrompt
        ? `Supporting read "${path}" was deferred. Inspect the ${uninspectedRequired.length} remaining required targets first.`
        : `Pembacaan pendukung "${path}" ditunda. Inspeksi ${uninspectedRequired.length} target wajib yang tersisa terlebih dahulu.`
    })
  }

  const priority = existingTarget?.priority ?? getArchitectureContextPriority(path)
  if (priority === 'low') {
    // Remember the deferral so the same low-signal path cannot return through a
    // different inspection tool later in the run.
    context.toolGovernor.skippedSupportingPaths.add(path)
    return skipDecision({
      reason: 'low_priority_supporting_context',
      message: context.useEnglishPrompt
        ? `Skipped low-priority architecture context "${path}". Prefer README, entry points, configuration, shared types, or core orchestrators.`
        : `Konteks arsitektur berprioritas rendah "${path}" dilewati. Prioritaskan README, entry point, konfigurasi, shared types, atau orchestrator inti.`
    })
  }

  // High-signal documents (README, entry points, configuration, shared types,
  // core orchestrators) must not lose to arrival order. The numeric budget only
  // caps mid-signal `normal` files, so these always pass and never consume a slot.
  if (priority === 'high') {
    return undefined
  }

  const supportingReadLimit = context.disableQuotaLimits
    ? ARCHITECTURE_SUPPORTING_READ_LIMIT_QUOTA_DISABLED
    : ARCHITECTURE_SUPPORTING_READ_LIMIT

  if (
    !context.toolGovernor.supportingReadPaths.has(path) &&
    context.toolGovernor.supportingReadPaths.size >= supportingReadLimit
  ) {
    return skipDecision({
      reason: 'supporting_context_budget_exhausted',
      message: context.useEnglishPrompt
        ? `Supporting-context budget is complete (${ARCHITECTURE_SUPPORTING_READ_LIMIT} files). Synthesize the architecture from required targets and the supporting files already inspected.`
        : `Budget konteks pendukung sudah terpenuhi (${ARCHITECTURE_SUPPORTING_READ_LIMIT} file). Susun arsitektur dari target wajib dan file pendukung yang sudah diinspeksi.`
    })
  }

  context.toolGovernor.supportingReadPaths.add(path)
  return undefined
}
