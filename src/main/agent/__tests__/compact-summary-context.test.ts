import { describe, expect, it } from 'vitest'
import {
  addProjectRootToSummary,
  extractProjectRootFromSystemPrompt
} from '../../../../packages/shared/src/compact-summary'

describe('compact summary project context', () => {
  it('extracts the configured project root from localized system prompts', () => {
    const systemPrompt = [
      '## Project Aktif',
      '- Nama: MyAgent',
      '- Path: /Users/example/MyAgent'
    ].join('\n')

    expect(extractProjectRootFromSystemPrompt(systemPrompt)).toBe('/Users/example/MyAgent')
  })

  it('prepends deterministic project-root guidance to compacted summaries', () => {
    const summary = addProjectRootToSummary(
      '## Goal\nContinue the refactor.',
      '/Users/example/MyAgent'
    )

    expect(summary).toContain('## Project Context')
    expect(summary).toContain('- Project root: /Users/example/MyAgent')
    expect(summary).toContain('Do not scan from "." or "/"')
    expect(summary).toContain('## Goal\nContinue the refactor.')
  })

  it('keeps summaries unchanged when no project root is available', () => {
    expect(addProjectRootToSummary('  Summary body  ', null)).toBe('Summary body')
  })
})
