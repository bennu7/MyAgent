/**
 * Represents an active agent execution instance.
 */
export interface ActiveExecution {
  /** Flag set to true when user cancels the execution. */
  cancelled: boolean
  /** Native abort controller used to abort ongoing API/fetch calls. */
  abortController: AbortController
}

/**
 * Manages active agent executions and handles cancellation.
 */
export class AgentSessionManager {
  private activeExecutions = new Map<string, ActiveExecution>()

  /**
   * Registers a new active execution with an associated AbortController.
   */
  register(messageId: string, abortController: AbortController): void {
    this.activeExecutions.set(messageId, { cancelled: false, abortController })
  }

  /**
   * Cancels an active execution by message ID, aborting any active requests.
   *
   * @param messageId Unique ID of the message run to cancel.
   * @returns true if an active execution was found and cancelled, false otherwise.
   */
  cancel(messageId: string): boolean {
    const execution = this.activeExecutions.get(messageId)
    if (execution) {
      execution.cancelled = true
      execution.abortController.abort()
      console.log(`Marked execution ${messageId} for cancellation`)
      return true
    }
    return false
  }

  /**
   * Checks whether the given execution has been cancelled by the user.
   */
  isCancelled(messageId: string): boolean {
    return this.activeExecutions.get(messageId)?.cancelled === true
  }

  /**
   * Removes an execution record after completion or failure.
   */
  remove(messageId: string): void {
    this.activeExecutions.delete(messageId)
  }
}

export const agentSessionManager = new AgentSessionManager()
