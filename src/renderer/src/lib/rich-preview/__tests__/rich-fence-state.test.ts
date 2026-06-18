import { describe, expect, it } from 'vitest'
import { extractRichFenceStates } from '../rich-fence-state'

describe('extractRichFenceStates', () => {
  it('marks a rich fence incomplete until its closing delimiter arrives', () => {
    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B')).toEqual([
      { language: 'mermaid', isComplete: false }
    ])

    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B\n```')).toEqual([
      { language: 'mermaid', isComplete: true }
    ])
  })

  it('tracks multiple rich fences independently in source order', () => {
    const content = [
      '```mermaid',
      'flowchart TD',
      'A --> B',
      '```',
      '',
      '```chart',
      '{"version":1,"type":"doughnut","labels":["A"],"datasets":[]}'
    ].join('\n')

    expect(extractRichFenceStates(content)).toEqual([
      { language: 'mermaid', isComplete: true },
      { language: 'chart', isComplete: false }
    ])
  })

  it('ignores delimiters inside non-rich fenced blocks', () => {
    const content = [
      '````typescript',
      '```mermaid',
      'flowchart TD',
      '```',
      '````',
      '~~~chartjs',
      '{"version":1}',
      '~~~'
    ].join('\n')

    expect(extractRichFenceStates(content)).toEqual([{ language: 'chartjs', isComplete: true }])
  })

  it('requires a closing fence with the same marker and sufficient length', () => {
    const content = ['````mermaid', 'flowchart TD', 'A --> B', '```', '~~~'].join('\n')

    expect(extractRichFenceStates(content)).toEqual([{ language: 'mermaid', isComplete: false }])
  })
})
