export interface TokenIpc {
  token: {
    getSessionBaseSize: (params: { sessionId: string; model: string }) => Promise<{
      success: boolean
      baseTokens: number
      contextLimit: number
      budget: number
      autoCompactTriggerBudget: number
      autoCompactTargetBudget: number
      manualCompactTargetBudget: number
      reserve: number
    }>
    estimate: (text: string) => Promise<{ success: boolean; tokens: number }>
  }
}
