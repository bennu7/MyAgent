import { normalizePathValue } from '../runtime/model-routing'

export type ListFilesPurpose = 'structure' | 'existence_check' | 'search_followup'
export type SearchScopeIntent = 'primary' | 'user_requested_repeat'
export type SearchResultIntent = 'files_only' | 'match_context'

export interface SearchRecord {
  directory: string
  pattern: string
  matchedFiles: string[]
  step: number
  scopeIntent: SearchScopeIntent
  resultIntent: SearchResultIntent
}

export interface ListFilesCoverageDecision {
  blocked: boolean
  coverage?: SearchRecord
}

/**
 * Returns whether a child path is equal to or nested below a parent path.
 *
 * Segment boundaries are enforced so sibling paths such as "src/app" and
 * "src/application" are never treated as parent and child.
 */
export function isPathWithinScope(childPath: string, parentPath: string): boolean {
  const child = normalizePathValue(childPath)
  const parent = normalizePathValue(parentPath)

  if (!parent || parent === '.') return true
  return child === parent || child.startsWith(`${parent}/`)
}

/**
 * Blocks listFiles only when it is explicitly being used to repeat a completed
 * recursive content search. Structural exploration and existence checks remain
 * valid because searchCode does not return a complete directory listing.
 */
export function evaluateListFilesCoverage({
  directory,
  purpose,
  searchCoverageHistory
}: {
  directory: string
  purpose: string
  searchCoverageHistory: SearchRecord[]
}): ListFilesCoverageDecision {
  if (purpose !== 'search_followup') return { blocked: false }

  const coverage = searchCoverageHistory.find(
    (record) => record.matchedFiles.length > 0 && isPathWithinScope(directory, record.directory)
  )

  return coverage ? { blocked: true, coverage } : { blocked: false }
}

export function normalizeSearchPattern(pattern: unknown): string {
  return typeof pattern === 'string' ? pattern.trim().replace(/\s+/g, ' ').toLowerCase() : ''
}

export function normalizeSearchDirectory(directory: unknown): string {
  return normalizePathValue(String(directory || ''))
}

export function pathsReferToSameFile(leftPath: string, rightPath: string): boolean {
  const left = normalizePathValue(leftPath)
  const right = normalizePathValue(rightPath)
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`)
}

export function findSufficientFileSearch({
  path,
  pattern,
  searchHistory
}: {
  path: string
  pattern: string
  searchHistory: SearchRecord[]
}): SearchRecord | undefined {
  return searchHistory.find(
    (record) =>
      record.pattern === pattern &&
      record.resultIntent === 'files_only' &&
      record.matchedFiles.some((matchedFile) => pathsReferToSameFile(matchedFile, path))
  )
}

export function findRedundantSearch({
  directory,
  pattern,
  scopeIntent,
  searchHistory
}: {
  directory: string
  pattern: string
  scopeIntent: SearchScopeIntent
  searchHistory: SearchRecord[]
}): SearchRecord | undefined {
  if (scopeIntent === 'user_requested_repeat') return undefined

  return searchHistory.find(
    (record) => record.pattern === pattern && isPathWithinScope(directory, record.directory)
  )
}
