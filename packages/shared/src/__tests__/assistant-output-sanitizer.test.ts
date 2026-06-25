import { describe, expect, it } from 'vitest'
import { sanitizeAssistantOutput } from '../assistant-output-sanitizer'

describe('sanitizeAssistantOutput', () => {
  it('removes pseudo non-visual tool call markup emitted as assistant text', () => {
    const input = [
      'Saya kirimkan konfirmasi "y":',
      '<tool_call>',
      '<function=terminal_send_input>',
      '<parameter=data>y</parameter>',
      '</function>',
      '</tool_call>'
    ].join('\n')

    const output = sanitizeAssistantOutput(input)

    expect(output).toContain('Saya kirimkan konfirmasi')
    expect(output).toContain('Internal tool-call markup was removed')
    expect(output).not.toContain('<tool_call>')
    expect(output).not.toContain('terminal_send_input')
  })

  it('keeps visual pseudo tool calls recoverable as rich fences', () => {
    const input = ['<tool_call><function=mermaid>', 'flowchart TD', 'A --> B', '</tool_call>'].join(
      '\n'
    )

    expect(sanitizeAssistantOutput(input)).toContain('```mermaid\nflowchart TD\nA --> B\n```')
  })
})
