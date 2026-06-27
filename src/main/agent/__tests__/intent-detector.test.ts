import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetLatestActiveCheckpoint = vi.fn()
vi.mock('../checkpoint/checkpoint-manager', () => ({
  checkpointManager: {
    getLatestActiveCheckpoint: (...args: any[]) => mockGetLatestActiveCheckpoint(...args)
  }
}))

import { intentDetector } from '../checkpoint/intent-detector'

describe('IntentDetector', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('detects continue intent on explicit keyword', async () => {
    mockGetLatestActiveCheckpoint.mockResolvedValue({ id: 'ckpt-1' })
    const result = await intentDetector.detectIntent('lanjutin', 'session-1')
    expect(result.detected).toBe(true)
    expect(result.action).toBe('continue')
    expect(result.checkpointId).toBe('ckpt-1')
  })

  it('detects discard intent on explicit keyword', async () => {
    const result = await intentDetector.detectIntent('buang checkpoint', 'session-1')
    expect(result.detected).toBe(true)
    expect(result.action).toBe('discard')
  })

  it('avoids implicit continue for short negation/negative keywords even if checkpoint exists', async () => {
    mockGetLatestActiveCheckpoint.mockResolvedValue({ id: 'ckpt-1' })

    // Short negative keywords
    const negatives = ['no', 'stop', 'batal', 'tidak', 'jangan', 'cancel', 'exit']
    for (const neg of negatives) {
      const result = await intentDetector.detectIntent(neg, 'session-1')
      expect(result.detected).toBe(false)
      expect(result.action).toBe('none')
    }
  })

  it('allows implicit continue for generic short inputs if checkpoint exists and not negative', async () => {
    mockGetLatestActiveCheckpoint.mockResolvedValue({ id: 'ckpt-1' })
    const result = await intentDetector.detectIntent('ok', 'session-1')
    expect(result.detected).toBe(true)
    expect(result.action).toBe('continue')
    expect(result.checkpointId).toBe('ckpt-1')
  })
})
