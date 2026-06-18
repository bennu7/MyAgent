import { describe, expect, it } from 'vitest'
import { extractRichFenceStates } from '../rich-fence-state'

describe('extractRichFenceStates', () => {
  it('marks a rich fence incomplete until its closing delimiter arrives', () => {
    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B')).toEqual([
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: false,
        startLine: 1
      }
    ])

    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B\n```')).toEqual([
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: true,
        startLine: 1,
        endLine: 4
      }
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
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: true,
        startLine: 1,
        endLine: 4
      },
      {
        id: 'chart:6',
        language: 'chart',
        isComplete: false,
        startLine: 6
      }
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

    expect(extractRichFenceStates(content)).toEqual([
      {
        id: 'chartjs:6',
        language: 'chartjs',
        isComplete: true,
        startLine: 6,
        endLine: 8
      }
    ])
  })

  it('requires a closing fence with the same marker and sufficient length', () => {
    const content = ['````mermaid', 'flowchart TD', 'A --> B', '```', '~~~'].join('\n')

    expect(extractRichFenceStates(content)).toEqual([
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: false,
        startLine: 1
      }
    ])
  })

  it('keeps completed fence identity stable when later response text is appended', () => {
    const completedFence = ['Intro', '```mermaid', 'flowchart TD', 'A --> B', '```'].join('\n')
    const beforeAppend = extractRichFenceStates(completedFence)
    const afterAppend = extractRichFenceStates(`${completedFence}\n\nMore streamed explanation`)

    expect(afterAppend[0]).toEqual(beforeAppend[0])
  })
})
