import { describe, it, expect } from 'vitest'
import { detectBlockedPatterns, sanitizeForAgentRouter } from '../agentrouter-sanitize'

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

describe('AgentRouter Sanitization (ISSUE-032)', () => {
  it.each(cases)('should sanitize or pass: $label', ({ input, label }) => {
    const sanitized = sanitizeForAgentRouter(input)
    const blockedAfter = detectBlockedPatterns(sanitized)

    // standalone bantu is explicitly allowed to pass even if detected
    const isAllowedStandalone = label.includes('standalone bantu')
    const isOk = blockedAfter.length === 0 || isAllowedStandalone

    expect(isOk).toBe(true)
  })
})
