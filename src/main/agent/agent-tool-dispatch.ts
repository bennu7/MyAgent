import { randomUUID } from 'crypto'
import db from '../db'
import { toolRegistry } from '../tools/tool-registry'
import { trimToolResultForAgentRouter } from '../providers/agentrouter-sanitize'
import { tokenManager } from '../services/token-manager'
import { logToolCall, logToolResult } from '../logger'
import { classifyCommand } from '../terminal/terminal-safety'
import { permissionManager } from './permission-manager'
import { getToolCategory, requiresPermission, describeToolAction } from '../tools/tool-categories'
import { normalizeToolArgsForDedup } from './search-read-quota'
import {
  isWebToolName,
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl,
  buildWebBudgetResult
} from './web-budget'
import { agentSessionManager } from './agent-session'
import type { AgentExecutionContext } from './agent-executor-context'
import type { ToolCall } from '../providers/types'

/**
 * Maximum cumulative duplicate tool calls tolerated within a single run before
 * the loop is force-stopped and the model is told to synthesize a final answer.
 * Prevents a model from burning the entire step budget on redundant calls.
 */
const DUPLICATE_TOOL_CALL_STOP_THRESHOLD = 3

/**
 * Dispatches and executes a set of tool calls for a single agentic loop step.
 *
 * Implements security checks, cross-step duplicate detection, search quotas,
 * terminal approval flows, and web tool execution tracking. Mutates context state
 * accordingly.
 *
 * @param context The shared execution context.
 * @param currentToolCalls Array of tool calls requested by the model.
 * @returns Object indicating toolResults, and indicators for web synthesis.
 */
export async function dispatchToolCalls(
  context: AgentExecutionContext,
  currentToolCalls: ToolCall[]
): Promise<{
  toolResults: any[]
  toolCallsToSave: any[]
  forceWebSynthesis: boolean
  forcedSynthesisByWebResearch: boolean
  forceFinalSynthesis: boolean
}> {
  const toolResults: any[] = []
  const toolCallsToSave: any[] = []
  let forceWebSynthesis = false
  let forcedSynthesisByWebResearch = false
  let forceFinalSynthesis = false
  let handledWebResearchInRound = false

  for (const tc of currentToolCalls) {
    if (agentSessionManager.isCancelled(context.messageId)) {
      console.log(`Agent execution cancelled before tool call ${tc.name}`)
      throw new Error('Agent execution cancelled by user')
    }
    console.log(`Tool call [step ${context.steps + 1}]: ${tc.name}`)
    logToolCall(context.agentId, context.steps + 1, tc.name, tc.args)

    context.event.sender.send('agent:tool-call', {
      toolCallId: tc.id,
      step: context.steps + 1,
      toolName: tc.name,
      toolArgs: tc.args,
      messageId: context.messageId,
      status: 'executing',
      sessionId: context.sessionId
    })

    let result: any
    let isBlockedOrDenied = false

    // A. Cross-step Loop Detector
    const argsString = normalizeToolArgsForDedup(tc.name, tc.args)
    const isDuplicate = context.executedToolCalls.some(
      (past) => past.name === tc.name && past.args === argsString
    )

    if (isDuplicate) {
      context.duplicateToolCallCount++
      console.warn(
        `Duplicate tool call skipped for ${tc.name} (total duplicates: ${context.duplicateToolCallCount})`
      )
      result = {
        error: `Duplicate tool call skipped. You have already executed the tool "${tc.name}" with the exact same arguments in a previous step. Do not repeat the same query. Proceed to synthesize your answer from existing findings.`
      }
      isBlockedOrDenied = true
      if (context.duplicateToolCallCount >= DUPLICATE_TOOL_CALL_STOP_THRESHOLD) {
        forceFinalSynthesis = true
      }
    } else {
      context.executedToolCalls.push({ name: tc.name, args: argsString })
    }

    // B. Search/read Quota limit check
    if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
      context.searchToolCount++
      if (context.searchToolCount > context.maxSearchQuota) {
        console.warn(`Search quota exceeded for tool ${tc.name}`)
        result = {
          error: `Search/read quota exceeded (maximum ${context.maxSearchQuota} operations allowed per request). Do not call any more search/read tools. Summarize your current findings and answer the user directly.`
        }
        isBlockedOrDenied = true
      }
    }

    const isTerminalTool = tc.name.startsWith('terminal_')
    const isWebTool = isWebToolName(tc.name)

    // 1. Get agent configuration and determine tool category
    const agentRow = db
      .prepare('SELECT safety_mode, permissions FROM agents WHERE id = ?')
      .get(context.agentId) as { safety_mode: string; permissions: string } | undefined

    let safetyMode = 'approval'
    let permissions = { terminal: false, write: false, delete: false }
    if (agentRow) {
      safetyMode = agentRow.safety_mode || 'approval'
      if (agentRow.permissions) {
        try {
          permissions = JSON.parse(agentRow.permissions)
        } catch (e) {
          console.error('Failed to parse agent permissions:', e)
        }
      }
    }

    const toolCategory = getToolCategory(tc.name)

    // 2. Check hard permission blocks (agent lacks the category capability)
    if (!isBlockedOrDenied && isTerminalTool && !permissions.terminal) {
      console.warn(`Denied tool call ${tc.name}: Agent does not have terminal permission`)
      result = {
        error: 'Access Denied: Agent does not have permission to execute terminal commands.'
      }
      isBlockedOrDenied = true
    }

    // 3. Block terminal_exec entirely in safe mode
    if (!isBlockedOrDenied && tc.name === 'terminal_exec' && safetyMode === 'safe') {
      console.warn(`Denied tool call ${tc.name}: Safety mode is safe`)
      result = {
        error:
          'Access Denied: Terminal command execution is blocked when Agent safety mode is Safe.'
      }
      isBlockedOrDenied = true
    }

    // 4. Unified permission / approval check for categories that require it
    if (!isBlockedOrDenied && requiresPermission(toolCategory, safetyMode)) {
      // Determine risk level — terminal tools use command classification,
      // other tools use a category-based default.
      let riskLevel: 'safe' | 'caution' | 'destructive' = 'caution'
      if (tc.name === 'terminal_exec') {
        const command = String(tc.args.command || '')
        riskLevel = classifyCommand(command)
      } else if (toolCategory === 'delete') {
        riskLevel = 'destructive'
      }

      // In autonomous mode, only destructive terminal commands need approval
      const requiresApprovalInAutonomous =
        safetyMode === 'autonomous' && riskLevel === 'destructive'

      if (safetyMode !== 'autonomous' || requiresApprovalInAutonomous) {
        try {
          const permissionId = randomUUID()
          const description = describeToolAction(tc.name, tc.args)

          const response = await new Promise<{
            approved: boolean
            alwaysAllow?: boolean
          }>((resolvePromise, rejectPromise) => {
            const checkInterval = setInterval(() => {
              if (agentSessionManager.isCancelled(context.messageId)) {
                clearInterval(checkInterval)
                permissionManager.remove(permissionId)
                rejectPromise(new Error('Agent execution cancelled by user'))
              }
            }, 200)

            permissionManager.register(permissionId, (val) => {
              clearInterval(checkInterval)
              resolvePromise(val)
            })

            context.event.sender.send('permission:requested', {
              id: permissionId,
              agentId: context.agentId,
              toolName: tc.name,
              toolCategory,
              toolArgs: tc.args,
              riskLevel,
              description
            })
          })

          const approved = response.approved
          const alwaysAllow = response.alwaysAllow

          if (approved && alwaysAllow) {
            db.prepare('UPDATE agents SET safety_mode = ? WHERE id = ?').run(
              'autonomous',
              context.agentId
            )
            console.log(`Updated agent ${context.agentId} safety_mode to autonomous (Always Allow)`)
          }

          if (!approved) {
            console.log(`Permission denied by user for tool: ${tc.name}`)
            result = {
              error: `Execution Denied: User did not approve executing "${tc.name}".`
            }
            isBlockedOrDenied = true
          }
        } catch (err) {
          if (err instanceof Error && err.message === 'Agent execution cancelled by user') {
            throw err
          }
          console.error('Permission flow error:', err)
          result = {
            error: `Internal error in permission flow: ${err instanceof Error ? err.message : String(err)}`
          }
          isBlockedOrDenied = true
        }
      }
    }

    if (!isBlockedOrDenied && isWebTool) {
      if (tc.name === 'webResearch' && handledWebResearchInRound) {
        result = buildWebBudgetResult({
          useEnglish: context.useEnglishPrompt,
          detail: 'round_limit'
        })
        isBlockedOrDenied = true
        forceWebSynthesis = true
      }

      if (tc.name === 'webResearch') {
        const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
        if (normalizedQuery && context.webBudget.seenQueries.has(normalizedQuery)) {
          result = buildWebBudgetResult({
            useEnglish: context.useEnglishPrompt,
            detail: 'duplicate_query'
          })
          isBlockedOrDenied = true
          forceWebSynthesis = true
        } else if (normalizedQuery) {
          context.webBudget.seenQueries.add(normalizedQuery)
        }
      }

      if (!isBlockedOrDenied && tc.name === 'webFetch') {
        const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
        if (normalizedUrl && context.webBudget.seenUrls.has(normalizedUrl)) {
          result = buildWebBudgetResult({
            useEnglish: context.useEnglishPrompt,
            detail: 'duplicate_url'
          })
          isBlockedOrDenied = true
          forceWebSynthesis = true
        } else if (normalizedUrl) {
          context.webBudget.seenUrls.add(normalizedUrl)
        }
      }
    }

    const toolStartTime = Date.now()
    // Guard: re-check MCP enabled state at execution time (real-time enforcement)
    if (!isBlockedOrDenied && tc.name.startsWith('context7_')) {
      try {
        const row = db
          .prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'")
          .get() as { value: string } | undefined
        const isEnabled = !row || row.value === 'true'
        if (!isEnabled) {
          isBlockedOrDenied = true
          result = {
            error: 'Context7 MCP tool is disabled. Enable it in Settings > MCP Tools.'
          }
        }
      } catch {
        /* allow execution if DB read fails */
      }
    }
    if (!isBlockedOrDenied) {
      result = await toolRegistry.execute(tc.name, tc.args, {
        projectRoot: context.projectPath,
        projectId: context.projectId,
        agentId: context.agentId,
        conversationId: context.messageId,
        toolCallId: tc.id
      })
    }

    if (isWebTool && !isBlockedOrDenied) {
      if (tc.name === 'webResearch') {
        handledWebResearchInRound = true
      }

      if (tc.name === 'webFetch') {
        const fetchedUrl =
          normalizeWebBudgetUrl(result?.url) || normalizeWebBudgetUrl(result?.finalUrl)
        if (fetchedUrl) {
          context.webBudget.seenUrls.add(fetchedUrl)
        }
      }

      if (tc.name === 'webResearch' && Array.isArray(result?.sources)) {
        for (const source of result.sources) {
          const sourceUrl =
            normalizeWebBudgetUrl((source as Record<string, unknown>).url) ||
            normalizeWebBudgetUrl((source as Record<string, unknown>).finalUrl)
          if (sourceUrl) {
            context.webBudget.seenUrls.add(sourceUrl)
          }
        }
      }

      if (tc.name === 'webResearch') {
        forceWebSynthesis = true
        forcedSynthesisByWebResearch = true
      }
    }

    const resultForContext =
      context.providerId === 'agentrouter'
        ? trimToolResultForAgentRouter(result)
        : tokenManager.trimToolResult(result)

    let finalResultForContext = resultForContext
    if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
      const remaining = context.maxSearchQuota - context.searchToolCount
      if (remaining >= 0 && remaining <= 2) {
        const warningMsg = context.useEnglishPrompt
          ? `[System Budget Warning: You have only ${remaining} search/read operations remaining in your allocated quota of ${context.maxSearchQuota}. Optimize your search/read strategy or proceed to synthesize your response from existing findings immediately.]`
          : `[Peringatan Sistem: Anda hanya memiliki sisa ${remaining} operasi pencarian/pembacaan berkas dari kuota ${context.maxSearchQuota} yang dialokasikan. Optimalkan strategi Anda atau segera susun jawaban akhir dari temuan yang sudah ada.]`

        if (typeof finalResultForContext === 'object' && finalResultForContext !== null) {
          finalResultForContext = {
            ...finalResultForContext,
            _quotaWarning: warningMsg
          }
        } else if (typeof finalResultForContext === 'string') {
          finalResultForContext = `${finalResultForContext}\n\n${warningMsg}`
        } else {
          finalResultForContext = {
            result: finalResultForContext,
            _quotaWarning: warningMsg
          }
        }
      }
    }

    const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
    const toolStatus =
      result &&
      typeof result === 'object' &&
      'error' in result &&
      Boolean((result as Record<string, unknown>).error)
        ? 'failed'
        : 'completed'
    const resultSizeBytes = Buffer.byteLength(JSON.stringify(result ?? null), 'utf8')
    logToolResult(context.agentId, context.steps + 1, tc.name, result, toolDuration)

    context.event.sender.send('agent:tool-call-complete', {
      toolCallId: tc.id,
      step: context.steps + 1,
      toolName: tc.name,
      toolArgs: tc.args,
      messageId: context.messageId,
      status: toolStatus,
      result,
      durationMs: toolDuration,
      resultSizeBytes,
      sessionId: context.sessionId
    })

    toolResults.push({
      callId: tc.id,
      name: tc.name,
      result: finalResultForContext
    })
    context.lastToolResultsForFallback.push({
      name: tc.name,
      result: result as Record<string, unknown>
    })

    if (context.projectId) {
      toolCallsToSave.push({
        id: tc.id,
        conversationId: context.messageId,
        projectId: context.projectId,
        agentId: context.agentId,
        step: context.steps + 1,
        toolName: tc.name,
        toolArgs: tc.args,
        toolResult: resultForContext,
        status: toolStatus,
        durationMs: toolDuration,
        resultSizeBytes
      })
    }
  }

  return {
    toolResults,
    toolCallsToSave,
    forceWebSynthesis,
    forcedSynthesisByWebResearch,
    forceFinalSynthesis
  }
}
