import { describe, it, expect } from 'vitest'
import {
  detectBlockedPatterns,
  sanitizeForAgentRouter,
  stripDsml,
  trimToolResultForAgentRouter
} from '../agentrouter-sanitize'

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

describe('stripDsml', () => {
  it('should return empty/original if input is empty or has no DSML tags', () => {
    expect(stripDsml('')).toBe('')
    expect(stripDsml('Hello World')).toBe('Hello World')
  })

  it('should remove completed tool_calls blocks', () => {
    const input =
      'Hello < | DSML | | tool_calls> < | DSML | | invoke name="foo">... </ | DSML | | invoke> </ | DSML | | tool_calls> World'
    expect(stripDsml(input)).toBe('Hello  World')
  })

  it('should remove incomplete tool_calls blocks at the end', () => {
    const input = 'Hello < | DSML | | tool_calls> < | DSML | | invoke name="foo">...'
    expect(stripDsml(input)).toBe('Hello')
  })

  it('should remove full-width DSML tool markup emitted by OpenCode models', () => {
    const input =
      'Before <｜｜DSML｜｜tool_calls><｜｜DSML｜｜invoke name="readFile"></｜｜DSML｜｜invoke></｜｜DSML｜｜tool_calls> After'
    expect(stripDsml(input)).toBe('Before  After')
  })

  it('should remove remaining individual DSML tags', () => {
    const input = 'Hello < | DSML | | tag> World'
    expect(stripDsml(input)).toBe('Hello  World')
  })
})

describe('trimToolResultForAgentRouter', () => {
  it('should preserve content property and truncate string values if it exceeds maximum limit', () => {
    const largeContent = 'a'.repeat(9000)
    const input = { content: largeContent, path: '/test/file.txt' }
    const result = trimToolResultForAgentRouter(input) as Record<string, any>

    expect(result).toHaveProperty('content')
    expect(result).toHaveProperty('path')
    expect(result).toHaveProperty('truncated')
    expect(result.content.length).toBeLessThan(9000)
    expect(result.content).toContain('[content truncated, original characters: 9000]')
    expect(result.path).toBe('/test/file.txt')
  })

  it('should fallback to default preview representation if no content key is present', () => {
    const largePayload = { largeArray: 'a'.repeat(9000) }
    const result = trimToolResultForAgentRouter(largePayload) as Record<string, any>

    expect(result).not.toHaveProperty('largeArray')
    expect(result).toHaveProperty('truncated')
    expect(result).toHaveProperty('preview')
  })
})
