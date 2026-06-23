/**
 * Fuzzy match utilities for the @-mention file/folder picker.
 *
 * The picker needs to be forgiving so that partial typing still surfaces
 * relevant files. Examples that the matcher must support:
 *
 *   - Query "homecom"  → matches "home.component.html"  (subsequence across separators)
 *   - Query "hc"       → matches "home.component.html"  (subsequence)
 *   - Query "comp.ts"  → matches "component.ts"         (substring over the raw name)
 *   - Query "src/home" → matches anything under "src/home/"  (substring in path)
 *
 * Match strategy (in priority order):
 *   1. Exact case-insensitive substring match — returns those indices.
 *   2. Subsequence match — every query character appears in the target in
 *      order, skipping over the soft separators below.
 *
 * Returns the matched character indices so the caller can render highlights.
 */

const SEPARATORS = new Set(['.', '/', '-', '_', ' ', '\\'])

export interface FuzzyMatchResult {
  matched: boolean
  score: number
  indices: number[]
}

/**
 * Lowercases both strings and tries substring first, then subsequence across
 * separators. Returns indices into the lowercased target.
 */
export function fuzzyMatchIndices(query: string, target: string): number[] {
  if (!query) return []

  const lowerQuery = query.toLowerCase()
  const lowerTarget = target.toLowerCase()

  // 1. Substring match wins immediately — matches are consecutive and obvious.
  const substrIdx = lowerTarget.indexOf(lowerQuery)
  if (substrIdx !== -1) {
    const indices: number[] = []
    for (let i = 0; i < lowerQuery.length; i += 1) {
      indices.push(substrIdx + i)
    }
    return indices
  }

  // 2. Subsequence match — skip separators in either string. Both query
  // and target separators are treated as soft matches, so "@comp.ts" still
  // matches "component.ts" and "@h.c" matches "home.component.html".
  const indices: number[] = []
  let qi = 0
  let ti = 0
  while (ti < lowerTarget.length && qi < lowerQuery.length) {
    const tc = lowerTarget[ti]
    const qc = lowerQuery[qi]

    // Query separator — advance the query cursor without consuming a target char.
    if (SEPARATORS.has(qc)) {
      qi += 1
      continue
    }

    // Target separator — advance the target cursor without consuming a query char.
    if (SEPARATORS.has(tc)) {
      ti += 1
      continue
    }

    if (tc === qc) {
      indices.push(ti)
      qi += 1
      ti += 1
    } else {
      ti += 1
    }
  }

  return qi === lowerQuery.length ? indices : []
}

/**
 * Scores a match so better-ranked candidates bubble to the top. Higher is better.
 * Combines substring bonus, word-boundary bonuses, and consecutive-run bonuses.
 */
export function fuzzyScore(query: string, target: string, indices: number[]): number {
  if (!query) return 1
  if (indices.length === 0) return 0

  const lowerQuery = query.toLowerCase()
  const lowerTarget = target.toLowerCase()
  let score = 50

  // Substring match — strong signal that the user typed the literal name.
  if (lowerTarget.includes(lowerQuery)) {
    score += 200
    const idx = lowerTarget.indexOf(lowerQuery)
    // Earlier substring position is better.
    score += Math.max(0, 50 - idx)
  }

  // Walk the matched indices and reward word-boundary and consecutive runs.
  let consecutive = 0
  for (let i = 0; i < indices.length; i += 1) {
    const idx = indices[i]
    const prevChar = idx > 0 ? lowerTarget[idx - 1] : ''

    if (SEPARATORS.has(prevChar)) {
      // Right after a separator — bonus for matching word starts.
      score += 15
    }

    if (i > 0 && indices[i - 1] === idx - 1) {
      consecutive += 1
      score += 3 + consecutive * 2
    } else {
      consecutive = 0
      score += 5
    }
  }

  // Shorter targets scan more cheaply.
  score += Math.max(0, 30 - lowerTarget.length)

  return score
}

/**
 * Convenience wrapper: match a query against a name string only.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatchResult {
  const indices = fuzzyMatchIndices(query, target)
  if (indices.length === 0) {
    return { matched: false, score: 0, indices: [] }
  }
  return {
    matched: true,
    score: fuzzyScore(query, target, indices),
    indices
  }
}
