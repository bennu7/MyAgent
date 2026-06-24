import { describe, expect, it } from 'vitest'
import { resolveVisualPlaceholderState } from '../RichFenceBlock'

describe('resolveVisualPlaceholderState', () => {
  it('keeps partial visual state only while the message is still streaming', () => {
    expect(
      resolveVisualPlaceholderState({
        renderState: 'recovering_visual',
        isStreaming: true,
        isFenceComplete: false,
        visualState: 'partial_streaming_visual'
      })
    ).toBe('partial_streaming_visual')

    expect(
      resolveVisualPlaceholderState({
        renderState: 'recovering_visual',
        isStreaming: false,
        isFenceComplete: false,
        visualState: 'partial_streaming_visual'
      })
    ).toBe('recovering_visual')
  })
})
