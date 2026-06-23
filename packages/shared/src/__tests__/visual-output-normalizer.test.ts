import { describe, expect, it } from 'vitest'
import { normalizeRichVisualOutput } from '../visual-output-normalizer'

describe('normalizeRichVisualOutput', () => {
  it('normalizes pseudo tool Mermaid markup into a canonical fence', () => {
    const input = [
      'Penjelasan singkat.',
      '<tool_call><function=mermaid>',
      'flowchart TD',
      'A --> B',
      '</tool_call>'
    ].join('\n')

    expect(normalizeRichVisualOutput(input)).toContain('```mermaid\nflowchart TD\nA --> B\n```')
  })

  it('drops leading prose inside recovered Mermaid payloads', () => {
    const input = [
      '<function=mermaid>',
      'Berikut diagramnya:',
      'flowchart TD',
      'Start --> End',
      '</function>'
    ].join('\n')

    expect(normalizeRichVisualOutput(input)).toBe(
      ['```mermaid', 'flowchart TD', 'Start --> End', '```'].join('\n')
    )
  })

  it('repairs inline visual fences without touching the payload', () => {
    const input = '```chart { "version": 1, "type": "bar", "labels": [], "datasets": [] }'

    expect(normalizeRichVisualOutput(input)).toBe(
      ['```chart', '{ "version": 1, "type": "bar", "labels": [], "datasets": [] }'].join('\n')
    )
  })

  it('does not modify ordinary non-visual code blocks', () => {
    const input = ['```ts', '<tool_call><function=mermaid>', '```'].join('\n')
    expect(normalizeRichVisualOutput(input)).toBe(input)
  })
})
