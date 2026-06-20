import { describe, expect, it, beforeEach } from 'vitest'
import { HostHealthTracker } from '../model/host-health-tracker'

describe('HostHealthTracker', () => {
  let tracker: HostHealthTracker

  beforeEach(() => {
    tracker = new HostHealthTracker()
  })

  it('should assume a host is healthy by default when no history is present', () => {
    expect(tracker.isHostHealthy('test-provider')).toBe(true)
  })

  it('should assume a host is healthy if it has fewer than 3 calls recorded', () => {
    tracker.recordCall('test-provider', 500, false)
    tracker.recordCall('test-provider', 400, false)
    expect(tracker.isHostHealthy('test-provider')).toBe(true)
  })

  it('should flag a host as unhealthy if the success rate is below 70% (evaluated after at least 3 calls)', () => {
    // 1 success, 2 failures = 33% success rate
    tracker.recordCall('test-provider', 200, true)
    tracker.recordCall('test-provider', 200, false)
    tracker.recordCall('test-provider', 200, false)
    expect(tracker.isHostHealthy('test-provider')).toBe(false)
  })

  it('should flag a host as healthy if success rate is at least 70%', () => {
    // 3 successes, 1 failure = 75% success rate
    tracker.recordCall('test-provider', 200, true)
    tracker.recordCall('test-provider', 200, true)
    tracker.recordCall('test-provider', 200, true)
    tracker.recordCall('test-provider', 200, false)
    expect(tracker.isHostHealthy('test-provider')).toBe(true)
  })

  it('should flag a host as unhealthy (degraded) if average response time of last calls exceeds 15 seconds', () => {
    // All calls successful, but very slow: average = 16 seconds (16000ms)
    tracker.recordCall('test-provider', 16000, true)
    tracker.recordCall('test-provider', 16000, true)
    tracker.recordCall('test-provider', 16000, true)
    expect(tracker.isHostHealthy('test-provider')).toBe(false)
  })

  it('should reset host health history when clearHistory is called', () => {
    tracker.recordCall('test-provider', 200, false)
    tracker.recordCall('test-provider', 200, false)
    tracker.recordCall('test-provider', 200, false)
    expect(tracker.isHostHealthy('test-provider')).toBe(false)

    tracker.clearHistory('test-provider')
    expect(tracker.isHostHealthy('test-provider')).toBe(true)
  })
})
