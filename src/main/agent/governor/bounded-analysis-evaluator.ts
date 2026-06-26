import { normalizePathValue } from '../runtime/model-routing'
import { allTargetsInspectedOrResolved } from './target-coverage'
import type { AgentExecutionContext } from '../runtime/context'
import type { ToolCall } from '../../providers/types'
import { skipDecision, type ToolGovernorDecision } from './tool-governor'

const BOUNDED_READ_TOOLS = new Set(['readFile', 'readFileLines', 'grepFile'])
const BOUNDED_EXTERNAL_READ_LIMIT = 2
const BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_EN =
  'Prioritize active runtime logic, active assignments, consumed configuration, and submitted payload construction over comments, documentation text, disabled markup, or inactive examples when deciding behavior.'
const BOUNDED_RUNTIME_EVIDENCE_GUIDANCE_ID =
  'Prioritaskan logic runtime yang aktif, assignment aktif, konfigurasi yang dikonsumsi, dan pembentukan payload yang dikirim dibanding komentar, teks dokumentasi, markup disabled, atau contoh inactive saat menentukan behavior.'

export function hasEvidenceDrivenImportIntent(prompt: string): boolean {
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

export function evaluateBoundedFileAnalysisRead({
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
