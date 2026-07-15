import { describe, expect, it } from 'vitest'
import {
  buildParsedFileDiff,
  formatChangedLineSummary,
  parseUnifiedDiff
} from '../parse-unified-diff'

describe('parseUnifiedDiff', () => {
  it('assigns old/new line numbers inside hunks', () => {
    const diff = [
      'diff --git a/file.ts b/file.ts',
      '--- a/file.ts',
      '+++ b/file.ts',
      '@@ -10,3 +10,4 @@',
      ' context',
      '-removed',
      '+added',
      '+another'
    ].join('\n')

    const parsed = parseUnifiedDiff(diff)

    expect(parsed[0]).toMatchObject({ kind: 'meta', content: 'diff --git a/file.ts b/file.ts' })
    expect(parsed[3]).toMatchObject({ kind: 'hunk' })
    expect(parsed[4]).toMatchObject({
      kind: 'context',
      oldLineNumber: 10,
      newLineNumber: 10
    })
    expect(parsed[5]).toMatchObject({
      kind: 'delete',
      oldLineNumber: 11,
      newLineNumber: null
    })
    expect(parsed[6]).toMatchObject({
      kind: 'add',
      oldLineNumber: null,
      newLineNumber: 11
    })
    expect(parsed[7]).toMatchObject({
      kind: 'add',
      oldLineNumber: null,
      newLineNumber: 12
    })
  })
})

describe('buildParsedFileDiff', () => {
  it('parses diff once and returns line summary metadata', () => {
    const result = buildParsedFileDiff({
      diff: ['@@ -1,2 +1,3 @@', '-a', '+b', '+c'].join('\n')
    })

    expect(result.parsedLines.some((line) => line.kind === 'add')).toBe(true)
    expect(result.lineSummary).toBe('L1–2')
  })
})

describe('formatChangedLineSummary', () => {
  it('compresses contiguous new-file line numbers', () => {
    const lines = parseUnifiedDiff(['@@ -1,2 +1,3 @@', '-a', '+b', '+c'].join('\n'))

    expect(formatChangedLineSummary(lines)).toBe('L1–2')
  })
})
