import { normalizePathValue } from './search-read-quota'
import type { TaskType } from './search-read-quota'

export type TargetCoverageStatus = 'discovered' | 'inspected' | 'modified' | 'verified' | 'skipped'

export interface TargetCoverageEntry {
  path: string
  status: TargetCoverageStatus
  reason?: string
  discoveredAtStep?: number
  inspectedAtStep?: number
  modifiedAtStep?: number
}

export interface CoverageSummary {
  total: number
  discovered: number
  inspected: number
  modified: number
  verified: number
  skipped: number
  unresolved: number
}

/**
 * Adds paths to the coverage ledger as "discovered" unless the normalized
 * path already exists with any status. Deduplicates by normalized path to
 * prevent duplicate entries from relative vs absolute path variants.
 */
export function discoverTargets(
  ledger: TargetCoverageEntry[],
  paths: string[],
  step: number
): void {
  for (const raw of paths) {
    const normalized = normalizePathValue(raw)
    const exists = ledger.some((entry) => entry.path === normalized)
    if (!exists && normalized) {
      ledger.push({
        path: normalized,
        status: 'discovered',
        discoveredAtStep: step
      })
    }
  }
}

/**
 * Marks a single target as "inspected" after it was successfully read.
 * Transitions only from "discovered"; entries already at "inspected" or
 * higher remain unchanged to prevent status regression.
 */
export function markInspected(ledger: TargetCoverageEntry[], path: string, step: number): void {
  const normalized = normalizePathValue(path)
  const entry = ledger.find((e) => e.path === normalized)
  if (entry && entry.status === 'discovered') {
    entry.status = 'inspected'
    entry.inspectedAtStep = step
  }
}

/**
 * Marks a single target as "modified" after a successful write operation.
 * Transitions from any status below "modified" (discovered, inspected).
 * Entries already at "modified" or higher remain unchanged.
 */
export function markModified(ledger: TargetCoverageEntry[], path: string, step: number): void {
  const normalized = normalizePathValue(path)
  const entry = ledger.find((e) => e.path === normalized)
  if (entry) {
    if (['discovered', 'inspected'].includes(entry.status)) {
      entry.status = 'modified'
      entry.modifiedAtStep = step
    }
  } else {
    ledger.push({
      path: normalized,
      status: 'modified',
      modifiedAtStep: step
    })
  }
}

/**
 * Marks a target as "verified" after a verification tool confirms the
 * modification. Only transitions from "modified".
 */
export function markVerified(ledger: TargetCoverageEntry[], path: string): void {
  const normalized = normalizePathValue(path)
  const entry = ledger.find((e) => e.path === normalized)
  if (entry && entry.status === 'modified') {
    entry.status = 'verified'
  }
}

/**
 * Marks a target as "skipped" with an explicit reason. Only transitions
 * from "discovered" — targets already inspected or modified should not
 * be retroactively marked as skipped.
 */
export function markSkipped(ledger: TargetCoverageEntry[], path: string, reason: string): void {
  const normalized = normalizePathValue(path)
  const entry = ledger.find((e) => e.path === normalized)
  if (entry && entry.status === 'discovered') {
    entry.status = 'skipped'
    entry.reason = reason
  }
}

/**
 * Returns all entries whose status is not resolved for the given task type.
 *
 * For analysis tasks (codebase_analysis, explicit_audit), "inspected" is
 * sufficient — the goal is understanding, not modification.
 * For edit/refactor tasks (targeted_edit, large_refactor), targets must be
 * modified, verified, or explicitly skipped.
 */
export function getUnresolvedTargets(
  ledger: TargetCoverageEntry[],
  taskType: TaskType
): TargetCoverageEntry[] {
  const resolvedStatuses =
    taskType === 'codebase_analysis' || taskType === 'explicit_audit'
      ? (['inspected', 'modified', 'verified', 'skipped'] as readonly string[])
      : (['modified', 'verified', 'skipped'] as readonly string[])
  return ledger.filter((entry) => !resolvedStatuses.includes(entry.status))
}

/**
 * Returns all entries whose status is not at least "inspected" or resolved.
 * Used to determine whether the discovery phase has covered all targets.
 */
export function getUninspectedTargets(ledger: TargetCoverageEntry[]): TargetCoverageEntry[] {
  return ledger.filter(
    (entry) => !['inspected', 'modified', 'verified', 'skipped'].includes(entry.status)
  )
}

/**
 * Checks whether every target in the ledger has been inspected or better.
 * Used by the adaptive budget system to determine when it is safe to
 * reserve read budget for write operations.
 */
export function allTargetsInspectedOrResolved(ledger: TargetCoverageEntry[]): boolean {
  return ledger.every((entry) =>
    ['inspected', 'modified', 'verified', 'skipped'].includes(entry.status)
  )
}

/**
 * Computes a summary of the current coverage state for reporting in the
 * completion gate and final response.
 */
export function getCoverageSummary(
  ledger: TargetCoverageEntry[],
  taskType: TaskType = 'targeted_edit'
): CoverageSummary {
  const counts = {
    discovered: 0,
    inspected: 0,
    modified: 0,
    verified: 0,
    skipped: 0
  }
  for (const entry of ledger) {
    counts[entry.status]++
  }
  const isAnalysisTask = taskType === 'codebase_analysis' || taskType === 'explicit_audit'
  return {
    total: ledger.length,
    ...counts,
    unresolved: isAnalysisTask ? counts.discovered : counts.discovered + counts.inspected
  }
}

/**
 * Formats a human-readable coverage summary string for the final response.
 * Lists unresolved targets explicitly so the user knows which files were
 * not processed.
 */
export function formatCoverageNotice(
  summary: CoverageSummary,
  unresolvedTargets: TargetCoverageEntry[],
  useEnglish: boolean,
  taskType: TaskType = 'targeted_edit'
): string {
  if (unresolvedTargets.length === 0) {
    const isAnalysisTask = taskType === 'codebase_analysis' || taskType === 'explicit_audit'
    const completed = isAnalysisTask
      ? summary.inspected + summary.modified + summary.verified
      : summary.modified + summary.verified
    return useEnglish
      ? `All ${summary.total} targets were processed (${completed} completed${summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''}).`
      : `Seluruh ${summary.total} target telah diproses (${completed} selesai${summary.skipped > 0 ? `, ${summary.skipped} dilewatkan` : ''}).`
  }

  const targetList = unresolvedTargets.map((t) => `  - ${t.path} (${t.status})`).join('\n')

  const isAnalysisTask = taskType === 'codebase_analysis' || taskType === 'explicit_audit'
  const completed = isAnalysisTask
    ? summary.inspected + summary.modified + summary.verified + summary.skipped
    : summary.modified + summary.verified + summary.skipped
  return useEnglish
    ? `Target coverage: ${summary.total} found, ${completed} resolved, ${unresolvedTargets.length} unresolved:\n${targetList}`
    : `Cakupan target: ${summary.total} ditemukan, ${completed} selesai, ${unresolvedTargets.length} belum diselesaikan:\n${targetList}`
}
