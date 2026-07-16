import { describe, expect, it } from 'vitest'
import {
  classifyTaskIntent,
  extractExplicitFileMentions,
  resolveSearchReadQuota,
  stableStringify
} from '../runtime/model-routing'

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
    expect(
      classifyTaskIntent(
        'analisa struktur folder src/main/agent lalu buatkan visualisasi flow agent ini seperti apa'
      )
    ).toBe('codebase_analysis')
    expect(
      classifyTaskIntent(
        'cek git diff dan git status untuk perubahan source code ini lalu buatkan review singkat'
      )
    ).toBe('codebase_analysis')
    expect(
      classifyTaskIntent(
        'periksa perubahan source code ini dan bandingkan refactor lewat git diff, lalu jelaskan hasilnya'
      )
    ).toBe('codebase_analysis')
    expect(
      classifyTaskIntent(
        'periksa pada folder src apakah ada file gede? jika ada rencana refactor seperti apa sebaiknya?'
      )
    ).toBe('large_file_audit')
    expect(classifyTaskIntent('refactor ipc.ts into multiple domain routers')).toBe(
      'large_refactor'
    )
    expect(
      classifyTaskIntent(
        'check the src folder for large files — what refactor plan would you recommend?'
      )
    ).toBe('large_file_audit')
    expect(
      classifyTaskIntent('inspect src directory and suggest how to refactor large files')
    ).toBe('large_file_audit')
  })

  it('identifies greenfield scaffold tasks before broad analysis fallback', () => {
    expect(classifyTaskIntent('implement PRD.md ini jadi project MVP dari nol')).toBe(
      'greenfield_scaffold'
    )
    expect(classifyTaskIntent('buat aplikasi dari PRD dan setup monorepo awal')).toBe(
      'greenfield_scaffold'
    )
  })

  it('identifies bounded file analysis when prompt names a few explicit files', () => {
    expect(
      classifyTaskIntent(
        'analisa apakah login page angular ini @[src/app/components/login/login.component.html] dan @[src/app/components/login/login.component.ts] ini role nya static adalah dpp?'
      )
    ).toBe('bounded_file_analysis')
  })

  it('keeps bounded file analysis when project wording only provides context', () => {
    expect(
      classifyTaskIntent('di project ini analisa @[src/app/components/login/login.component.ts]')
    ).toBe('bounded_file_analysis')
  })

  it('keeps import tracing prompts bounded so expansion remains evidence-driven', () => {
    expect(
      classifyTaskIntent(
        'analisa @[src/app/components/login/login.component.ts] lalu trace dependency import service login nya'
      )
    ).toBe('bounded_file_analysis')
  })

  it('handles false-positives and defaults to simple_question', () => {
    // standalone "jelaskan" is simple_question
    expect(classifyTaskIntent('jelaskan apa itu React')).toBe('simple_question')
    // standalone "security" settings label is targeted_edit
    expect(classifyTaskIntent('update security settings label')).toBe('targeted_edit')
    // explicit file creation remains a mutation task
    expect(classifyTaskIntent('buat file visualisasi-flow.md di src/docs')).toBe('targeted_edit')
    // simple prompt without keywords
    expect(classifyTaskIntent('halo MyAgent')).toBe('simple_question')
  })
})

describe('resolveSearchReadQuota', () => {
  it('returns corresponding quota and recommendedTier by task type', () => {
    const res = resolveSearchReadQuota({
      prompt: 'jelaskan arsitektur project ini',
      maxSteps: 100
    })
    expect(res.taskType).toBe('codebase_analysis')
    expect(res.quota).toBe(75)
    expect(res.recommendedTier).toBe('powerful')

    const res2 = resolveSearchReadQuota({
      prompt: 'halo MyAgent',
      maxSteps: 50
    })
    expect(res2.taskType).toBe('simple_question')
    expect(res2.recommendedTier).toBe('fast')

    const res3 = resolveSearchReadQuota({
      prompt: 'tambahkan test case baru',
      maxSteps: 50
    })
    expect(res3.taskType).toBe('targeted_edit')
    expect(res3.recommendedTier).toBe('standard')

    const res4 = resolveSearchReadQuota({
      prompt: 'implement PRD.md ini jadi project MVP dari nol',
      maxSteps: 50
    })
    expect(res4.taskType).toBe('greenfield_scaffold')
    expect(res4.quota).toBe(25)
    expect(res4.recommendedTier).toBe('powerful')
  })

  it('caps quota by maxSteps if maxSteps is smaller', () => {
    const res = resolveSearchReadQuota({
      prompt: 'jelaskan arsitektur project ini',
      maxSteps: 8
    })
    expect(res.quota).toBe(8)
    expect(res.reason).toContain('Capped by maxSteps')
    expect(res.recommendedTier).toBe('powerful')
  })

  it('caps quota by global hard cap', () => {
    const res = resolveSearchReadQuota({
      prompt: 'security audit codebase',
      maxSteps: 100
    })
    expect(res.quota).toBe(100) // explicit_audit is 100, capped by MAX_SEARCH_READ_HARD_CAP
    expect(res.recommendedTier).toBe('powerful')
  })

  it('assigns large_file_audit quota and powerful tier', () => {
    const res = resolveSearchReadQuota({
      prompt: 'check the src folder for large files and suggest a refactor plan',
      maxSteps: 100
    })
    expect(res.taskType).toBe('large_file_audit')
    expect(res.quota).toBe(75)
    expect(res.recommendedTier).toBe('powerful')
  })

  it('scopes bounded file analysis quota to explicit files plus a small buffer', () => {
    const res = resolveSearchReadQuota({
      prompt:
        'analisa apakah login page angular ini @[src/app/components/login/login.component.html] dan @[src/app/components/login/login.component.ts] ini role nya static adalah dpp?',
      maxSteps: 50
    })

    expect(res.taskType).toBe('bounded_file_analysis')
    expect(res.quota).toBe(4)
    expect(res.recommendedTier).toBe('fast')
  })
})

describe('extractExplicitFileMentions', () => {
  it('extracts bracketed and plain file paths from prompts', () => {
    expect(
      extractExplicitFileMentions(
        'cek @[src/app/login.component.ts] dan src/app/login.component.html'
      )
    ).toEqual(['src/app/login.component.ts', 'src/app/login.component.html'])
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

const SNAPSHOT_PROMPTS = [
  'halo MyAgent, apa kabar?',
  'jelaskan perbedaan Antara typescript dan javascript',
  'buatkan file src/main/utils.ts yang berisi helper string capitalization',
  'debug error TypeError: Cannot read properties of undefined (reading "map") di src/main/agent/agent-runtime.ts',
  'lakukan audit keamanan pada codebase untuk mendeteksi kerentanan SQL injection',
  'pecah class AgentRuntime di src/main/agent/agent-runtime.ts menjadi beberapa sub-modul kecil agar lebih maintainable',
  'update background warna tombol utama di src/renderer/src/components/chat/ChatInputBar.tsx menjadi biru',
  'apa itu better-sqlite3?',
  'bagaimana cara kerja electron IPC?',
  'perbaiki logic parsing JSON di src/main/ipc/settings-ipc.ts agar tidak crash saat menerima payload rusak',
  'tulis unit test komprehensif untuk git-tools.ts',
  'jelaskan arsitektur data flow dari renderer ke main process pada project ini',
  'restructure folder structure dari packages/shared agar lebih modular',
  'vulnerability check for current dependency packages',
  'review security system pada file db.ts',
  'scan security leaks in env variables',
  'pecah file db.ts agar logic migrations terpisah',
  'modularisasi parser markdown',
  'kenapa runtime test fail?',
  'app crash on startup with stacktrace',
  'exception thrown at line 200 of ipc.ts',
  'tambah column attachments di table conversations',
  'buat file schema.sql baru',
  'update package.json dependencies',
  'explore directory src/main/providers'
]

describe('classifyTaskIntent stability snapshot', () => {
  it('matches classification snapshots', () => {
    const results = SNAPSHOT_PROMPTS.map((prompt) => {
      const taskType = classifyTaskIntent(prompt)
      const res = resolveSearchReadQuota({ prompt, maxSteps: 50 })
      return {
        prompt,
        taskType,
        recommendedTier: res.recommendedTier
      }
    })
    expect(results).toMatchSnapshot()
  })
})
