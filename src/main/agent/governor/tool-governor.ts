import { normalizePathValue } from '../runtime/model-routing'
import {
  evaluateListFilesCoverage,
  findRedundantSearch,
  findSufficientFileSearch,
  normalizeSearchDirectory,
  normalizeSearchPattern
} from './tool-hygiene'
import { allTargetsInspectedOrResolved, getUninspectedTargets } from './target-coverage'
import { getArchitectureContextPriority } from './target-coverage'
import type { AgentExecutionContext } from '../runtime/context'
import type { ToolCall } from '../../providers/types'
import type { TaskType } from '../runtime/model-routing'
import { logToolGovernorMetrics } from '../../logger'

export type ToolGovernorAction =
  | 'allow'
  | 'skip_cached'
  | 'skip_redundant'
  | 'defer'
  | 'replace'
  | 'force_synthesis'

export type ToolProgressEvent =
  | 'target_located'
  | 'new_file_inspected'
  | 'new_range_read'
  | 'write_applied'
  | 'diagnostic_found'

export interface ToolGovernorDecision {
  action: ToolGovernorAction
  reason: string
  message?: string
  result?: Record<string, unknown>
  replacement?: ToolCall
  resultRef?: string
}

export interface ToolGovernorMetrics {
  visibleTools: number
  /**
   * Raw tool calls requested by the model across all steps, before any per-step
   * cap or governor skip is applied. Use this together with `perStepDroppedCalls`
   * to reconstruct request pressure during a DB/log audit.
   */
  requestedCalls: number
  executedCalls: number
  skippedCalls: number
  /**
   * Calls discarded purely by the per-step batch cap (`MAX_TOOL_CALLS_PER_STEP`).
   * These are not persisted to the `tool_calls` table, so the counter is the
   * only durable record of per-step overflow pressure.
   */
  perStepDroppedCalls: number
  failedCalls: number
  completedCalls: number
  rawResultBytes: number
  contextResultBytes: number
  estimatedTokensSaved: number
  cacheHits: number
  cacheMisses: number
  consecutiveCallsWithoutProgress: number
  progressEvents: Record<ToolProgressEvent, number>
  decisionsByReason: Record<string, number>
}

export interface ToolGovernorState {
  mode: 'passive'
  taskType: TaskType
  reflectionTriggered: boolean
  boundedRedundantReadCount: number
  boundedExternalReadCount: number
  metrics: ToolGovernorMetrics
  progressKeys: Set<string>
  supportingReadPaths: Set<string>
  /**
   * Paths already deferred as low-priority supporting context. Re-requesting the
   * same path through any inspection tool is rejected without re-evaluation, so a
   * model cannot bypass the skip by switching from readFile to grepFile.
   */
  skippedSupportingPaths: Set<string>
}

const WRITE_TOOL_NAMES = new Set([
  'patchFile',
  'editFile',
  'createFile',
  'createFolder',
  'createFolders',
  'createFiles'
])

export function createToolGovernorState(
  visibleTools: number,
  taskType: TaskType = 'simple_question'
): ToolGovernorState {
  return {
    mode: 'passive',
    taskType,
    reflectionTriggered: false,
    boundedRedundantReadCount: 0,
    boundedExternalReadCount: 0,
    metrics: {
      visibleTools,
      requestedCalls: 0,
      executedCalls: 0,
      skippedCalls: 0,
      perStepDroppedCalls: 0,
      failedCalls: 0,
      completedCalls: 0,
      rawResultBytes: 0,
      contextResultBytes: 0,
      estimatedTokensSaved: 0,
      cacheHits: 0,
      cacheMisses: 0,
      consecutiveCallsWithoutProgress: 0,
      progressEvents: {
        target_located: 0,
        new_file_inspected: 0,
        new_range_read: 0,
        write_applied: 0,
        diagnostic_found: 0
      },
      decisionsByReason: {}
    },
    progressKeys: new Set(),
    supportingReadPaths: new Set(),
    skippedSupportingPaths: new Set()
  }
}

const ARCHITECTURE_SUPPORTING_READ_LIMIT = 5
const FILE_INSPECTION_TOOLS = new Set(['readFile', 'readFileLines', 'grepFile', 'getFileOutline'])
const BOUNDED_READ_TOOLS = new Set(['readFile', 'readFileLines', 'grepFile'])
const BOUNDED_EXTERNAL_READ_LIMIT = 2
const BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN =
  'Prioritize active runtime logic, active assignments, consumed configuration, and submitted payload construction over comments, documentation text, disabled markup, or inactive examples when deciding behavior.'
const BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID =
  'Prioritaskan logic runtime yang aktif, assignment aktif, konfigurasi yang dikonsumsi, dan pembentukan payload yang dikirim dibanding komentar, teks dokumentasi, markup disabled, atau contoh inactive saat menentukan behavior.'

function isArchitectureAnalysis(prompt: string): boolean {
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('arsitektur') ||
    normalized.includes('architecture') ||
    normalized.includes('struktur project') ||
    normalized.includes('project structure')
  )
}

function hasEvidenceDrivenImportIntent(prompt: string): boolean {
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('import') ||
    normalized.includes('dependency') ||
    normalized.includes('dependencies') ||
    normalized.includes('dependensi') ||
    normalized.includes('service') ||
    normalized.includes('terkait') ||
    normalized.includes('related') ||
    normalized.includes('alur') ||
    normalized.includes('flow') ||
    normalized.includes('trace') ||
    normalized.includes('tracing')
  )
}

/**
 * Controls optional architecture exploration after explicit targets are known.
 *
 * Required files always win. Supporting reads are restricted to a small set of
 * high-signal files so implementation details such as auth helpers do not crowd
 * out README, entry points, configuration, types, or core orchestrators.
 */
function evaluateArchitectureSupportingRead({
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

  if (
    !context.toolGovernor.supportingReadPaths.has(path) &&
    context.toolGovernor.supportingReadPaths.size >= ARCHITECTURE_SUPPORTING_READ_LIMIT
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

function skipDecision({
  reason,
  message,
  extra
}: {
  reason: string
  message: string
  extra?: Record<string, unknown>
}): ToolGovernorDecision {
  return {
    action: 'skip_redundant',
    reason,
    message,
    result: { skipped: true, reason, message, ...extra }
  }
}

function evaluateBoundedFileAnalysisRead({
  toolCall,
  context
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
}): ToolGovernorDecision | undefined {
  if (
    context.toolGovernor.taskType !== 'bounded_file_analysis' ||
    !BOUNDED_READ_TOOLS.has(toolCall.name)
  ) {
    return undefined
  }

  const requiredTargets = context.targetCoverage.filter(
    (target) => target.obligation === 'required'
  )
  if (requiredTargets.length === 0 || !allTargetsInspectedOrResolved(context.targetCoverage)) {
    return undefined
  }

  const path = normalizePathValue(String((toolCall.args as Record<string, unknown>).path || ''))
  const target = requiredTargets.find((entry) => entry.path === path)
  if (!target) {
    if (
      hasEvidenceDrivenImportIntent(context.prompt) &&
      toolCall.name === 'readFile' &&
      context.toolGovernor.boundedExternalReadCount < BOUNDED_EXTERNAL_READ_LIMIT
    ) {
      context.toolGovernor.boundedExternalReadCount++
      return undefined
    }

    return {
      action: 'force_synthesis',
      reason: 'bounded_scope_complete_external_read',
      message: context.useEnglishPrompt
        ? `"${path}" is outside the explicit file targets. The requested files are already inspected, so synthesize from all explicit targets. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN}`
        : `"${path}" berada di luar target file eksplisit. File yang diminta sudah diinspeksi, jadi susun jawaban dari semua target eksplisit. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID}`,
      result: {
        skipped: true,
        reason: 'bounded_scope_complete_external_read',
        message: context.useEnglishPrompt
          ? `"${path}" is outside the explicit file targets. The requested files are already inspected, so synthesize from all explicit targets. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN}`
          : `"${path}" berada di luar target file eksplisit. File yang diminta sudah diinspeksi, jadi susun jawaban dari semua target eksplisit. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID}`
      }
    }
  }

  if (toolCall.name === 'grepFile') {
    const grepCount = context.executedToolCalls.filter((past) => {
      if (past.name !== 'grepFile') return false
      try {
        const pastArgs = JSON.parse(past.args) as Record<string, unknown>
        return normalizePathValue(String(pastArgs.path || '')) === path
      } catch {
        return false
      }
    }).length
    if (grepCount <= 1) {
      return undefined
    }
  }

  if (context.toolGovernor.boundedRedundantReadCount > 0) {
    return {
      action: 'force_synthesis',
      reason: 'bounded_scope_complete',
      message: context.useEnglishPrompt
        ? `All explicit file targets are already inspected and one redundant read batch has already been skipped. Stop reading and answer from all explicit targets. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN}`
        : `Semua target file eksplisit sudah diinspeksi dan satu batch read redundan sudah dilewati. Hentikan pembacaan dan jawab dari semua target eksplisit. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID}`,
      result: {
        skipped: true,
        reason: 'bounded_scope_complete',
        message: context.useEnglishPrompt
          ? `All explicit file targets are already inspected and one redundant read batch has already been skipped. Stop reading and answer from all explicit targets. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN}`
          : `Semua target file eksplisit sudah diinspeksi dan satu batch read redundan sudah dilewati. Hentikan pembacaan dan jawab dari semua target eksplisit. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID}`
      }
    }
  }

  context.toolGovernor.boundedRedundantReadCount++
  return skipDecision({
    reason: 'bounded_redundant_read',
    message: context.useEnglishPrompt
      ? `All explicit file targets have already been inspected. Use all existing target file contents and synthesize the answer. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN}`
      : `Semua target file eksplisit sudah diinspeksi. Gunakan semua konten file target yang sudah ada dan susun jawaban. ${BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID}`
  })
}

/**
 * Evaluates stable, high-confidence policies before tool execution.
 *
 * The initial governor rollout preserves existing Phase 3A enforcement. More
 * aggressive defer, replace, and force-synthesis decisions remain observational
 * until the collected metrics demonstrate a low false-positive rate.
 */
export function evaluateToolCall({
  toolCall,
  context,
  canonicalArgs,
  isDuplicate
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
  canonicalArgs: string
  isDuplicate: boolean
}): ToolGovernorDecision {
  const args = toolCall.args as Record<string, unknown>
  const isReadTool = [
    'searchCode',
    'readFile',
    'readFileLines',
    'grepFile',
    'getFileOutline',
    'getProjectTree',
    'listFiles'
  ].includes(toolCall.name)
  const isActionTask =
    context.toolGovernor.taskType === 'targeted_edit' ||
    context.toolGovernor.taskType === 'large_refactor' ||
    context.toolGovernor.taskType === 'codebase_analysis' ||
    context.toolGovernor.taskType === 'explicit_audit'
  const hasAppliedWrite = context.toolGovernor.metrics.progressEvents.write_applied > 0

  const boundedDecision = evaluateBoundedFileAnalysisRead({ toolCall, context })
  if (boundedDecision) return boundedDecision

  const supportingDecision = evaluateArchitectureSupportingRead({ toolCall, context })
  if (supportingDecision) return supportingDecision

  if (isReadTool && isActionTask && !hasAppliedWrite) {
    const requiredTargets = context.targetCoverage.filter(
      (target) => target.obligation === 'required'
    )
    const targetCount = requiredTargets.length || 1
    const reflectionThreshold = Math.max(6, Math.ceil(targetCount * 1.5))
    const reserveThreshold = Math.max(8, Math.ceil(targetCount * 2))

    const allInspected =
      requiredTargets.length > 0 && allTargetsInspectedOrResolved(context.targetCoverage)
    const hasUninspectedTargets = getUninspectedTargets(context.targetCoverage).length > 0

    if (context.searchToolCount >= reserveThreshold) {
      if (allInspected || requiredTargets.length === 0) {
        return skipDecision({
          reason: 'read_budget_reserved_for_write',
          message: context.useEnglishPrompt
            ? 'Read/search budget is reserved for implementation now. Stop inspecting and use the write tools with the information already collected.'
            : 'Budget read/search sekarang disisakan untuk implementasi. Hentikan inspeksi dan gunakan write tools dengan informasi yang sudah terkumpul.'
        })
      }
      if (hasUninspectedTargets) {
        const uninspectedList = getUninspectedTargets(context.targetCoverage)
          .map((t) => t.path)
          .join(', ')
        return skipDecision({
          reason: 'read_budget_reserved_for_write_pending_inspection',
          message: context.useEnglishPrompt
            ? `Read budget is nearly exhausted, but ${uninspectedList.length} targets have not been inspected yet: ${uninspectedList}. Prioritize inspecting remaining targets before writing.`
            : `Budget read hampir habis, tetapi ada target yang belum diinspeksi: ${uninspectedList}. Prioritaskan inspeksi target yang tersisa sebelum menulis.`
        })
      }
    }

    if (
      context.searchToolCount >= reflectionThreshold &&
      !context.toolGovernor.reflectionTriggered
    ) {
      context.toolGovernor.reflectionTriggered = true
      return {
        action: 'defer',
        reason: 'reflection_required',
        message: context.useEnglishPrompt
          ? 'Pause further reading. Summarize known files, missing information, and the exact next write action before requesting another tool.'
          : 'Tunda pembacaan tambahan. Ringkas file yang sudah diketahui, informasi yang masih kurang, dan write action berikutnya sebelum meminta tool lagi.',
        result: {
          skipped: true,
          reason: 'reflection_required',
          message: context.useEnglishPrompt
            ? 'Pause further reading. Summarize known files, missing information, and the exact next write action before requesting another tool.'
            : 'Tunda pembacaan tambahan. Ringkas file yang sudah diketahui, informasi yang masih kurang, dan write action berikutnya sebelum meminta tool lagi.'
        }
      }
    }
  }

  if (isDuplicate) {
    return skipDecision({
      reason: 'duplicate_tool_call',
      message: `Duplicate tool call skipped. "${toolCall.name}" already ran with the same arguments. Use the existing result.`
    })
  }

  if (toolCall.name === 'listFiles') {
    const directory = normalizePathValue(String(args.directory || ''))
    const purpose = String(args.purpose || '')
    const writtenChild = context.writeHistory.find(
      (write) =>
        write.success &&
        (normalizePathValue(write.path) === directory ||
          normalizePathValue(write.path).startsWith(`${directory}/`))
    )
    if (purpose === 'existence_check' && writtenChild) {
      return skipDecision({
        reason: 'write_result_sufficient',
        message: context.useEnglishPrompt
          ? `"${writtenChild.path}" was already written successfully. The write result is sufficient proof that it exists; do not list its parent directory for verification.`
          : `"${writtenChild.path}" sudah berhasil ditulis. Hasil write sudah cukup membuktikan file tersebut ada; jangan list parent directory untuk verifikasi.`
      })
    }

    const coverage = evaluateListFilesCoverage({
      directory,
      purpose,
      searchCoverageHistory: context.searchHistory
    })
    if (coverage.blocked && coverage.coverage) {
      const record = coverage.coverage
      return skipDecision({
        reason: 'covered_by_search',
        message: context.useEnglishPrompt
          ? `listFiles was skipped because searchCode already searched "${record.directory}" recursively for "${record.pattern}".`
          : `listFiles dilewati karena searchCode sudah mencari pola "${record.pattern}" secara rekursif dalam "${record.directory}".`,
        extra: {
          coveredDirectory: record.directory,
          matchedFiles: record.matchedFiles
        }
      })
    }
  }

  if (toolCall.name === 'searchCode') {
    const pattern = normalizeSearchPattern(args.pattern)
    const directory = normalizeSearchDirectory(args.directory)
    const previous = findRedundantSearch({
      directory,
      pattern,
      scopeIntent:
        args.scopeIntent === 'user_requested_repeat' ? 'user_requested_repeat' : 'primary',
      searchHistory: context.searchHistory
    })
    if (previous) {
      return skipDecision({
        reason: 'covered_by_search',
        message: context.useEnglishPrompt
          ? `"${pattern}" was already searched in "${previous.directory}". Use scopeIntent "user_requested_repeat" only when the user explicitly requested another scope.`
          : `Pencarian ini dilewati karena pola "${pattern}" sudah dicari dalam "${previous.directory}". Gunakan scopeIntent "user_requested_repeat" hanya jika user meminta scope lain secara eksplisit.`
      })
    }
  }

  if (toolCall.name === 'grepFile') {
    const pattern = normalizeSearchPattern(args.pattern)
    const targetPath = normalizePathValue(String(args.path || ''))
    const sufficient = findSufficientFileSearch({
      path: targetPath,
      pattern,
      searchHistory: context.searchHistory
    })
    if (sufficient) {
      return skipDecision({
        reason: 'search_result_sufficient',
        message: context.useEnglishPrompt
          ? `grepFile was skipped because searchCode already confirmed "${targetPath}" matches "${pattern}", and only file names were requested.`
          : `grepFile dilewati karena searchCode sudah memastikan "${targetPath}" cocok dengan pola "${pattern}", dan hasil yang diminta hanya daftar berkas.`
      })
    }

    const repeated = context.executedToolCalls.some((past) => {
      if (past.name !== 'grepFile' || past.args === canonicalArgs) return false
      try {
        const pastArgs = JSON.parse(past.args) as Record<string, unknown>
        return (
          normalizeSearchPattern(pastArgs.pattern) === pattern &&
          normalizePathValue(String(pastArgs.path || '')) === targetPath
        )
      } catch {
        return false
      }
    })
    if (repeated) {
      return skipDecision({
        reason: 'duplicate_search',
        message: context.useEnglishPrompt
          ? `grepFile already searched "${targetPath}" for this pattern.`
          : `grepFile sudah mencari pola ini dalam "${targetPath}".`
      })
    }
  }

  if (toolCall.name === 'readFileLines') {
    const path = normalizePathValue(String(args.path || ''))
    if (context.fullReadHistory.has(path)) {
      return {
        action: 'skip_cached',
        reason: 'full_file_already_read',
        message: context.useEnglishPrompt
          ? `"${path}" was already read in full. Use the existing file content instead of reading a range again.`
          : `"${path}" sudah dibaca penuh. Gunakan konten file yang sudah ada daripada membaca range lagi.`,
        result: {
          skipped: true,
          reason: 'full_file_already_read',
          cached: true,
          message: context.useEnglishPrompt
            ? `"${path}" was already read in full. Use the existing file content instead of reading a range again.`
            : `"${path}" sudah dibaca penuh. Gunakan konten file yang sudah ada daripada membaca range lagi.`
        }
      }
    }
    const startLine = Number(args.startLine || 1)
    const endLine = Number(args.endLine || startLine)
    const previous = context.readRangeHistory.find(
      (record) => record.path === path && startLine >= record.startLine && endLine <= record.endLine
    )
    if (previous) {
      return skipDecision({
        reason: 'overlapping_read',
        message: context.useEnglishPrompt
          ? `The requested range [${startLine}:${endLine}] is fully contained within a range already read in step ${previous.step} ([${previous.startLine}:${previous.endLine}]).`
          : `Rentang [${startLine}:${endLine}] sudah sepenuhnya dibaca pada langkah ${previous.step} ([${previous.startLine}:${previous.endLine}]).`
      })
    }
  }

  if (['readFile', 'readFileLines', 'grepFile'].includes(toolCall.name)) {
    const path = normalizePathValue(String(args.path || ''))
    const currentStep = context.steps + 1
    const write = context.writeHistory.find(
      (record) => record.path === path && record.success && currentStep - record.step <= 2
    )
    if (write) {
      if (toolCall.name === 'grepFile') {
        const pattern = normalizeSearchPattern(args.pattern)
        const isVerificationPattern =
          typeof pattern === 'string' &&
          /^(export|import|interface|class|function|register|const|type)\b/i.test(pattern)
        if (isVerificationPattern) {
          return { action: 'allow', reason: 'verification_allowed_after_write' }
        }
      }

      const isRereadSameFile =
        toolCall.name === 'readFile' &&
        context.fullReadHistory.has(path) &&
        context.executedToolCalls.some(
          (past) => past.name === 'readFile' && past.args.includes(path)
        )
      if (isRereadSameFile) {
        return skipDecision({
          reason: 'post_write_verification',
          message: context.useEnglishPrompt
            ? `"${path}" was already read and successfully modified in step ${write.step}. Trust the write result — re-reading the same file is redundant.`
            : `"${path}" sudah dibaca dan berhasil dimodifikasi pada langkah ${write.step}. Percayai hasil write — membaca file yang sama lagi redundan.`
        })
      }

      if (toolCall.name === 'readFileLines') {
        const startLine = Number(args.startLine || 1)
        const endLine = Number(args.endLine || startLine)
        const fullReadAfterWrite = context.readRangeHistory.find(
          (record) =>
            record.path === path &&
            startLine >= record.startLine &&
            endLine <= record.endLine &&
            record.step > write.step
        )
        if (fullReadAfterWrite) {
          return skipDecision({
            reason: 'post_write_verification',
            message: context.useEnglishPrompt
              ? `The range [${startLine}:${endLine}] of "${path}" was already read after the modification in step ${write.step}. Trust the write result.`
              : `Rentang [${startLine}:${endLine}] dari "${path}" sudah dibaca setelah modifikasi pada langkah ${write.step}. Percayai hasil write.`
          })
        }
      }

      return skipDecision({
        reason: 'post_write_verification',
        message: context.useEnglishPrompt
          ? `"${path}" was successfully modified in step ${write.step}. Trust the write result.`
          : `"${path}" telah berhasil dimodifikasi pada langkah ${write.step}. Percayai hasil write.`
      })
    }
  }

  return { action: 'allow', reason: 'policy_allow' }
}

export function recordGovernorRequests(state: ToolGovernorState, requested: number): void {
  state.metrics.requestedCalls += requested
}

/**
 * Records calls dropped by the per-step batch cap.
 *
 * These calls never reach the governor's per-call decision path and are not
 * persisted to the `tool_calls` table, so the metric is incremented directly to
 * keep raw request pressure auditable from the metrics snapshot.
 */
export function recordGovernorPerStepDropped(state: ToolGovernorState, dropped: number): void {
  if (dropped <= 0) return
  state.metrics.perStepDroppedCalls += dropped
}

export function recordGovernorDecision(
  state: ToolGovernorState,
  decision: ToolGovernorDecision
): void {
  state.metrics.decisionsByReason[decision.reason] =
    (state.metrics.decisionsByReason[decision.reason] || 0) + 1
  if (decision.action.startsWith('skip_') || decision.result?.skipped === true) {
    state.metrics.skippedCalls++
  }
  if (decision.action === 'skip_cached') {
    state.metrics.cacheHits++
  } else if (decision.action === 'allow') {
    state.metrics.cacheMisses++
  }
}

function addProgress(state: ToolGovernorState, event: ToolProgressEvent, key: string): boolean {
  if (state.progressKeys.has(key)) return false
  state.progressKeys.add(key)
  state.metrics.progressEvents[event]++
  return true
}

/**
 * Records result sizes and whether a tool produced new run-level information.
 * These metrics are observational and do not trigger reflection in stage one.
 */
export function recordGovernorResult({
  state,
  toolCall,
  result,
  status,
  rawResultBytes,
  contextResultBytes
}: {
  state: ToolGovernorState
  toolCall: ToolCall
  result: Record<string, unknown>
  status: 'completed' | 'skipped' | 'failed'
  rawResultBytes: number
  contextResultBytes: number
}): ToolProgressEvent[] {
  state.metrics.rawResultBytes += rawResultBytes
  state.metrics.contextResultBytes += contextResultBytes
  state.metrics.estimatedTokensSaved += Math.max(
    0,
    Math.ceil((rawResultBytes - contextResultBytes) / 4)
  )
  if (status === 'completed') {
    state.metrics.executedCalls++
    state.metrics.completedCalls++
  } else if (status === 'failed') {
    state.metrics.executedCalls++
    state.metrics.failedCalls++
  }

  const events: ToolProgressEvent[] = []
  const args = toolCall.args as Record<string, unknown>
  const path = normalizePathValue(String(result.path || args.path || args.directory || ''))

  if (
    status === 'completed' &&
    toolCall.name === 'searchCode' &&
    Array.isArray(result.files) &&
    result.files.length > 0 &&
    addProgress(state, 'target_located', `search:${result.files.join('|')}`)
  ) {
    events.push('target_located')
  }
  if (
    status === 'completed' &&
    toolCall.name === 'grepFile' &&
    Number(result.count || 0) > 0 &&
    addProgress(state, 'target_located', `grep:${path}:${normalizeSearchPattern(args.pattern)}`)
  ) {
    events.push('target_located')
  }
  if (
    status === 'completed' &&
    ['readFile', 'getFileOutline', 'getProjectTree', 'listFiles'].includes(toolCall.name) &&
    path &&
    addProgress(state, 'new_file_inspected', `${toolCall.name}:${path}`)
  ) {
    events.push('new_file_inspected')
  }
  if (status === 'completed' && toolCall.name === 'readFileLines' && path) {
    const start = Number(result.startLine || args.startLine || 1)
    const end = Number(result.endLine || args.endLine || start)
    if (addProgress(state, 'new_range_read', `range:${path}:${start}:${end}`)) {
      events.push('new_range_read')
    }
  }
  if (
    status === 'completed' &&
    WRITE_TOOL_NAMES.has(toolCall.name) &&
    result.success === true &&
    addProgress(
      state,
      'write_applied',
      `write:${toolCall.name}:${path}:${state.metrics.executedCalls}`
    )
  ) {
    events.push('write_applied')
  }
  if (
    status === 'failed' &&
    addProgress(state, 'diagnostic_found', `failure:${toolCall.name}:${String(result.error || '')}`)
  ) {
    events.push('diagnostic_found')
  }

  state.metrics.consecutiveCallsWithoutProgress =
    events.length > 0 ? 0 : state.metrics.consecutiveCallsWithoutProgress + 1
  return events
}

export function logGovernorMetrics(context: AgentExecutionContext): void {
  logToolGovernorMetrics(context.agentId, context.messageId, context.toolGovernor.metrics)
  console.log(
    `[TOOL_GOVERNOR] run=${context.messageId} mode=${context.toolGovernor.mode}`,
    context.toolGovernor.metrics
  )
}
