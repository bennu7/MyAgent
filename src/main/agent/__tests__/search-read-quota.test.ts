import { describe, expect, it } from 'vitest'
import { classifyTaskIntent, resolveSearchReadQuota, stableStringify } from '../search-read-quota'

describe('classifyTaskIntent', () => {
  it('identifies explicit_audit tasks correctly', () => {
    expect(classifyTaskIntent('lakukan security audit pada codebase')).toBe('explicit_audit')
    expect(classifyTaskIntent('vulnerability check for safety-tools')).toBe('explicit_audit')
    expect(classifyTaskIntent('apakah ada celah keamanan di filesystem?')).toBe('explicit_audit')
  })

  it('identifies large_refactor tasks correctly', () => {
    expect(classifyTaskIntent('refactor ipc.ts into multiple domain routers')).toBe(
      'large_refactor'
    )
    expect(classifyTaskIntent('pecah file agent-runtime menjadi sub-modul')).toBe('large_refactor')
    expect(classifyTaskIntent('modularisasi database repository')).toBe('large_refactor')
  })

  it('identifies debugging tasks correctly', () => {
    expect(classifyTaskIntent('debug build error: cannot find module safe-storage')).toBe(
      'debugging'
    )
    expect(classifyTaskIntent('kenapa test-agentrouter-sanitize fail?')).toBe('debugging')
    expect(classifyTaskIntent('app crash on startup with stacktrace')).toBe('debugging')
  })

  it('identifies targeted_edit tasks correctly', () => {
    expect(classifyTaskIntent('tambahkan test case di web-tools.test.ts')).toBe('targeted_edit')
    expect(classifyTaskIntent('ubah background-color pada ModelDropdown.tsx')).toBe('targeted_edit')
    expect(classifyTaskIntent('perbaiki typo di system-prompt-service')).toBe('targeted_edit')
  })

  it('identifies codebase_analysis tasks correctly', () => {
    expect(classifyTaskIntent('jelaskan arsitektur project ini')).toBe('codebase_analysis')
    expect(classifyTaskIntent('analisis alur kerja di main process')).toBe('codebase_analysis')
    expect(classifyTaskIntent('review arsitektur dari DB migrations')).toBe('codebase_analysis')
  })

  it('handles false-positives and defaults to simple_question', () => {
    // standalone "jelaskan" is simple_question
    expect(classifyTaskIntent('jelaskan apa itu React')).toBe('simple_question')
    // standalone "security" settings label is targeted_edit
    expect(classifyTaskIntent('update security settings label')).toBe('targeted_edit')
    // simple prompt without keywords
    expect(classifyTaskIntent('halo MyAgent')).toBe('simple_question')
  })
})

describe('resolveSearchReadQuota', () => {
  it('returns corresponding quota by task type', () => {
    const res = resolveSearchReadQuota({
      prompt: 'jelaskan arsitektur project ini',
      maxSteps: 50
    })
    expect(res.taskType).toBe('codebase_analysis')
    expect(res.quota).toBe(20)
  })

  it('caps quota by maxSteps if maxSteps is smaller', () => {
    const res = resolveSearchReadQuota({
      prompt: 'jelaskan arsitektur project ini',
      maxSteps: 8
    })
    expect(res.quota).toBe(8)
    expect(res.reason).toContain('Capped by maxSteps')
  })

  it('caps quota by global hard cap', () => {
    const res = resolveSearchReadQuota({
      prompt: 'security audit codebase',
      maxSteps: 100
    })
    expect(res.quota).toBe(30) // explicit_audit is 30, capped by MAX_SEARCH_READ_HARD_CAP
  })
})

describe('stableStringify', () => {
  it('normalizes object keys sorting deterministically', () => {
    const objA = { query: 'abc', path: '.' }
    const objB = { path: '.', query: 'abc' }

    expect(stableStringify(objA)).toBe(stableStringify(objB))
    expect(stableStringify(objA)).toBe('{"path":".","query":"abc"}')
  })

  it('handles nested objects and arrays correctly', () => {
    const objA = { z: [1, { b: 2, a: 1 }], y: 'test' }
    const objB = { y: 'test', z: [1, { a: 1, b: 2 }] }

    expect(stableStringify(objA)).toBe(stableStringify(objB))
  })
})
