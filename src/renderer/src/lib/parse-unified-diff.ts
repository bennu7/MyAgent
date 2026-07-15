export type DiffLineKind = 'meta' | 'hunk' | 'context' | 'add' | 'delete'

export interface ParsedDiffLine {
  kind: DiffLineKind
  content: string
  oldLineNumber: number | null
  newLineNumber: number | null
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/

/**
 * Parses a unified git diff patch into renderable rows with old/new line numbers.
 *
 * Line counters follow git's hunk rules: deletions advance the old counter only,
 * additions advance the new counter only, and context advances both.
 */
export function parseUnifiedDiff(content: string): ParsedDiffLine[] {
  const result: ParsedDiffLine[] = []
  let oldLine = 0
  let newLine = 0
  let inHunk = false

  for (const rawLine of content.split('\n')) {
    const hunkMatch = rawLine.match(HUNK_HEADER_RE)
    if (hunkMatch) {
      oldLine = Number.parseInt(hunkMatch[1], 10)
      newLine = Number.parseInt(hunkMatch[3], 10)
      inHunk = true
      result.push({
        kind: 'hunk',
        content: rawLine,
        oldLineNumber: null,
        newLineNumber: null
      })
      continue
    }

    if (!inHunk) {
      result.push({
        kind: 'meta',
        content: rawLine,
        oldLineNumber: null,
        newLineNumber: null
      })
      continue
    }

    if (rawLine.startsWith('-')) {
      result.push({
        kind: 'delete',
        content: rawLine.slice(1),
        oldLineNumber: oldLine,
        newLineNumber: null
      })
      oldLine += 1
      continue
    }

    if (rawLine.startsWith('+')) {
      result.push({
        kind: 'add',
        content: rawLine.slice(1),
        oldLineNumber: null,
        newLineNumber: newLine
      })
      newLine += 1
      continue
    }

    if (rawLine.startsWith(' ') || rawLine === '') {
      result.push({
        kind: 'context',
        content: rawLine.startsWith(' ') ? rawLine.slice(1) : '',
        oldLineNumber: oldLine,
        newLineNumber: newLine
      })
      oldLine += 1
      newLine += 1
      continue
    }

    result.push({
      kind: 'meta',
      content: rawLine,
      oldLineNumber: null,
      newLineNumber: null
    })
  }

  return result
}

function compressLineNumbers(lineNumbers: number[]): string[] {
  if (lineNumbers.length === 0) return []

  const sorted = [...new Set(lineNumbers)].sort((a, b) => a - b)
  const ranges: string[] = []
  let rangeStart = sorted[0]
  let rangeEnd = sorted[0]

  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index]
    if (current === rangeEnd + 1) {
      rangeEnd = current
      continue
    }

    ranges.push(rangeStart === rangeEnd ? String(rangeStart) : `${rangeStart}–${rangeEnd}`)
    rangeStart = current
    rangeEnd = current
  }

  ranges.push(rangeStart === rangeEnd ? String(rangeStart) : `${rangeStart}–${rangeEnd}`)
  return ranges
}

/**
 * Builds a compact "L12, L49–58" summary of touched lines in the post-change file.
 * Falls back to pre-change line numbers when the patch only contains deletions.
 */
export function formatChangedLineSummary(lines: ParsedDiffLine[]): string | null {
  const newLineNumbers: number[] = []
  const oldLineNumbers: number[] = []

  for (const line of lines) {
    if (line.kind === 'add' && line.newLineNumber !== null) {
      newLineNumbers.push(line.newLineNumber)
    }
    if (line.kind === 'delete' && line.oldLineNumber !== null) {
      oldLineNumbers.push(line.oldLineNumber)
    }
  }

  const source = newLineNumbers.length > 0 ? newLineNumbers : oldLineNumbers
  const ranges = compressLineNumbers(source)
  if (ranges.length === 0) return null

  return ranges.map((range) => `L${range}`).join(', ')
}

export interface ParsedFileDiffInput {
  diff: string
  truncated?: boolean
  error?: string
}

export interface ParsedFileDiffResult {
  diff: string
  parsedLines: ParsedDiffLine[]
  lineSummary: string | null
  truncated?: boolean
  error?: string
}

/**
 * Parses a raw git patch once and returns render-ready diff metadata.
 */
export function buildParsedFileDiff({
  diff,
  truncated,
  error
}: ParsedFileDiffInput): ParsedFileDiffResult {
  if (error) {
    return { diff, error, parsedLines: [], lineSummary: null }
  }

  if (!diff || diff === 'No diff available') {
    return { diff, parsedLines: [], lineSummary: null, truncated }
  }

  const parsedLines = parseUnifiedDiff(diff)
  return {
    diff,
    parsedLines,
    lineSummary: formatChangedLineSummary(parsedLines),
    truncated
  }
}
