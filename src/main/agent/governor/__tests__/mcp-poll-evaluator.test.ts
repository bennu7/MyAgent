import { describe, expect, it } from 'vitest'
import {
  evaluateMcpStatusPollLimit,
  getMcpStatusJobKey,
  isMcpAsyncStatusTool,
  MAX_MCP_STATUS_POLLS_PER_JOB,
  recordMcpStatusPoll
} from '../mcp-poll-evaluator'
import { createToolGovernorState } from '../tool-governor'
import type { AgentExecutionContext } from '../../runtime/context'

function makeContext(): AgentExecutionContext {
  return {
    useEnglishPrompt: true,
    toolGovernor: createToolGovernorState(10)
  } as AgentExecutionContext
}

describe('mcp-poll-evaluator', () => {
  it('detects async MCP status tools', () => {
    expect(isMcpAsyncStatusTool('mcp_firecrawl_firecrawl_agent_status')).toBe(true)
    expect(isMcpAsyncStatusTool('mcp_firecrawl_firecrawl_search')).toBe(false)
  })

  it('extracts job key from status tool args', () => {
    expect(getMcpStatusJobKey('mcp_firecrawl_firecrawl_agent_status', { id: 'job-123' })).toBe(
      'mcp_firecrawl_firecrawl_agent_status:job-123'
    )
  })

  it('blocks status polls after the configured limit', () => {
    const context = makeContext()
    const toolCall = {
      id: 'tc-1',
      name: 'mcp_firecrawl_firecrawl_agent_status',
      args: { id: 'job-123' }
    }

    for (let i = 0; i < MAX_MCP_STATUS_POLLS_PER_JOB; i++) {
      expect(evaluateMcpStatusPollLimit({ toolCall, context })).toBeNull()
      recordMcpStatusPoll({ toolCall, context })
    }

    const blocked = evaluateMcpStatusPollLimit({ toolCall, context })
    expect(blocked?.action).toBe('skip_redundant')
    expect(blocked?.reason).toBe('mcp_status_poll_limit')
  })
})
