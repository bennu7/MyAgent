import type { ToolCall } from '../../providers/types'
import type { AgentExecutionContext } from '../runtime/context'
import type { ToolGovernorDecision } from './tool-governor'
import { skipDecision } from './tool-governor'

/** Maximum status polls per async MCP job before forcing a different strategy. */
export const MAX_MCP_STATUS_POLLS_PER_JOB = 2

/**
 * Returns true for dynamic MCP tools that poll long-running async jobs
 * (e.g. Firecrawl `firecrawl_agent_status`).
 */
export function isMcpAsyncStatusTool(toolName: string): boolean {
  return (
    toolName.startsWith('mcp_') &&
    (toolName.endsWith('_agent_status') || toolName.endsWith('_status'))
  )
}

/**
 * Extracts a stable job identifier from MCP status tool arguments.
 */
export function getMcpStatusJobKey(toolName: string, args: Record<string, unknown>): string | null {
  if (!isMcpAsyncStatusTool(toolName)) return null

  const raw = args.id ?? args.jobId ?? args.job_id ?? args.agentId ?? args.agent_id
  if (typeof raw === 'string' && raw.trim()) {
    return `${toolName}:${raw.trim()}`
  }
  return null
}

/**
 * Blocks excessive polling of async MCP jobs. Complements duplicate detection by
 * counting polls even when argument serialization differs slightly.
 */
export function evaluateMcpStatusPollLimit({
  toolCall,
  context
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
}): ToolGovernorDecision | null {
  const args = toolCall.args as Record<string, unknown>
  const pollKey = getMcpStatusJobKey(toolCall.name, args)
  if (!pollKey) return null

  const count = context.toolGovernor.mcpStatusPollCounts.get(pollKey) ?? 0
  if (count >= MAX_MCP_STATUS_POLLS_PER_JOB) {
    return skipDecision({
      reason: 'mcp_status_poll_limit',
      message: context.useEnglishPrompt
        ? `Status poll limit reached for this MCP job (${toolCall.name}). Do not poll again — use a direct action tool from the same server if available, or summarize what you already have.`
        : `Batas polling status untuk job MCP ini sudah tercapai (${toolCall.name}). Jangan poll lagi — gunakan tool aksi langsung dari server yang sama jika tersedia, atau rangkum data yang sudah ada.`
    })
  }

  return null
}

/**
 * Records a successful MCP status poll so later steps cannot burn the step budget.
 */
export function recordMcpStatusPoll({
  toolCall,
  context
}: {
  toolCall: ToolCall
  context: AgentExecutionContext
}): void {
  const pollKey = getMcpStatusJobKey(toolCall.name, toolCall.args as Record<string, unknown>)
  if (!pollKey) return

  const count = context.toolGovernor.mcpStatusPollCounts.get(pollKey) ?? 0
  context.toolGovernor.mcpStatusPollCounts.set(pollKey, count + 1)
}
