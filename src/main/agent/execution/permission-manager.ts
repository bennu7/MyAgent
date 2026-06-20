import type { ToolCategory } from '../../tools/tool-categories'

/**
 * Payload sent to the renderer when the agent requests user permission
 * to execute a tool that requires approval.
 */
export interface PermissionRequest {
  id: string
  agentId: string
  toolName: string
  toolCategory: ToolCategory
  toolArgs: Record<string, unknown>
  riskLevel: 'safe' | 'caution' | 'destructive'
  description: string
}

/**
 * User's response to a permission request, received from the renderer.
 */
export interface PermissionResponse {
  approved: boolean
  alwaysAllow?: boolean
}

/**
 * Promise-based manager for pending tool permission requests.
 *
 * Follows the same pattern as the previous ApprovalManager but supports
 * any tool category, not just terminal commands. Each pending request is
 * stored as a Map entry keyed by a unique request ID; the resolver
 * function is called when the user responds via IPC.
 */
class PermissionManager {
  private pendingPermissions = new Map<string, (val: PermissionResponse) => void>()

  /**
   * Registers a new pending permission request.
   * The resolver will be called when the user responds.
   */
  register(id: string, resolver: (val: PermissionResponse) => void): void {
    this.pendingPermissions.set(id, resolver)
  }

  /**
   * Resolves a pending permission request with the user's decision.
   * Returns true if the request was found and resolved, false otherwise.
   */
  resolve(id: string, approved: boolean, alwaysAllow?: boolean): boolean {
    const resolver = this.pendingPermissions.get(id)
    if (resolver) {
      resolver({ approved, alwaysAllow })
      this.pendingPermissions.delete(id)
      return true
    }
    return false
  }

  /** Removes a pending request without resolving (e.g. on cancellation). */
  remove(id: string): void {
    this.pendingPermissions.delete(id)
  }

  /** Checks whether a permission request is still pending. */
  has(id: string): boolean {
    return this.pendingPermissions.has(id)
  }
}

export const permissionManager = new PermissionManager()
export default permissionManager
