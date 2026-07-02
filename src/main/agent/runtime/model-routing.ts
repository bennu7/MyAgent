export type TaskType =
  | 'simple_question'
  | 'bounded_file_analysis'
  | 'greenfield_scaffold'
  | 'targeted_edit'
  | 'debugging'
  | 'codebase_analysis'
  | 'large_refactor'
  | 'explicit_audit'

export type ModelTier = 'fast' | 'standard' | 'powerful'

export const SEARCH_READ_QUOTA_BY_TASK: Record<TaskType, number> = {
  simple_question: 15,
  bounded_file_analysis: 12,
  greenfield_scaffold: 25,
  targeted_edit: 35,
  debugging: 50,
  codebase_analysis: 75,
  large_refactor: 90,
  explicit_audit: 100
}

export const MODEL_TIER_BY_TASK: Record<TaskType, ModelTier> = {
  simple_question: 'fast',
  bounded_file_analysis: 'fast',
  greenfield_scaffold: 'powerful',
  targeted_edit: 'standard',
  debugging: 'standard',
  codebase_analysis: 'powerful',
  large_refactor: 'powerful',
  explicit_audit: 'powerful'
}

export const MAX_SEARCH_READ_HARD_CAP = 100

export const MAX_TOTAL_TOOL_CALLS_BY_TASK: Record<TaskType, number> = {
  simple_question: 20,
  bounded_file_analysis: 15,
  greenfield_scaffold: 45,
  targeted_edit: 45,
  debugging: 60,
  codebase_analysis: 90,
  large_refactor: 110,
  explicit_audit: 120
}

const ANALYSIS_KEYWORDS = [
  'explore',
  'analyze',
  'analisis',
  'analisa',
  'review',
  'architecture',
  'arsitektur',
  'struktur',
  'codebase',
  'alur kerja',
  'kenapa',
  'mengapa'
]

const ANALYSIS_WITH_EXPLANATION_KEYWORDS = ['jelaskan', 'dokumentasikan', 'document']

const READ_ONLY_GIT_ANALYSIS_KEYWORDS = [
  'git diff',
  'git status',
  'git log',
  'git branch',
  'git remote',
  'git show',
  'git compare',
  'diff perubahan',
  'perubahan source code',
  'compare changes',
  'bandingkan perubahan',
  'bandingkan refactor',
  'riwayat commit',
  'commit history',
  'status repo',
  'repository state'
]

const TARGETED_EDIT_KEYWORDS = [
  'edit',
  'modify',
  'update',
  'ubah',
  'perbaiki',
  'tambah',
  'tulis',
  'buat',
  'create',
  'build',
  'generate',
  'implement',
  'setup',
  'init',
  'add',
  'write'
]

const GREENFIELD_SCAFFOLD_KEYWORDS = [
  'prd',
  'scaffold',
  'greenfield',
  'from scratch',
  'dari nol',
  'buat project',
  'buat aplikasi',
  'create project',
  'init project',
  'monorepo',
  'boilerplate',
  'foundation',
  'mvp'
]

const BROAD_FILE_ANALYSIS_KEYWORDS = [
  'semua',
  'all',
  'setiap',
  'each',
  'architecture',
  'arsitektur',
  'struktur',
  'codebase',
  'folder',
  'directory'
]

const FILE_PATH_PATTERN =
  /(?:^|[\s([`'"])(@?\[)?([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.(?:[cm]?[jt]sx?|json|html|css|scss|md|yml|yaml|sql|env|txt))(?:\])?/gi

export function extractExplicitFileMentions(prompt: string): string[] {
  const paths = new Set<string>()
  let match: RegExpExecArray | null
  FILE_PATH_PATTERN.lastIndex = 0

  while ((match = FILE_PATH_PATTERN.exec(prompt)) !== null) {
    const rawPath = match[2]
    if (!rawPath) continue
    paths.add(normalizePathValue(rawPath.replace(/[),.;:'"`\]]+$/g, '')))
  }

  return [...paths].filter(Boolean)
}

function hasBroadFileAnalysisIntent(prompt: string): boolean {
  return BROAD_FILE_ANALYSIS_KEYWORDS.some((keyword) => prompt.includes(keyword))
}

function hasMutationIntent(prompt: string): boolean {
  return TARGETED_EDIT_KEYWORDS.some((keyword) => prompt.includes(keyword))
}

function isGreenfieldScaffoldPrompt(prompt: string): boolean {
  const hasScaffoldSignal = GREENFIELD_SCAFFOLD_KEYWORDS.some((keyword) => prompt.includes(keyword))
  const hasBuildSignal =
    prompt.includes('implement') ||
    prompt.includes('generate') ||
    prompt.includes('build') ||
    prompt.includes('buat') ||
    prompt.includes('create') ||
    prompt.includes('setup') ||
    prompt.includes('init')

  return hasScaffoldSignal && hasBuildSignal
}

export function isBoundedFileAnalysisPrompt(prompt: string): boolean {
  const p = prompt.toLowerCase()
  const fileMentions = extractExplicitFileMentions(prompt)

  return (
    fileMentions.length > 0 &&
    fileMentions.length <= 3 &&
    !hasMutationIntent(p) &&
    !hasBroadFileAnalysisIntent(p)
  )
}

function isAnalysisPrompt(prompt: string): boolean {
  return (
    ANALYSIS_KEYWORDS.some((keyword) => prompt.includes(keyword)) ||
    (ANALYSIS_WITH_EXPLANATION_KEYWORDS.some((keyword) => prompt.includes(keyword)) &&
      (prompt.includes('arsitektur') ||
        prompt.includes('project') ||
        prompt.includes('struktur') ||
        prompt.includes('codebase') ||
        prompt.includes('alur')))
  )
}

function isReadOnlyGitAnalysisPrompt(prompt: string): boolean {
  const hasGitReviewSignal = READ_ONLY_GIT_ANALYSIS_KEYWORDS.some((keyword) =>
    prompt.includes(keyword)
  )
  const hasAnalysisSignal =
    isAnalysisPrompt(prompt) ||
    prompt.includes('cek') ||
    prompt.includes('periksa') ||
    prompt.includes('review') ||
    prompt.includes('analisa') ||
    prompt.includes('analisis') ||
    prompt.includes('jelaskan')

  return hasGitReviewSignal && hasAnalysisSignal
}

export function classifyTaskIntent(prompt: string): TaskType {
  const p = prompt.toLowerCase()

  // 1. explicit_audit
  // Kombinasi atau istilah kuat terkait security audit
  if (
    p.includes('audit security') ||
    p.includes('security audit') ||
    p.includes('review security') ||
    p.includes('vulnerability') ||
    p.includes('kerentanan') ||
    p.includes('celah keamanan') ||
    p.includes('scan security')
  ) {
    return 'explicit_audit'
  }

  // 2. read-only git/code review
  // This must run before large_refactor because review prompts often mention
  // refactor in the diff being inspected rather than requesting a refactor.
  if (isReadOnlyGitAnalysisPrompt(p)) {
    return 'codebase_analysis'
  }

  // 3. large_refactor
  if (
    p.includes('refactor') ||
    p.includes('restructure') ||
    p.includes('pecah') ||
    p.includes('modularize') ||
    p.includes('modularisasi')
  ) {
    return 'large_refactor'
  }

  // 4. debugging
  if (
    p.includes('debug') ||
    p.includes('error') ||
    p.includes('bug') ||
    p.includes('fail') ||
    p.includes('stacktrace') ||
    p.includes('exception') ||
    p.includes('crash')
  ) {
    return 'debugging'
  }

  // 4.25 greenfield scaffold
  // Large project creation from a PRD/spec should use batch mutation tools
  // instead of creating one file per model step.
  if (isGreenfieldScaffoldPrompt(p)) {
    return 'greenfield_scaffold'
  }

  // 4.5 bounded_file_analysis
  // Explicit file mentions define a small, authoritative scope unless the
  // prompt asks to trace dependencies, inspect related services, or broaden
  // into architecture/codebase work.
  if (isBoundedFileAnalysisPrompt(prompt)) {
    return 'bounded_file_analysis'
  }

  // 4. codebase_analysis
  // Read-only git review requests must stay analytical even when the wording
  // also asks for summaries, visualizations, or documentation artifacts.
  if (isAnalysisPrompt(p)) {
    return 'codebase_analysis'
  }

  // 5. targeted_edit
  if (TARGETED_EDIT_KEYWORDS.some((keyword) => p.includes(keyword)) && !isAnalysisPrompt(p)) {
    return 'targeted_edit'
  }

  // 6. simple_question (default)
  return 'simple_question'
}

export function resolveSearchReadQuota(input: {
  prompt: string
  maxSteps: number
  model?: string
  contextLimit?: number
}): {
  taskType: TaskType
  quota: number
  hardCap: number
  reason: string
  recommendedTier: ModelTier
} {
  const taskType = classifyTaskIntent(input.prompt)
  const quotaForTask = SEARCH_READ_QUOTA_BY_TASK[taskType]
  const recommendedTier = MODEL_TIER_BY_TASK[taskType]
  const explicitFileCount = extractExplicitFileMentions(input.prompt).length

  // Batas kuota tidak boleh melebihi maxSteps dan MAX_SEARCH_READ_HARD_CAP
  const scopedQuota =
    taskType === 'bounded_file_analysis'
      ? Math.min(Math.max(2, explicitFileCount + 2), quotaForTask)
      : quotaForTask
  const resolvedQuota = Math.min(scopedQuota, input.maxSteps, MAX_SEARCH_READ_HARD_CAP)

  let reason = `Task classified as "${taskType}" based on intent heuristics.`
  if (taskType === 'bounded_file_analysis') {
    reason += ` Scoped to ${explicitFileCount} explicit file target${explicitFileCount === 1 ? '' : 's'}.`
  }
  if (resolvedQuota === input.maxSteps) {
    reason += ` Capped by maxSteps (${input.maxSteps}).`
  } else if (resolvedQuota === MAX_SEARCH_READ_HARD_CAP) {
    reason += ` Capped by global hard cap (${MAX_SEARCH_READ_HARD_CAP}).`
  }

  return {
    taskType,
    quota: resolvedQuota,
    hardCap: MAX_SEARCH_READ_HARD_CAP,
    reason,
    recommendedTier
  }
}

/**
 * Deterministic JSON stringify helper for object normalization
 * to ensure key ordering does not affect duplicate detection.
 */
export function stableStringify(obj: any): string {
  if (obj === null || obj === undefined) return String(obj)
  if (Array.isArray(obj)) {
    return '[' + obj.map(stableStringify).join(',') + ']'
  }
  if (typeof obj === 'object') {
    const keys = Object.keys(obj).sort()
    return (
      '{' +
      keys
        .map((k) => {
          return JSON.stringify(k) + ':' + stableStringify(obj[k])
        })
        .join(',') +
      '}'
    )
  }
  return JSON.stringify(obj)
}

/**
 * Normalizes file-path-like strings so logically identical paths compare equal
 * (e.g. "./src/x.ts", "src/x.ts", and "src/x.ts/" all collapse to "src/x.ts").
 */
export function normalizePathValue(value: string): string {
  return value
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')
}

/**
 * Produces a normalized dedup key for a tool call so that cosmetically different
 * but logically identical calls (path style, query whitespace/case) are detected
 * as duplicates before they consume the search/read quota or an agent step.
 *
 * Only well-known argument shapes are normalized; everything else is passed
 * through stableStringify unchanged to avoid over-collapsing distinct calls.
 */
export function normalizeToolArgsForDedup(name: string, args: Record<string, unknown>): string {
  const normalized: Record<string, unknown> = { ...args }

  // Filesystem tools key on a file/dir path.
  for (const key of ['path', 'filePath', 'dir', 'directory']) {
    const raw = normalized[key]
    if (typeof raw === 'string' && raw.trim()) {
      normalized[key] = normalizePathValue(raw)
    }
  }

  // searchCode & grepFile patterns: ignore whitespace and case differences.
  const isSearchTool = name === 'searchCode' || name === 'grepFile'
  if (isSearchTool && typeof normalized.pattern === 'string') {
    normalized.pattern = normalized.pattern.trim().replace(/\s+/g, ' ').toLowerCase()
  }

  return stableStringify(normalized)
}
