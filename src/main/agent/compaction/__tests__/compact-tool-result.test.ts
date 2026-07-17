import { describe, expect, it } from 'vitest'
import { compactToolResult, hasCompactor } from '../compact-tool-result'
import {
  COMPACT_THRESHOLD_CHARS,
  SEARCH_CODE_MAX_FILES_IN_SUMMARY,
  READ_FILE_MAX_CONTENT_CHARS,
  TERMINAL_MAX_OUTPUT_CHARS,
  RANK_FILES_MAX_IN_SUMMARY,
  FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY
} from '../compact-types'

describe('compactToolResult', () => {
  // ---------------------------------------------------------------
  // AC-01: Result below COMPACT_THRESHOLD_CHARS passes through
  // ---------------------------------------------------------------
  it('passes through results below threshold', () => {
    const smallResult = { files: ['a.ts', 'b.ts'], count: 2, pattern: 'foo' }
    const { compact, wasCompacted } = compactToolResult('searchCode', smallResult)
    expect(wasCompacted).toBe(false)
    expect(compact).toBe(smallResult) // same reference
  })

  // ---------------------------------------------------------------
  // AC-01: Non-object results pass through
  // ---------------------------------------------------------------
  it('passes through null/undefined results', () => {
    expect(compactToolResult('searchCode', null).wasCompacted).toBe(false)
    expect(compactToolResult('searchCode', undefined).wasCompacted).toBe(false)
  })

  // ---------------------------------------------------------------
  // AC-01: Error results always pass through
  // ---------------------------------------------------------------
  it('passes through error results regardless of size', () => {
    const bigError = { error: 'x'.repeat(5000) }
    const { compact, wasCompacted } = compactToolResult('searchCode', bigError)
    expect(wasCompacted).toBe(false)
    expect(compact).toBe(bigError)
  })

  // ---------------------------------------------------------------
  // AC-01: Skipped results pass through
  // ---------------------------------------------------------------
  it('passes through skipped results', () => {
    const skipped = { skipped: true, warning: 'limit reached' }
    const { compact, wasCompacted } = compactToolResult('searchCode', skipped)
    expect(wasCompacted).toBe(false)
    expect(compact).toBe(skipped)
  })

  // ---------------------------------------------------------------
  // AC-02: searchCode compaction
  // ---------------------------------------------------------------
  describe('searchCode', () => {
    it('compacts large searchCode results by truncating file list', () => {
      const files = Array.from(
        { length: 50 },
        (_, i) => `/src/components/features/module-${i}/handlers.ts`
      )
      const result = {
        files,
        pattern: 'useState',
        count: 50,
        resultIntent: 'files_only',
        guidance:
          'Use grepFile only for matched files where exact lines or surrounding context are needed.'
      }

      const { compact, wasCompacted } = compactToolResult('searchCode', result)
      expect(wasCompacted).toBe(true)

      const c = compact as any
      expect(c.compacted).toBe(true)
      expect(c.pattern).toBe('useState')
      expect(c.count).toBe(50)
      expect(c.files).toHaveLength(SEARCH_CODE_MAX_FILES_IN_SUMMARY)
      expect(c.note).toContain('more files')
      expect(c.guidance).toBeDefined()
    })

    it('does not compact when file list is small even if JSON is large', () => {
      // Few files but each path is long — won't hit compactor because
      // the file list is small. But the overall result might still be large.
      // The compactor will run but the 20% savings check may reject it.
      const result = {
        files: ['a.ts'],
        pattern: 'test',
        count: 1
      }
      const { wasCompacted } = compactToolResult('searchCode', result)
      expect(wasCompacted).toBe(false) // below threshold
    })
  })

  // ---------------------------------------------------------------
  // AC-03: grepFile compaction
  // ---------------------------------------------------------------
  describe('grepFile', () => {
    it('compacts large grepFile results by truncating matches', () => {
      const matches: Array<{ line: number; content: string; is_match: boolean }> = []
      for (let i = 1; i <= 150; i++) {
        matches.push({ line: i, content: `  const x${i} = ${i}`, is_match: true })
        if (i < 150) {
          matches.push({ line: -1, content: '---', is_match: false })
        }
      }

      const result = {
        matches,
        count: 150,
        totalMatchCount: 150,
        truncated: false,
        pattern: 'const x',
        path: '/src/big-file.ts'
      }

      const { compact, wasCompacted } = compactToolResult('grepFile', result)
      expect(wasCompacted).toBe(true)

      const c = compact as any
      expect(c.compacted).toBe(true)
      expect(c.pattern).toBe('const x')
      expect(c.totalMatchCount).toBe(150)
      expect(c.matches.length).toBeLessThan(matches.length)
      expect(c.note).toContain('more matches')
    })

    it('preserves truncated flag from original result', () => {
      const matches = Array.from({ length: 100 }, (_, i) => ({
        line: i + 1,
        content: `line ${i + 1}`,
        is_match: true
      }))

      const result = {
        matches,
        count: 50,
        totalMatchCount: 200,
        truncated: true,
        pattern: 'test',
        path: '/src/file.ts'
      }

      const { compact } = compactToolResult('grepFile', result)
      expect((compact as any).truncated).toBe(true)
    })
  })

  // ---------------------------------------------------------------
  // AC-04: readFileLines compaction
  // ---------------------------------------------------------------
  describe('readFileLines', () => {
    it('passes through small line ranges', () => {
      const content = Array.from({ length: 20 }, (_, i) => `${i + 1}│line ${i + 1}`).join('\n')
      const result = {
        content,
        path: '/src/file.ts',
        startLine: 1,
        endLine: 20,
        totalLines: 100,
        requestedLines: 20
      }

      const { wasCompacted } = compactToolResult('readFileLines', result)
      expect(wasCompacted).toBe(false)
    })

    it('compacts large line ranges', () => {
      const content = Array.from({ length: 200 }, (_, i) => `${i + 1}│line ${i + 1}`).join('\n')
      const result = {
        content,
        path: '/src/file.ts',
        startLine: 1,
        endLine: 200,
        totalLines: 500,
        requestedLines: 200
      }

      const { compact, wasCompacted } = compactToolResult('readFileLines', result)
      expect(wasCompacted).toBe(true)

      const c = compact as any
      expect(c.compacted).toBe(true)
      expect(c.note).toContain('omitted')
      expect(c.content.split('\n').length).toBeLessThan(200)
    })
  })

  // ---------------------------------------------------------------
  // AC-05: readFile compaction
  // ---------------------------------------------------------------
  describe('readFile', () => {
    it('passes through small file content', () => {
      const result = {
        content: 'const x = 1\nexport default x',
        path: '/src/small.ts'
      }
      const { wasCompacted } = compactToolResult('readFile', result)
      expect(wasCompacted).toBe(false)
    })

    it('compacts large file content', () => {
      const content = 'x'.repeat(READ_FILE_MAX_CONTENT_CHARS + 2000)
      const result = { content, path: '/src/large.ts' }

      const { compact, wasCompacted } = compactToolResult('readFile', result)
      expect(wasCompacted).toBe(true)

      const c = compact as any
      expect(c.compacted).toBe(true)
      expect(c.content.length).toBeLessThan(content.length)
      expect(c.note).toContain('lines')
    })
  })

  // ---------------------------------------------------------------
  // AC-06: terminal_exec compaction
  // ---------------------------------------------------------------
  describe('terminal_exec', () => {
    it('passes through small terminal output', () => {
      const result = {
        success: true,
        output: 'hello world',
        exitCode: 0,
        sessionId: 's1',
        command: 'echo hello'
      }
      const { wasCompacted } = compactToolResult('terminal_exec', result)
      expect(wasCompacted).toBe(false)
    })

    it('compacts large noisy terminal output with head+tail', () => {
      const result = {
        success: true,
        // Must exceed COMPACT_THRESHOLD_CHARS (~1500) to enter the compactor
        output: 'START\n' + 'x'.repeat(5000) + '\nEND_ERROR_LINE',
        exitCode: 1,
        sessionId: 's1',
        commandId: 'c1',
        command: 'npm test',
        timedOut: false,
        outputTruncated: false,
        startedAt: new Date().toISOString(),
        endedAt: new Date().toISOString()
      }

      const { compact, wasCompacted } = compactToolResult('terminal_exec', result, {
        command: 'npm test'
      })
      expect(wasCompacted).toBe(true)

      const c = compact as any
      expect(c.compacted).toBe(true)
      expect(c.output.length).toBeLessThan(result.output.length)
      expect(c.output).toContain('truncated')
      expect(c.output).toContain('START')
      expect(c.output).toContain('END_ERROR_LINE')
      expect(c.truncationFamily).toBe('noisy')
      // Metadata preserved
      expect(c.exitCode).toBe(1)
      expect(c.sessionId).toBe('s1')
      expect(c.command).toBe('npm test')
    })

    it('allows larger interactive SQL dumps before truncating', () => {
      const mid = 'row\n'.repeat(400) // well over old 600-char cap
      const result = {
        success: true,
        output: 'TABLE\tCOLS\n' + mid + 'mysql>',
        exitCode: 0,
        sessionId: 's1',
        command: 'SHOW TABLES;',
        currentPrompt: 'mysql>',
        isInteractivePrompt: true
      }

      const { compact, wasCompacted } = compactToolResult('terminal_exec', result, {
        command: 'SHOW TABLES;'
      })

      // Either passes through (under interactive budget) or keeps a large head+tail
      if (wasCompacted) {
        const c = compact as any
        expect(c.truncationFamily).toBe('interactive')
        expect(c.output.length).toBeGreaterThan(TERMINAL_MAX_OUTPUT_CHARS)
        expect(c.output).toContain('mysql>')
      } else {
        expect(String((compact as any).output ?? result.output).length).toBeGreaterThan(600)
      }
    })
  })

  // ---------------------------------------------------------------
  // AC-09: No compactor for unknown tools
  // ---------------------------------------------------------------
  it('returns wasCompacted=false for tools without a compactor', () => {
    const bigResult = { data: 'x'.repeat(5000) }
    const { wasCompacted } = compactToolResult('someUnknownTool', bigResult)
    expect(wasCompacted).toBe(false)
  })

  // ---------------------------------------------------------------
  // hasCompactor
  // ---------------------------------------------------------------
  describe('hasCompactor', () => {
    it('returns true for registered tools', () => {
      expect(hasCompactor('searchCode')).toBe(true)
      expect(hasCompactor('grepFile')).toBe(true)
      expect(hasCompactor('readFileLines')).toBe(true)
      expect(hasCompactor('readFile')).toBe(true)
      expect(hasCompactor('terminal_exec')).toBe(true)
    })

    it('returns false for unregistered tools', () => {
      expect(hasCompactor('gitDiff')).toBe(false)
      expect(hasCompactor('editFile')).toBe(false)
      expect(hasCompactor('rankFilesBySize')).toBe(true)
      expect(hasCompactor('getFileOutline')).toBe(true)
      expect(hasCompactor('unknownTool')).toBe(false)
    })
  })

  describe('rankFilesBySize', () => {
    it('compacts large ranking results by keeping only the top entries', () => {
      const largeFiles = Array.from({ length: 20 }, (_, index) => ({
        path: `src/main/agent/execution/features/module-${index}/handlers/tool-dispatch-part-${index}.ts`,
        lines: 900 - index,
        bytes: 12000
      }))
      const result = {
        directory: 'src',
        scanned_files: 240,
        threshold_lines: 400,
        total_large_files: 20,
        large_files: largeFiles,
        guidance: 'Use getFileOutline on top candidates.'
      }

      const { compact, wasCompacted } = compactToolResult('rankFilesBySize', result)
      expect(wasCompacted).toBe(true)

      const c = compact as Record<string, unknown>
      expect(c.compacted).toBe(true)
      expect((c.large_files as unknown[]).length).toBe(RANK_FILES_MAX_IN_SUMMARY)
      expect(String(c.note)).toContain('omitted')
    })
  })

  describe('getFileOutline', () => {
    it('compacts outlines with many symbols', () => {
      const symbols = Array.from({ length: 40 }, (_, index) => ({
        line: index + 1,
        kind: 'function',
        name: `fn${index}`
      }))
      const result = {
        path: 'src/main/agent/execution/tool-dispatch.ts',
        total_lines: 1552,
        symbols
      }

      const { compact, wasCompacted } = compactToolResult('getFileOutline', result)
      expect(wasCompacted).toBe(true)

      const c = compact as Record<string, unknown>
      expect(c.compacted).toBe(true)
      expect((c.symbols as unknown[]).length).toBe(FILE_OUTLINE_MAX_SYMBOLS_IN_SUMMARY)
      expect(c.symbol_count).toBe(40)
    })
  })

  // ---------------------------------------------------------------
  // AC-01: Compact result always has `compacted: true` marker
  // ---------------------------------------------------------------
  it('adds compacted=true marker to all compacted results', () => {
    const files = Array.from(
      { length: 50 },
      (_, i) => `/src/components/features/module-${i}/handlers.ts`
    )
    const bigResult = {
      files,
      pattern: 'test',
      count: 50,
      guidance:
        'Use grepFile only for matched files where exact lines or surrounding context are needed.'
    }

    const { compact, wasCompacted } = compactToolResult('searchCode', bigResult)
    expect(wasCompacted).toBe(true)
    expect((compact as any).compacted).toBe(true)
  })

  // ---------------------------------------------------------------
  // AC-01: 20% minimum savings threshold
  // ---------------------------------------------------------------
  it('returns original if compact form saves less than 20%', () => {
    // A result that is barely over the threshold and the compactor
    // won't reduce it much
    const result = {
      files: ['a.ts'],
      pattern: 'x',
      count: 1,
      guidance: 'x'.repeat(COMPACT_THRESHOLD_CHARS) // just over threshold
    }

    const { wasCompacted } = compactToolResult('searchCode', result)
    // searchCode compactor only truncates file list; with 1 file,
    // the savings are minimal — should fall back to no compaction
    expect(wasCompacted).toBe(false)
  })
})
