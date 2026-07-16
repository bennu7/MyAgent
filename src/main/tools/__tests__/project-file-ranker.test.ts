import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'fs'
import { join, resolve } from 'path'
import { rankProjectFilesBySize } from '../project-file-ranker'

describe('project-file-ranker', () => {
  const testRoot = resolve(__dirname, 'temp-ranker-test')

  beforeEach(() => {
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
    mkdirSync(testRoot, { recursive: true })
  })

  afterEach(() => {
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
  })

  it('ranks files by line count and excludes test files by default', () => {
    const auditDir = join(testRoot, 'audit-src')
    mkdirSync(auditDir, { recursive: true })
    writeFileSync(join(auditDir, 'small.ts'), 'export const small = 1\n')
    writeFileSync(join(auditDir, 'medium.ts'), `${'line\n'.repeat(450)}export const medium = 1\n`)
    writeFileSync(join(auditDir, 'large.ts'), `${'line\n'.repeat(900)}export const large = 1\n`)

    const testsDir = join(auditDir, '__tests__')
    mkdirSync(testsDir, { recursive: true })
    writeFileSync(join(testsDir, 'ignored.test.ts'), `${'t\n'.repeat(500)}`)

    const result = rankProjectFilesBySize({
      projectRoot: testRoot,
      directory: 'audit-src',
      minLines: 400,
      topN: 5,
      extensions: ['.ts']
    })

    expect(result.large_files).toEqual([
      { path: 'audit-src/large.ts', lines: 902, bytes: expect.any(Number) },
      { path: 'audit-src/medium.ts', lines: 452, bytes: expect.any(Number) }
    ])
    expect(result.total_large_files).toBe(2)
    expect(result.scanned_files).toBeGreaterThanOrEqual(3)
  })

  it('can include test files when excludeTests is false', () => {
    const auditDir = join(testRoot, 'audit-src')
    mkdirSync(auditDir, { recursive: true })
    writeFileSync(join(auditDir, 'medium.ts'), `${'line\n'.repeat(450)}export const medium = 1\n`)

    const testsDir = join(auditDir, '__tests__')
    mkdirSync(testsDir, { recursive: true })
    writeFileSync(join(testsDir, 'ignored.test.ts'), `${'t\n'.repeat(500)}`)

    const result = rankProjectFilesBySize({
      projectRoot: testRoot,
      directory: 'audit-src',
      minLines: 400,
      excludeTests: false,
      extensions: ['.ts']
    })

    expect(result.large_files.map((entry) => entry.path)).toContain(
      'audit-src/__tests__/ignored.test.ts'
    )
  })

  it('returns empty result when no files exceed threshold', () => {
    const auditDir = join(testRoot, 'audit-src')
    mkdirSync(auditDir, { recursive: true })
    writeFileSync(join(auditDir, 'small.ts'), 'export const small = 1\n')

    const result = rankProjectFilesBySize({
      projectRoot: testRoot,
      directory: 'audit-src',
      minLines: 400,
      extensions: ['.ts']
    })

    expect(result.large_files).toEqual([])
    expect(result.total_large_files).toBe(0)
  })

  it('throws when directory is outside project root', () => {
    expect(() =>
      rankProjectFilesBySize({
        projectRoot: testRoot,
        directory: '/etc',
        minLines: 400
      })
    ).toThrow()
  })
})
