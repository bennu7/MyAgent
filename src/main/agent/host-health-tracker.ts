interface HostHistory {
  durations: number[] // Last 5 call durations in ms
  successes: boolean[] // Last 10 success/failure flags
}

export class HostHealthTracker {
  private history = new Map<string, HostHistory>()

  /**
   * Records the outcome of an LLM provider call.
   */
  public recordCall(providerId: string, durationMs: number, success: boolean): void {
    if (!this.history.has(providerId)) {
      this.history.set(providerId, { durations: [], successes: [] })
    }
    const hostHist = this.history.get(providerId)!

    // Add duration (limit to last 5)
    hostHist.durations.push(durationMs)
    if (hostHist.durations.length > 5) {
      hostHist.durations.shift()
    }

    // Add success flag (limit to last 10)
    hostHist.successes.push(success)
    if (hostHist.successes.length > 10) {
      hostHist.successes.shift()
    }
  }

  /**
   * Determines if a host provider is healthy based on call history.
   * If there are fewer than 3 calls recorded, it returns true by default.
   */
  public isHostHealthy(providerId: string): boolean {
    const hostHist = this.history.get(providerId)
    if (!hostHist) return true

    const totalCalls = hostHist.successes.length
    if (totalCalls < 3) return true

    const successCount = hostHist.successes.filter(Boolean).length
    const successRate = successCount / totalCalls

    if (successRate < 0.7) {
      return false
    }

    // Evaluate average response time
    if (hostHist.durations.length >= 3) {
      const sum = hostHist.durations.reduce((acc, d) => acc + d, 0)
      const avg = sum / hostHist.durations.length
      if (avg > 15000) {
        return false // Degraded if average response time > 15 seconds
      }
    }

    return true
  }

  /**
   * Clears the historical data for a specific provider.
   */
  public clearHistory(providerId: string): void {
    this.history.delete(providerId)
  }
}

export const hostHealthTracker = new HostHealthTracker()
