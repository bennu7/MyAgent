import { describe, expect, it } from 'vitest'
import { extractRichFenceStates } from '../rich-fence-state'

describe('extractRichFenceStates', () => {
  it('marks a rich fence incomplete until its closing delimiter arrives', () => {
    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B')).toEqual([
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: false,
        startLine: 1,
        visualState: 'partial_streaming_visual'
      }
    ])

    expect(extractRichFenceStates('```mermaid\nflowchart TD\nA --> B\n```')).toEqual([
      {
        id: 'mermaid:1',
        language: 'mermaid',
        isComplete: true,
        startLine: 1,
        endLine: 4,
        visualState: 'recovering_visual'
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
        endLine: 4,
        visualState: 'recovering_visual'
      },
      {
        id: 'chart:6',
        language: 'chart',
        isComplete: false,
        startLine: 6,
        visualState: 'partial_streaming_visual'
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
        endLine: 8,
        visualState: 'recovering_visual'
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
        startLine: 1,
        visualState: 'partial_streaming_visual'
      }
    ])
  })

  it('keeps completed fence identity stable when later response text is appended', () => {
    const completedFence = ['Intro', '```mermaid', 'flowchart TD', 'A --> B', '```'].join('\n')
    const beforeAppend = extractRichFenceStates(completedFence)
    const afterAppend = extractRichFenceStates(`${completedFence}\n\nMore streamed explanation`)

    expect(afterAppend[0]).toEqual(beforeAppend[0])
  })

  it('recovers pseudo tool-call visual markup as a streaming visual candidate', () => {
    const content = ['Intro', '<tool_call><function=mermaid>', 'flowchart TD', 'A --> B'].join('\n')

    expect(extractRichFenceStates(content)).toEqual([
      {
        id: 'mermaid:2',
        language: 'mermaid',
        isComplete: false,
        startLine: 2,
        visualState: 'partial_streaming_visual'
      }
    ])
  })

  it('keeps multiple recovered visuals stable in source order', () => {
    const content = [
      'Penjelasan',
      '<function=mermaid>',
      'flowchart TD',
      'A --> B',
      '</function>',
      '',
      '<function=chart>',
      'Intro chart',
      '{',
      '"version": 1,',
      '"type": "bar",',
      '"labels": [],',
      '"datasets": []',
      '}',
      '</function>'
    ].join('\n')

    expect(extractRichFenceStates(content)).toEqual([
      {
        id: 'mermaid:2',
        language: 'mermaid',
        isComplete: true,
        startLine: 2,
        endLine: 5,
        visualState: 'recovering_visual'
      },
      {
        id: 'chart:7',
        language: 'chart',
        isComplete: true,
        startLine: 7,
        endLine: 14,
        visualState: 'recovering_visual'
      }
    ])
  })
})
