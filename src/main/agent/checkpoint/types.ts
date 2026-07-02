export interface ExecutedTool {
  id: string
  name: string
  args: Record<string, unknown>
  result: unknown
  status: 'success' | 'failed' | 'skipped'
  duration: number
  timestamp: string
  error?: string
}

export interface PendingTool {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface BudgetSnapshot {
  toolCalls: number
  tokens: number
  reads: number
  writes: number
  searches: number
}

export interface ToolExecutionCheckpoint {
  id: string
  conversationId: string
  messageId: string
  stepIndex: number
  createdAt: string
  expiredAt?: string
  status: 'active' | 'completed' | 'discarded' | 'stale'

  // Execution context
  userPrompt: string
  currentModel: string
  projectRoot?: string
  resumedFromCheckpointId?: string

  // Tool execution state
  executedTools: ExecutedTool[]
  pendingTools: PendingTool[]
  failedTool?: ExecutedTool

  // Budget tracking
  budgetUsed: BudgetSnapshot
  budgetMax: BudgetSnapshot

  // Metadata
  totalTools: number
  successCount: number
  failureReason?: string
}

export interface CheckpointSummary {
  id: string
  conversationId: string
  createdAt: string
  status: ToolExecutionCheckpoint['status']
  successCount: number
  totalTools: number
  budgetUsedPercent: number
  userPrompt: string
  failureReason?: string
}

export interface ContinueIntentMatch {
  detected: boolean
  confidence: 'high' | 'medium' | 'low'
  checkpointId?: string
  action: 'continue' | 'retry' | 'discard' | 'none'
}
