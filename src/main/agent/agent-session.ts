/**
 * Represents an active agent execution instance.
 */
export interface ActiveExecution {
  /** Flag set to true when user cancels the execution. */
  cancelled: boolean
  /** Native abort controller used to abort ongoing API/fetch calls. */
  abortController: AbortController
  /** Optional parent run ID for worker executions. */
  parentRunId?: string
}

/**
 * Manages active agent executions and handles cancellation.
 */
export class AgentSessionManager {
  private activeExecutions = new Map<string, ActiveExecution>()

  /**
   * Registers a new active execution with an associated AbortController.
   */
  register(messageId: string, abortController: AbortController, parentRunId?: string): void {
    this.activeExecutions.set(messageId, { cancelled: false, abortController, parentRunId })
  }

  /**
   * Cancels an active execution by message ID, aborting any active requests.
   *
   * @param messageId Unique ID of the message run to cancel.
   * @returns true if an active execution was found and cancelled, false otherwise.
   */
  cancel(messageId: string): boolean {
    const execution = this.activeExecutions.get(messageId)
    let anyCancelled = false
    if (execution) {
      execution.cancelled = true
      execution.abortController.abort()
      console.log(`Marked execution ${messageId} for cancellation`)
      anyCancelled = true
    }
    // Also cancel any child runs
    for (const [childId, childEx] of this.activeExecutions.entries()) {
      if (childEx.parentRunId === messageId && !childEx.cancelled) {
        childEx.cancelled = true
        childEx.abortController.abort()
        console.log(`Marked child execution ${childId} for cancellation due to parent ${messageId}`)
        anyCancelled = true
      }
    }
    return anyCancelled
  }

  /**
   * Checks whether the given execution has been cancelled by the user.
   */
  isCancelled(messageId: string): boolean {
    const execution = this.activeExecutions.get(messageId)
    if (!execution) return false
    if (execution.cancelled) return true
    if (execution.parentRunId && this.isCancelled(execution.parentRunId)) return true
    return false
  }

  /**
   * Removes an execution record after completion or failure.
   */
  remove(messageId: string): void {
    this.activeExecutions.delete(messageId)
  }
}

export const agentSessionManager = new AgentSessionManager()
