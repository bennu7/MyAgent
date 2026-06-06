class ApprovalManager {
  private pendingApprovals = new Map<
    string,
    (val: { approved: boolean; alwaysAllow?: boolean }) => void
  >()

  register(
    id: string,
    resolver: (val: { approved: boolean; alwaysAllow?: boolean }) => void
  ): void {
    this.pendingApprovals.set(id, resolver)
  }

  resolve(id: string, approved: boolean, alwaysAllow?: boolean): boolean {
    const resolver = this.pendingApprovals.get(id)
    if (resolver) {
      resolver({ approved, alwaysAllow })
      this.pendingApprovals.delete(id)
      return true
    }
    return false
  }

  remove(id: string): void {
    this.pendingApprovals.delete(id)
  }

  has(id: string): boolean {
    return this.pendingApprovals.has(id)
  }
}

export const approvalManager = new ApprovalManager()
export default approvalManager
