export interface TokenUsageIpc {
  tokenUsage: {
    getSummary: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: {
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
        sessionCount: number
        projectCount: number
      }
      error?: string
    }>
    getByProject: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        projectId: string
        projectName: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getBySession: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      limit?: number
    }) => Promise<{
      success: boolean
      data?: Array<{
        sessionId: string
        sessionTitle: string
        projectId: string
        projectName: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
        lastUsedAt: string
      }>
      error?: string
    }>
    getDailyUsage: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      granularity?: 'hour' | 'day' | 'week' | 'month'
    }) => Promise<{
      success: boolean
      data?: Array<{
        date: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByModel: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        modelId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByProvider: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getByModelProvider: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
    }) => Promise<{
      success: boolean
      data?: Array<{
        modelId: string
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
        messageCount: number
      }>
      error?: string
    }>
    getDailyByModel: (filters?: {
      startDate?: string
      endDate?: string
      projectId?: string
      granularity?: 'hour' | 'day' | 'week' | 'month'
    }) => Promise<{
      success: boolean
      data?: Array<{
        date: string
        modelId: string
        providerId: string
        inputTokens: number
        outputTokens: number
        cachedReadTokens: number
        totalTokens: number
      }>
      error?: string
    }>
  }
}
