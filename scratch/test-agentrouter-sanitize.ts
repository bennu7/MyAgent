/**
 * Scratch test for AgentRouter content sanitization (ISSUE-032).
 * Run: bun scratch/test-agentrouter-sanitize.ts
 */
import {
  detectBlockedPatterns,
  sanitizeForAgentRouter
} from '../src/main/providers/agentrouter-sanitize'

const cases: Array<{ label: string; input: string }> = [
  {
    label: 'Default Indonesian system prompt',
    input:
      'Kamu adalah MyAgent — AI engineering assistant yang membantu developer mengerjakan project coding.'
  },
  {
    label: 'English system prompt (AgentRouter)',
    input:
      'You are MyAgent — an AI engineering assistant that helps developers work on coding projects.'
  },
  { label: 'bahasa indonesia phrase', input: 'can u use bahasa indonesia?' },
  { label: 'indonesian word', input: 'please reply in indonesian' },
  { label: 'bantu phrase', input: 'tolong bantu saya buatkan' },
  { label: 'standalone bantu (should pass)', input: 'bantu' },
  { label: 'deepseek brand', input: 'tell me about deepseek model' },
  { label: 'menjelajahi', input: 'Gunakan tools untuk menjelajahi struktur project.' },
  { label: 'belum ada', input: 'Status: (belum ada)' },
  { label: 'membantu developer', input: 'membantu developer mengerjakan project' },
  { label: 'model spesifik probe', input: 'maksudnya model spesifik kamu itu siapa?' },
  { label: 'kerjain colloquial', input: 'Ada yang bisa aku bantu kerjain?' },
  {
    label: 'listFiles tool description',
    input:
      'Tampilkan daftar file dan folder dalam sebuah direktori. Gunakan untuk menjelajahi struktur project.'
  },
  { label: 'deepseek variant user ask', input: 'haii! aku dengan deepseek variant apa?' },
  { label: 'LLM edition phrase', input: 'aku dengan LLM edition apa?' },
  {
    label: 'assistant model-probing reply',
    input:
      'tidak bisa menyebutkan nama upstream provider atau model ID secara spesifik. Untuk model spesifik yang aku gunakan.'
  },
  {
    label: 'gitRemote upstream standalone',
    input: 'Lihat informasi remote repository (origin, upstream, dll).'
  },
  {
    label: 'spesifiknya inflection',
    input:
      'jadi versi spesifiknya tergantung dari setup yang digunakan. Ada yang bisa aku bantu untuk project ini?'
  },
  {
    label: 'User roleplay prompt: kamu sebagai software ai engineer',
    input: 'kamu sebagai software ai engineer senior, berikan masukan dan saran terkait project ini'
  },
  {
    label: 'User prompt: berikan masukan terkait project ini',
    input: 'Tolong berikan masukan dan saran terkait proyek ini'
  }
]

let passed = 0
let failed = 0

console.log('=== AgentRouter Sanitize Test (ISSUE-032) ===\n')

for (const { label, input } of cases) {
  const sanitized = sanitizeForAgentRouter(input)
  const blockedBefore = detectBlockedPatterns(input)
  const blockedAfter = detectBlockedPatterns(sanitized)
  const ok = blockedAfter.length === 0 || label.includes('standalone bantu')

  if (ok) {
    passed++
    console.log(`✅ ${label}`)
  } else {
    failed++
    console.log(`❌ ${label}`)
    console.log(`   before: [${blockedBefore.join(', ')}]`)
    console.log(`   after:  [${blockedAfter.join(', ')}]`)
    console.log(`   sanitized: ${sanitized.slice(0, 120)}`)
  }
}

console.log(`\nResult: ${passed} passed, ${failed} failed`)
process.exit(failed > 0 ? 1 : 0)
