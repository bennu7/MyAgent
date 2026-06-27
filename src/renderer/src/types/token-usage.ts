export type DateRange = '3d' | '7d' | '30d' | '90d' | 'all'
export type Granularity = 'hour' | 'day' | 'week' | 'month'
export type BreakdownTab = 'project' | 'session' | 'model' | 'provider'

export interface Summary {
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
  sessionCount: number
  projectCount: number
}

export interface ProjectUsage {
  projectId: string
  projectName: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface SessionUsage {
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
}

export interface DailyUsage {
  date: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelUsage {
  modelId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ProviderUsage {
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface ModelProviderUsage {
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
  messageCount: number
}

export interface DailyModelUsage {
  date: string
  modelId: string
  providerId: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  totalTokens: number
}
