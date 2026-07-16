import { normalizePathValue } from '../runtime/model-routing'
import type { TaskType } from '../runtime/model-routing'

export type TargetCoverageStatus = 'discovered' | 'inspected' | 'modified' | 'verified' | 'skipped'
export type TargetCoverageKind = 'file' | 'directory'
export type TargetCoverageObligation = 'required' | 'supporting' | 'optional'
export type TargetCoveragePriority = 'high' | 'normal' | 'low'
export type TargetCoverageSource =
  'explicit_prompt' | 'dependency' | 'structural_listing' | 'write_target'

export interface TargetCoverageEntry {
  path: string
  kind: TargetCoverageKind
  obligation: TargetCoverageObligation
  priority: TargetCoveragePriority
  source: TargetCoverageSource
  status: TargetCoverageStatus
  reason?: string
  discoveredAtStep?: number
  inspectedAtStep?: number
  modifiedAtStep?: number
}

export interface CoverageSummary {
  total: number
  supportingTotal: number
  optionalTotal: number
  supportingUninspected: number
  optionalUninspected: number
  discovered: number
  inspected: number
  modified: number
  verified: number
  skipped: number
  unresolved: number
}

interface FilterDiscoveredPathsInput {
  paths: string[]
  prompt: string
  discoveryRoot: string
}

interface StructuralListingEntry {
  name?: string
  path?: string
  type?: string
}

interface ClassifyStructuralListingInput {
  entries: StructuralListingEntry[]
  prompt: string
  discoveryRoot: string
}

export interface TargetDiscovery {
  path: string
  kind?: TargetCoverageKind
  obligation?: TargetCoverageObligation
  priority?: TargetCoveragePriority
  source?: TargetCoverageSource
}

function isAnalysisTask(taskType: TaskType): boolean {
  return (
    taskType === 'bounded_file_analysis' ||
    taskType === 'codebase_analysis' ||
    taskType === 'large_file_audit' ||
    taskType === 'explicit_audit'
  )
}

/**
 * Extracts explicit directory scopes from a prompt and resolves them relative
 * to the directory used for structural discovery.
 *
 * Broader parent paths are discarded when the prompt also names narrower
 * directories. For example, "focus scratch/demo and inspect src/services/"
 * resolves to "scratch/demo/src/services" instead of treating the whole demo
 * tree as completion scope.
 */
export function extractPromptDirectoryScopes({
  prompt,
  discoveryRoot
}: Omit<FilterDiscoveredPathsInput, 'paths'>): string[] {
  const normalizedRoot = normalizePathValue(discoveryRoot)
  const matches = prompt.match(/(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]*\/?/g) ?? []
  const resolved = matches
    .map((raw) => raw.replace(/[),.;:'"`]+$/g, ''))
    .filter((raw) => raw.endsWith('/') || !raw.split('/').pop()?.includes('.'))
    .map((raw) => normalizePathValue(raw))
    .filter(Boolean)
    .map((scope) => {
      if (!normalizedRoot || scope === normalizedRoot || scope.startsWith(`${normalizedRoot}/`)) {
        return scope
      }
      return normalizePathValue(`${normalizedRoot}/${scope}`)
    })

  const unique = [...new Set(resolved)]
  return unique.filter(
    (candidate) => !unique.some((other) => other !== candidate && other.startsWith(`${candidate}/`))
  )
}

/**
 * Limits structural-discovery output to directories explicitly named by the
 * user. An unscoped tree remains useful for orientation but does not create a
 * project-wide completion obligation in the target coverage ledger.
 */
export function filterDiscoveredPathsByPromptScope({
  paths,
  prompt,
  discoveryRoot
}: FilterDiscoveredPathsInput): string[] {
  const scopes = extractPromptDirectoryScopes({ prompt, discoveryRoot })
  if (scopes.length === 0) return []

  return paths
    .map((path) => normalizePathValue(path))
    .filter((path) => scopes.some((scope) => path === scope || path.startsWith(`${scope}/`)))
}

function isArchitectureAnalysisPrompt(prompt: string): boolean {
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('arsitektur') ||
    normalized.includes('architecture') ||
    normalized.includes('struktur project') ||
    normalized.includes('project structure')
  )
}

function isOptionalArchitectureContext(path: string): boolean {
  const name = path.split('/').pop()?.toLowerCase() || ''
  return (
    name === 'run-tests.ts' ||
    name === 'test-scenarios.md' ||
    name.includes('.test.') ||
    name.includes('.spec.')
  )
}

/**
 * Ranks architecture-supporting files by how directly they explain project
 * composition. Low-priority implementation details remain available when
 * explicitly requested, but should not consume the default supporting budget.
 */
export function getArchitectureContextPriority(path: string): TargetCoveragePriority {
  const normalized = normalizePathValue(path).toLowerCase()
  const name = normalized.split('/').pop() || ''

  if (
    name === 'readme.md' ||
    /^(index|main)\.[cm]?[jt]sx?$/.test(name) ||
    /(processor|orchestrator|container)/.test(name) ||
    /(^|[-_.])(config|types?)([-_.]|$)/.test(name)
  ) {
    return 'high'
  }

  if (
    name === 'package.json' ||
    name.startsWith('tsconfig') ||
    /(logger|schema|model|constant)/.test(name)
  ) {
    return 'normal'
  }

  return 'low'
}

/**
 * Classifies one-level structural listing results without turning every entry
 * into a mandatory completion target.
 *
 * Files under directories explicitly named by the user are required. For
 * architecture analysis, other root files remain available as supporting
 * context, while test runners and scenario documents are optional. Directory
 * entries are excluded because they cannot be inspected as files.
 */
export function classifyStructuralListingTargets({
  entries,
  prompt,
  discoveryRoot
}: ClassifyStructuralListingInput): TargetDiscovery[] {
  const scopes = extractPromptDirectoryScopes({ prompt, discoveryRoot })
  const architectureAnalysis = isArchitectureAnalysisPrompt(prompt)
  const targets: TargetDiscovery[] = []

  for (const entry of entries) {
    if (entry.type === 'directory') continue
    const path = normalizePathValue(entry.path || entry.name || '')
    if (!path) continue

    const required = scopes.some((scope) => path === scope || path.startsWith(`${scope}/`))
    if (required) {
      targets.push({
        path,
        kind: 'file',
        obligation: 'required',
        priority: 'high',
        source: 'explicit_prompt'
      })
      continue
    }

    if (!architectureAnalysis) continue

    targets.push({
      path,
      kind: 'file',
      obligation: isOptionalArchitectureContext(path) ? 'optional' : 'supporting',
      priority: getArchitectureContextPriority(path),
      source: 'structural_listing'
    })
  }

  return targets
}

/**
 * Adds target metadata to the coverage ledger while preserving the strongest
 * obligation when the same normalized path is discovered through multiple
 * sources.
 */
export function discoverTargetEntries(
  ledger: TargetCoverageEntry[],
  targets: TargetDiscovery[],
  step: number
): void {
  const obligationRank: Record<TargetCoverageObligation, number> = {
    optional: 0,
    supporting: 1,
    required: 2
  }

  for (const target of targets) {
    const normalized = normalizePathValue(target.path)
    if (!normalized || target.kind === 'directory') continue

    const obligation = target.obligation ?? 'required'
    const priority = target.priority ?? (obligation === 'required' ? 'high' : 'normal')
    const source = target.source ?? 'explicit_prompt'
    const existing = ledger.find((entry) => entry.path === normalized)
    if (existing) {
      if (obligationRank[obligation] > obligationRank[existing.obligation]) {
        existing.obligation = obligation
        existing.source = source
      }
      if (priority === 'high' || (priority === 'normal' && existing.priority === 'low')) {
        existing.priority = priority
      }
      continue
    }

    ledger.push({
      path: normalized,
      kind: target.kind ?? 'file',
      obligation,
      priority,
      source,
      status: 'discovered',
      discoveredAtStep: step
    })
  }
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
  discoverTargetEntries(
    ledger,
    paths.map((path) => ({ path })),
    step
  )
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
    if (entry.obligation !== 'required') {
      entry.obligation = 'required'
      entry.source = 'write_target'
    }
    if (['discovered', 'inspected'].includes(entry.status)) {
      entry.status = 'modified'
      entry.modifiedAtStep = step
    }
  } else {
    ledger.push({
      path: normalized,
      kind: 'file',
      obligation: 'required',
      priority: 'high',
      source: 'write_target',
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
    taskType === 'codebase_analysis' ||
    taskType === 'large_file_audit' ||
    taskType === 'explicit_audit'
      ? (['inspected', 'modified', 'verified', 'skipped'] as readonly string[])
      : (['modified', 'verified', 'skipped'] as readonly string[])
  return ledger.filter(
    (entry) => entry.obligation === 'required' && !resolvedStatuses.includes(entry.status)
  )
}

/**
 * Returns all entries whose status is not at least "inspected" or resolved.
 * Used to determine whether the discovery phase has covered all targets.
 */
export function getUninspectedTargets(ledger: TargetCoverageEntry[]): TargetCoverageEntry[] {
  return ledger.filter(
    (entry) =>
      entry.obligation === 'required' &&
      !['inspected', 'modified', 'verified', 'skipped'].includes(entry.status)
  )
}

/**
 * Checks whether every target in the ledger has been inspected or better.
 * Used by the adaptive budget system to determine when it is safe to
 * reserve read budget for write operations.
 */
export function allTargetsInspectedOrResolved(ledger: TargetCoverageEntry[]): boolean {
  return getUninspectedTargets(ledger).length === 0
}

/**
 * Computes a summary of the current coverage state for reporting in the
 * completion gate and final response.
 */
export function getCoverageSummary(
  ledger: TargetCoverageEntry[],
  taskType: TaskType = 'targeted_edit'
): CoverageSummary {
  const requiredEntries = ledger.filter((entry) => entry.obligation === 'required')
  const supportingEntries = ledger.filter((entry) => entry.obligation === 'supporting')
  const optionalEntries = ledger.filter((entry) => entry.obligation === 'optional')
  const counts = {
    discovered: 0,
    inspected: 0,
    modified: 0,
    verified: 0,
    skipped: 0
  }
  for (const entry of requiredEntries) {
    counts[entry.status]++
  }
  return {
    total: requiredEntries.length,
    supportingTotal: supportingEntries.length,
    optionalTotal: optionalEntries.length,
    supportingUninspected: supportingEntries.filter((entry) => entry.status === 'discovered')
      .length,
    optionalUninspected: optionalEntries.filter((entry) => entry.status === 'discovered').length,
    ...counts,
    unresolved: isAnalysisTask(taskType) ? counts.discovered : counts.discovered + counts.inspected
  }
}

/**
 * Counts targets considered complete for the requested task semantics.
 *
 * Inspection completes analysis and audit targets, while edit/refactor tasks
 * require modification, verification, or an explicit skip reason.
 */
export function getCompletedCount(summary: CoverageSummary, taskType: TaskType): number {
  return isAnalysisTask(taskType)
    ? summary.inspected + summary.modified + summary.verified
    : summary.modified + summary.verified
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
  const completed = getCompletedCount(summary, taskType)
  if (unresolvedTargets.length === 0) {
    return useEnglish
      ? `All ${summary.total} targets were processed (${completed} completed${summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''}).`
      : `Seluruh ${summary.total} target telah diproses (${completed} selesai${summary.skipped > 0 ? `, ${summary.skipped} dilewatkan` : ''}).`
  }

  const targetList = unresolvedTargets.map((t) => `  - ${t.path} (${t.status})`).join('\n')

  return useEnglish
    ? `Target coverage: ${summary.total} found, ${completed} completed${summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''}, ${unresolvedTargets.length} unresolved:\n${targetList}`
    : `Cakupan target: ${summary.total} ditemukan, ${completed} selesai${summary.skipped > 0 ? `, ${summary.skipped} dilewatkan` : ''}, ${unresolvedTargets.length} belum diselesaikan:\n${targetList}`
}
