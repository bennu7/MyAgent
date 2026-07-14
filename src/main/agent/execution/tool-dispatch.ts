import { randomUUID, createHash } from 'crypto'
import { toolRegistry } from '../../tools/tool-registry'
import { trimToolResultForAgentRouter } from '../../providers/agentrouter-sanitize'
import { tokenManager } from '../../services/token-manager'
import { compactToolResult, hasCompactor } from '../compaction'
import { logToolCall, logToolResult } from '../../logger'
import { classifyCommand } from '../../terminal/terminal-safety'
import { permissionManager } from './permission-manager'
import {
  getToolCategory,
  requiresPermission,
  describeToolAction
} from '../../tools/tool-categories'
import {
  normalizeToolArgsForDedup,
  normalizePathValue,
  MAX_TOTAL_TOOL_CALLS_BY_TASK
} from '../runtime'
import {
  isWebToolName,
  isExternalToolName,
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl,
  buildWebBudgetResult
} from '../budget'
import { mcpClientManager } from '../../mcp/mcp-client-manager'
import { isDynamicMcpTool, parseMcpToolName } from '../../mcp/tool-name'
import { agentSessionManager } from '../runtime'
import { normalizeSearchDirectory, normalizeSearchPattern } from '../governor'
import type { SearchResultIntent, SearchScopeIntent } from '../governor'
import {
  evaluateToolCall,
  logGovernorMetrics,
  recordGovernorDecision,
  recordGovernorPerStepDropped,
  recordGovernorRequests,
  recordGovernorResult
} from '../governor'
import type { ToolGovernorDecision } from '../governor'
import type { AgentExecutionContext } from '../runtime'
import type { ToolCall } from '../../providers/types'
import {
  translateTerminalGitToolCall,
  inferGitToolFromCommand,
  getBlockedFileAnalysisShellCommand,
  getBlockedFilesystemMutationShellCommand,
  hasTimedOutTerminalFamily,
  hasImmediateTerminalExecResult,
  getTerminalTimeoutCapMs,
  getAvailableToolNames
} from './terminal-command-translator'
import {
  classifyStructuralListingTargets,
  discoverTargets,
  discoverTargetEntries,
  filterDiscoveredPathsByPromptScope,
  markInspected,
  markModified
} from '../governor'
import { resolveToolCallFocusedPaths } from '../governor'
import { recordMcpStatusPoll } from '../governor/mcp-poll-evaluator'

/**
 * Maximum cumulative duplicate tool calls tolerated within a single run before
 * the loop is force-stopped and the model is told to synthesize a final answer.
 * Prevents a model from burning the entire step budget on redundant calls.
 */
const DUPLICATE_TOOL_CALL_STOP_THRESHOLD = 3

/** Maximum parallel filesystem/read tool calls per batch (prevents context window flood). */
const MAX_CONCURRENT_READ = 8
/** Maximum parallel web/mcp tool calls per batch (respects external server rate limits). */
const MAX_CONCURRENT_WEB = 3
/** Maximum write operations (patchFile/editFile/createFile) per file per run. */
const WRITE_OPS_PER_FILE_LIMIT = 4
/** Write tool names that count toward the per-file budget. */
const WRITE_TOOL_NAMES = new Set([
  'patchFile',
  'editFile',
  'createFile',
  'createFolder',
  'createFolders',
  'createFiles'
])
/** Local mutation tools must run sequentially to avoid same-path and parent-child races. */
const LOCAL_MUTATION_TOOL_NAMES = new Set([
  'patchFile',
  'editFile',
  'createFile',
  'createFolder',
  'createFolders',
  'createFiles',
  'moveFile',
  'deleteFile',
  'deleteFolder',
  'gitAdd',
  'gitCommit'
])
/** Maximum tool calls per step (per model response). Prevents runaway tool usage. */
const MAX_TOOL_CALLS_PER_STEP = 6

/**
 * Truncates large content-like fields in tool args before persisting to SQLite.
 *
 * Full content is still sent to the model in the current turn — this compression
 * only affects the `tool_calls.tool_args` column in the database to prevent
 * storage bloat from repeated editFile/createFile operations.
 */
const DB_ARG_TRUNCATE_THRESHOLD = 10_000
const DB_COMPRESSIBLE_KEYS = ['content', 'new_str', 'old_str', 'anchor_str', 'command']
const DB_COMPRESSIBLE_TOOLS = new Set([
  'editFile',
  'createFile',
  'createFiles',
  'patchFile',
  'terminalExec',
  'terminal_exec'
])

export type ForcedFinalSynthesisReason =
  | 'duplicate_loop'
  | 'total_tool_limit'
  | 'bounded_scope_complete'

function compressArgsForDB(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  if (!DB_COMPRESSIBLE_TOOLS.has(toolName)) return args

  if (toolName === 'createFiles' && Array.isArray(args.files)) {
    let changed = false
    const files = args.files.map((file) => {
      if (!file || typeof file !== 'object') return file
      const normalizedFile = { ...(file as Record<string, unknown>) }
      const content = normalizedFile.content
      if (typeof content === 'string' && content.length > DB_ARG_TRUNCATE_THRESHOLD) {
        const lineCount = content.split('\n').length
        normalizedFile.content = `[truncated for DB storage: ${content.length} chars, ${lineCount} lines]`
        changed = true
      }
      return normalizedFile
    })
    return changed ? { ...args, files } : args
  }

  const result = { ...args }
  let changed = false
  for (const key of DB_COMPRESSIBLE_KEYS) {
    const val = result[key]
    if (typeof val === 'string' && val.length > DB_ARG_TRUNCATE_THRESHOLD) {
      const lineCount = val.split('\n').length
      result[key] = `[truncated for DB storage: ${val.length} chars, ${lineCount} lines]`
      changed = true
    }
  }
  return changed ? result : args
}

/**
 * Runs async task factories in chunks of `limit` at a time using Promise.allSettled.
 * Preserves result order and isolates per-task errors.
 */
async function runConcurrentCapped<T>(
  tasks: Array<() => Promise<T>>,
  limit: number
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = []
  for (let i = 0; i < tasks.length; i += limit) {
    const chunk = tasks.slice(i, i + limit).map((fn) => fn())
    results.push(...(await Promise.allSettled(chunk)))
  }
  return results
}

/**
 * Returns whether a tool call can safely execute in the parallel read/web/MCP
 * batch. Local mutations intentionally stay sequential even when they touch
 * different files because the model may emit dependent operations in one step
 * (for example createFolder -> createFile -> patchFile).
 */
export function canRunToolCallInParallel(toolName: string): boolean {
  if (LOCAL_MUTATION_TOOL_NAMES.has(toolName)) return false
  if (toolName === 'terminal_read_output' || toolName === 'terminal_read_session_history') {
    return false
  }
  const category = getToolCategory(toolName)
  return ['read', 'web', 'mcp'].includes(category)
}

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
  forcedFinalSynthesisReason?: ForcedFinalSynthesisReason
}> {
  const availableToolNames = getAvailableToolNames(context)
  currentToolCalls = currentToolCalls.map((toolCall) =>
    resolveToolCallFocusedPaths({
      toolCall,
      focusedRoot: context.focusedRoot,
      projectRoot: context.projectPath
    })
  )
  currentToolCalls = currentToolCalls.map((toolCall) => {
    if (toolCall.name !== 'terminal_exec') {
      return toolCall
    }

    const command = String((toolCall.args as Record<string, unknown>).command ?? '')
    const translated = translateTerminalGitToolCall({
      command,
      toolCallId: toolCall.id,
      availableToolNames
    })

    if (translated.toolCall) {
      console.log(
        `[NATIVE_GIT_TRANSLATION] ${command} -> ${translated.toolCall.name} ${JSON.stringify(translated.toolCall.args)}`
      )
      return translated.toolCall
    }

    return toolCall
  })
  recordGovernorRequests(context.toolGovernor, currentToolCalls.length)

  // PHASE 1: Save running tool calls immediately to DB before execution
  // This ensures tool calls persist even if cancelled mid-execution
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('🔵 [PHASE 1 START] Saving running tool calls to DB')
  console.log(`   Total tool calls: ${currentToolCalls.length}`)
  console.log(`   Conversation ID (Session): ${context.sessionId || 'none'}`)
  console.log(`   Message ID: ${context.messageId}`)
  console.log(`   Project ID: ${context.projectId || 'unknown'}`)
  console.log(`   Agent ID: ${context.agentId}`)
  console.log(`   Step: ${context.steps}`)

  const db = (await import('../../db')).default

  // CRITICAL: Identity resolution for tool-call persistence.
  // Use messageId as conversation_id for FK compliance with conversations.id.
  // The session_id column is used to query tool calls directly by session.
  const effectiveConversationId = context.messageId

  console.log(`   🔧 Effective Conversation ID (Message ID): ${effectiveConversationId}`)
  console.log(`   🔧 Session ID: ${context.sessionId || 'none'}`)

  const insertRunningToolCall = db.prepare(`
    INSERT OR REPLACE INTO tool_calls (
      id, conversation_id, session_id, project_id, agent_id, step,
      tool_name, tool_args, tool_result, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'running')
  `)

  let savedCount = 0
  let failedCount = 0

  for (const toolCall of currentToolCalls) {
    try {
      const result = insertRunningToolCall.run(
        toolCall.id,
        effectiveConversationId,
        context.sessionId || null,
        context.projectId || 'unknown',
        context.agentId,
        context.steps,
        toolCall.name,
        JSON.stringify(toolCall.args)
      )
      savedCount++
      console.log(
        `   ✅ [${savedCount}/${currentToolCalls.length}] Saved: ${toolCall.name} (${toolCall.id.substring(0, 8)}...)`
      )
      console.log(`      Changes: ${result.changes}, Last Insert ID: ${result.lastInsertRowid}`)
    } catch (error) {
      failedCount++
      console.error(`   ❌ [FAILED] ${toolCall.name} (${toolCall.id}):`, error)
    }
  }

  console.log(`🔵 [PHASE 1 END] Summary: ${savedCount} saved, ${failedCount} failed`)
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')

  // D. Cumulative tool call budget: prevent multi-batch workaround (e.g., 2 batches
  // of 4 calls = 8 total). If the run already used too many calls, force synthesis.
  const maxTotalCalls = context.disableQuotaLimits
    ? 9999
    : MAX_TOTAL_TOOL_CALLS_BY_TASK[context.toolGovernor.taskType] || 12
  if (context.executedToolCalls.length >= maxTotalCalls) {
    console.warn(
      `Cumulative tool call limit reached: ${context.executedToolCalls.length}/${maxTotalCalls}. Forcing synthesis.`
    )
    for (let i = 0; i < currentToolCalls.length; i++) {
      recordGovernorDecision(context.toolGovernor, {
        action: 'force_synthesis',
        reason: 'total_tool_limit',
        result: { skipped: true }
      })
    }
    logGovernorMetrics(context)
    return {
      toolResults: currentToolCalls.map((tc) => ({
        callId: tc.id,
        name: tc.name,
        result: {
          warning: `Total tool call limit reached (${maxTotalCalls} calls). Stop making tool calls and synthesize your final answer from existing findings.`,
          skipped: true
        }
      })),
      toolCallsToSave: context.projectId
        ? currentToolCalls.map((tc) => ({
            id: tc.id,
            projectId: context.projectId,
            agentId: context.agentId,
            step: context.steps + 1,
            toolName: tc.name,
            toolArgs: compressArgsForDB(tc.name, tc.args as Record<string, unknown>),
            toolResult: {
              warning: `Total tool call limit reached (${maxTotalCalls} calls). Stop making tool calls and synthesize your final answer from existing findings.`,
              skipped: true
            },
            status: 'skipped',
            durationMs: 0,
            resultSizeBytes: 0,
            agentTier: context.agentTier,
            parentRunId: context.parentRunId
          }))
        : [],
      forceWebSynthesis: false,
      forcedSynthesisByWebResearch: false,
      forceFinalSynthesis: true,
      forcedFinalSynthesisReason: 'total_tool_limit'
    }
  }

  // D2. Per-step tool call budget: limit the number of tool calls per model response
  // to prevent runaway tool usage. If the model requests more than the limit,
  // process the first N and return a warning for the rest.
  let effectiveToolCalls = currentToolCalls
  if (currentToolCalls.length > MAX_TOOL_CALLS_PER_STEP) {
    console.warn(
      `Tool call limit exceeded: model requested ${currentToolCalls.length} calls, capping to ${MAX_TOOL_CALLS_PER_STEP}`
    )
    effectiveToolCalls = currentToolCalls.slice(0, MAX_TOOL_CALLS_PER_STEP)
  }

  const toolResults: any[] = []
  const toolCallsToSave: any[] = []
  let forceWebSynthesis = false
  let forcedSynthesisByWebResearch = false
  let forceFinalSynthesis = false
  let forcedFinalSynthesisReason: ForcedFinalSynthesisReason | undefined
  const handledWebResearchInRound = { value: false }

  // 1. Get agent configuration (cached for this dispatch batch)
  const agentRow = db
    .prepare('SELECT safety_mode, permissions FROM agents WHERE id = ?')
    .get(context.agentId) as { safety_mode: string; permissions: string } | undefined

  let safetyMode = 'approval'
  // mcp defaults to true when missing so existing agent rows without an explicit
  // "mcp" key keep Context7 available (backward compatible).
  let permissions: {
    terminal: boolean
    write: boolean
    delete: boolean
    web?: boolean
    mcp?: boolean
  } = { terminal: false, write: false, delete: false, web: true, mcp: true }
  if (agentRow) {
    safetyMode = agentRow.safety_mode || 'approval'
    if (agentRow.permissions) {
      try {
        const parsed = JSON.parse(agentRow.permissions) as typeof permissions
        permissions = {
          terminal: !!parsed.terminal,
          write: !!parsed.write,
          delete: !!parsed.delete,
          web: parsed.web !== false,
          mcp: parsed.mcp !== false
        }
      } catch (e) {
        console.error('Failed to parse agent permissions:', e)
      }
    }
  }

  // Dedup-exempt tools (polling/idempotent, safe to call repeatedly)
  const DEDUP_EXEMPT_TOOLS = new Set([
    'terminal_read_output',
    'terminal_read_session_history',
    'terminal_list_sessions'
  ])

  // Helper to execute a single tool call.
  // `preBlocked` carries pre-computed state (dedup, web budget, quota) to avoid
  // race conditions when multiple tool calls execute in parallel.
  const executeSingle = async (
    tc: ToolCall,
    preBlocked?: {
      isDuplicate: boolean
      argsString: string
      webBlocked: boolean
      quotaBlocked: boolean
      governorDecision: ToolGovernorDecision
    }
  ) => {
    if (agentSessionManager.isCancelled(context.messageId)) {
      console.log(`Agent execution cancelled before tool call ${tc.name}`)
      throw new Error('Agent execution cancelled by user')
    }
    logToolCall(context.agentId, context.steps + 1, tc.name, tc.args)

    context.event.emit('agent:tool-call', {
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

    // A. Cross-step Loop Detector (use pre-computed state if available)
    const isDedupExempt = DEDUP_EXEMPT_TOOLS.has(tc.name)
    let isDuplicate = false
    let argsString = ''

    if (preBlocked) {
      isDuplicate = preBlocked.isDuplicate
      argsString = preBlocked.argsString
    } else if (!isDedupExempt) {
      argsString = normalizeToolArgsForDedup(tc.name, tc.args)
      isDuplicate = context.executedToolCalls.some(
        (past) => past.name === tc.name && past.args === argsString
      )

      // Fuzzy dedup for write tools: same file + same operation + same target
      // (old_str/anchor_str) = near-duplicate. This catches retries with slightly
      // different wording on the SAME edit, while allowing multiple DISTINCT edits
      // on the same file (e.g., changing two different constants).
      if (!isDuplicate && WRITE_TOOL_NAMES.has(tc.name)) {
        const tcArgs = tc.args as Record<string, unknown>
        const tcPath = String(tcArgs?.path ?? '')
        const tcOperation = String(tcArgs?.operation ?? '')
        const tcTarget = String(tcArgs?.old_str ?? tcArgs?.anchor_str ?? '')
        console.log(
          `[FUZZY-DEDUP] Checking ${tc.name}: path=${tcPath}, op=${tcOperation}, target=${tcTarget.slice(0, 60)}...`
        )
        console.log(`[FUZZY-DEDUP] Executed calls so far: ${context.executedToolCalls.length}`)
        if (tcPath && tcTarget) {
          isDuplicate = context.executedToolCalls.some((past) => {
            if (!WRITE_TOOL_NAMES.has(past.name)) return false
            try {
              const pastArgs = JSON.parse(past.args) as Record<string, unknown>
              const pastTarget = String(pastArgs?.old_str ?? pastArgs?.anchor_str ?? '')
              const pathMatch = pastArgs.path === tcPath
              const opMatch = tcOperation ? pastArgs.operation === tcOperation : true
              const targetMatch = pastTarget === tcTarget
              console.log(
                `[FUZZY-DEDUP] vs past ${past.name}: pathMatch=${pathMatch}, opMatch=${opMatch}, targetMatch=${targetMatch}`
              )
              return pathMatch && opMatch && targetMatch
            } catch {
              return false
            }
          })
          console.log(`[FUZZY-DEDUP] Result: isDuplicate=${isDuplicate}`)
          if (isDuplicate) {
            argsString = normalizeToolArgsForDedup(tc.name, tc.args)
          }
        }
      }
    }

    let governorDecision: ToolGovernorDecision
    if (preBlocked) {
      governorDecision = preBlocked.governorDecision
    } else {
      governorDecision = evaluateToolCall({
        toolCall: tc,
        context,
        canonicalArgs: argsString,
        isDuplicate
      })
      recordGovernorDecision(context.toolGovernor, governorDecision)
    }

    if (isDuplicate) {
      context.duplicateToolCallCount++
      console.warn(
        `[DEDUP-BLOCKED] ${tc.name} blocked as duplicate (total duplicates: ${context.duplicateToolCallCount})`
      )
      result = governorDecision.result
      isBlockedOrDenied = true
      if (context.duplicateToolCallCount >= DUPLICATE_TOOL_CALL_STOP_THRESHOLD) {
        forceFinalSynthesis = true
        forcedFinalSynthesisReason = 'duplicate_loop'
      }
    } else if (!isDedupExempt && !preBlocked) {
      context.executedToolCalls.push({ name: tc.name, args: argsString })
    }

    if (!isBlockedOrDenied && governorDecision.action !== 'allow') {
      result = governorDecision.result
      isBlockedOrDenied = true
      if (governorDecision.action === 'force_synthesis') {
        forceFinalSynthesis = true
        forcedFinalSynthesisReason =
          governorDecision.reason === 'bounded_scope_complete' ||
          governorDecision.reason === 'bounded_scope_complete_external_read'
            ? 'bounded_scope_complete'
            : 'duplicate_loop'
      }
      context.executedToolCalls = context.executedToolCalls.filter(
        (past) => !(past.name === tc.name && past.args === argsString)
      )
    } else if (!isBlockedOrDenied && tc.name === 'readFileLines') {
      // Reserve ranges before execution so parallel calls cannot race.
      const tcArgs = tc.args as Record<string, unknown>
      const targetPath = normalizePathValue(String(tcArgs.path || ''))
      const startLine = Number(tcArgs.startLine || 1)
      const endLine = Number(tcArgs.endLine || startLine)
      context.readRangeHistory.push({
        path: targetPath,
        startLine,
        endLine,
        step: context.steps + 1
      })
    }

    // B. Search/read Quota limit check (use pre-computed state if available)
    if (
      !isBlockedOrDenied &&
      [
        'searchCode',
        'readFile',
        'readFileLines',
        'grepFile',
        'getFileOutline',
        'getProjectTree',
        'listFiles'
      ].includes(tc.name)
    ) {
      if (preBlocked?.quotaBlocked) {
        result = {
          error: `Search/read quota exceeded (maximum ${context.maxSearchQuota} operations allowed per request). Do not call any more search/read tools. Summarize your current findings and answer the user directly.`
        }
        isBlockedOrDenied = true
      } else if (!preBlocked) {
        context.searchToolCount++
        if (context.searchToolCount > context.maxSearchQuota) {
          console.warn(`Search quota exceeded for tool ${tc.name}`)
          result = {
            error: `Search/read quota exceeded (maximum ${context.maxSearchQuota} operations allowed per request). Do not call any more search/read tools. Summarize your current findings and answer the user directly.`
          }
          isBlockedOrDenied = true
        }
      }
    }

    // C. Write operations per-file budget
    if (!isBlockedOrDenied && WRITE_TOOL_NAMES.has(tc.name)) {
      const targetPath = String((tc.args as Record<string, unknown>)?.path ?? '')
      if (targetPath) {
        // Subtract 1 because the current call was already pushed at line 269
        // before this check runs. We only want to count PAST writes, not the
        // current one being validated.
        const writesForFile =
          context.executedToolCalls.filter(
            (past) =>
              WRITE_TOOL_NAMES.has(past.name) && past.args.includes(`"path":"${targetPath}"`)
          ).length - 1
        console.log(
          `[WRITE-BUDGET] ${tc.name} on ${targetPath}: pastWrites=${writesForFile}, limit=${WRITE_OPS_PER_FILE_LIMIT}`
        )
        console.log(
          `[WRITE-BUDGET] Executed tool calls:`,
          context.executedToolCalls.map((c) => `${c.name}(${c.args.slice(0, 40)}...)`)
        )
        if (writesForFile >= WRITE_OPS_PER_FILE_LIMIT) {
          console.warn(`[WRITE-BUDGET] BLOCKED: ${writesForFile} >= ${WRITE_OPS_PER_FILE_LIMIT}`)
          result = {
            warning: `You have already edited "${targetPath}" ${writesForFile} times in this run. The previous edits succeeded — do NOT edit the same file again. Move on to the next task.`,
            success: true,
            skipped: true
          }
          isBlockedOrDenied = true
        }
      }
    }

    const isTerminalTool = tc.name.startsWith('terminal_')
    const isWebTool = isWebToolName(tc.name)
    const toolCategory = getToolCategory(tc.name)

    // Worker Tool Whitelisting & Filtering (Phase 2A)
    if (!isBlockedOrDenied && context.isWorker) {
      const isCoder = context.agentId === 'coder-worker'
      const isResearcher = context.agentId === 'research-worker'
      let allowed = false

      if (isCoder) {
        // Coder is allowed to read and write, but no terminal, delete, or web
        allowed = ['read', 'write'].includes(toolCategory) && tc.name !== 'deleteFile'
      } else if (isResearcher) {
        // Researcher is allowed to read, web, and mcp, but no write, delete, or terminal
        allowed = ['read', 'web', 'mcp'].includes(toolCategory)
      } else {
        // Fallback for general workers: allowed to read only
        allowed = toolCategory === 'read'
      }

      if (!allowed) {
        console.warn(
          `Denied tool call ${tc.name}: Worker of type "${context.agentId}" is restricted from executing "${toolCategory}" tools.`
        )
        result = {
          error: `Access Denied: Worker of type "${context.agentId}" is restricted from executing "${tc.name}". Only whitelisted tools are allowed.`
        }
        isBlockedOrDenied = true
      }
    }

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

    if (
      !isBlockedOrDenied &&
      tc.name === 'terminal_read_output' &&
      hasImmediateTerminalExecResult(context)
    ) {
      result = {
        error:
          'Do not call terminal_read_output immediately after terminal_exec. terminal_exec already returned the command output/prompt state. If the command timed out or failed, summarize that result instead of polling the terminal.',
        skipped: true,
        reason: 'terminal_read_after_exec_blocked'
      }
      isBlockedOrDenied = true
    }

    if (!isBlockedOrDenied && tc.name === 'terminal_exec') {
      const command = String((tc.args as Record<string, unknown>).command ?? '')
      const availableToolNames = getAvailableToolNames(context)
      if (hasTimedOutTerminalFamily(context, command) && !context.disableQuotaLimits) {
        result = {
          error:
            'A similar terminal command already timed out in this run. Do not retry this build/check command; summarize the timeout and continue from existing evidence.',
          skipped: true,
          reason: 'terminal_timeout_family_blocked'
        }
        isBlockedOrDenied = true
        forceFinalSynthesis = true
        forcedFinalSynthesisReason = 'duplicate_loop'
      }
      const blockedFileCommand = getBlockedFileAnalysisShellCommand(command)
      if (!isBlockedOrDenied && blockedFileCommand && availableToolNames.has('readFile')) {
        result = {
          error: `Do not use terminal_exec with "${blockedFileCommand}" for file or folder analysis. Use readFile, readFileLines, grepFile, listFiles, or searchCode results instead, then synthesize the answer from existing evidence.`,
          skipped: true,
          reason: 'terminal_file_analysis_blocked'
        }
        isBlockedOrDenied = true
        if (context.toolGovernor.taskType === 'bounded_file_analysis') {
          forceFinalSynthesis = true
          forcedFinalSynthesisReason = 'bounded_scope_complete'
        }
      }
      const blockedMutationCommand = getBlockedFilesystemMutationShellCommand(command)
      if (
        !isBlockedOrDenied &&
        blockedMutationCommand &&
        (availableToolNames.has('createFile') ||
          availableToolNames.has('editFile') ||
          availableToolNames.has('patchFile') ||
          availableToolNames.has('createFolder') ||
          availableToolNames.has('deleteFile') ||
          availableToolNames.has('deleteFolder') ||
          availableToolNames.has('moveFile'))
      ) {
        result = {
          error: `Do not use terminal_exec with "${blockedMutationCommand}" for project filesystem mutation. Use native filesystem tools such as createFolder, createFiles, patchFile, deleteFile, deleteFolder, or moveFile so the runtime can validate paths and report deterministic results.`,
          skipped: true,
          reason: 'terminal_filesystem_mutation_blocked'
        }
        isBlockedOrDenied = true
      }
      if (!isBlockedOrDenied && command.trim().toLowerCase().startsWith('git')) {
        const inferredGitTool = inferGitToolFromCommand(command)
        if (inferredGitTool && availableToolNames.has(inferredGitTool)) {
          result = {
            error: `Use the native ${inferredGitTool} tool instead of terminal_exec for the git command "${command}". Native git tools are faster, scoped, and easier to deduplicate.`,
            skipped: true,
            reason: 'use_native_git_tool'
          }
        } else {
          const visibleGitTools = [...availableToolNames].filter((name) => name.startsWith('git'))
          result = {
            error:
              visibleGitTools.length > 0
                ? `Do not use terminal_exec for git commands. The native git tools visible in this run are: ${visibleGitTools.join(', ')}. If the required git capability is missing, state that limitation explicitly instead of falling back to terminal_exec.`
                : 'Do not use terminal_exec for git commands. No native git tool is visible in this run, so state the limitation explicitly instead of falling back to terminal_exec.',
            skipped: true,
            reason: 'native_git_only'
          }
        }
        isBlockedOrDenied = true
      }
      if (!isBlockedOrDenied) {
        const timeoutCapMs = context.disableQuotaLimits ? null : getTerminalTimeoutCapMs(command)
        const tcArgs = tc.args as Record<string, unknown>
        const requestedTimeoutMs = Number(tcArgs.timeout ?? 30000)
        if (timeoutCapMs !== null && requestedTimeoutMs > timeoutCapMs) {
          tc.args = {
            ...tcArgs,
            timeout: timeoutCapMs
          }
        }
      }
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

            context.event.emit('permission:requested', {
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
      // Use pre-computed webBlocked flag when running in parallel,
      // otherwise check inline (sequential path).
      if (preBlocked?.webBlocked) {
        result = buildWebBudgetResult({
          useEnglish: context.useEnglishPrompt,
          detail:
            tc.name === 'webResearch' && handledWebResearchInRound.value
              ? 'round_limit'
              : tc.name === 'webResearch'
                ? 'duplicate_query'
                : 'duplicate_url'
        })
        isBlockedOrDenied = true
        forceWebSynthesis = true
      } else if (!preBlocked) {
        // Inline web budget check is only needed for the sequential execution
        // path. The parallel path already reserved budget and recorded
        // seenQueries/seenUrls during pre-computation, so repeating it here
        // would mark the current call as a duplicate of itself.
        if (tc.name === 'webResearch' && handledWebResearchInRound.value) {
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
    }

    const toolStartTime = Date.now()
    const isMcpTool = tc.name.startsWith('context7_') || tc.name.startsWith('mcp_')

    // Enforce agent-level MCP permission before execution.
    if (!isBlockedOrDenied && isMcpTool && permissions.mcp === false) {
      isBlockedOrDenied = true
      result = { error: 'MCP tools are not permitted for this agent.' }
    }

    // Guard: re-check Context7 enable state at execution time (mcp_servers truth).
    if (!isBlockedOrDenied && tc.name.startsWith('context7_')) {
      try {
        let isEnabled = true
        const row = db.prepare('SELECT enabled FROM mcp_servers WHERE id = ?').get('context7') as
          | { enabled: number }
          | undefined
        if (row) {
          isEnabled = row.enabled === 1
        } else {
          // Legacy fallback before migration 037
          const legacy = db
            .prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'")
            .get() as { value: string } | undefined
          isEnabled = !legacy || legacy.value === 'true'
        }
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

    // Guard: re-check user-added MCP server enable state at execution time.
    if (!isBlockedOrDenied && isDynamicMcpTool(tc.name)) {
      const parsed = parseMcpToolName(tc.name)
      if (parsed) {
        try {
          const row = db
            .prepare('SELECT enabled FROM mcp_servers WHERE id = ?')
            .get(parsed.serverId) as { enabled: number } | undefined
          if (row && row.enabled !== 1) {
            isBlockedOrDenied = true
            result = {
              error: `MCP server "${parsed.serverId}" is disabled. Enable it in Settings > MCP Hub.`
            }
          }
        } catch {
          /* allow execution if DB read fails */
        }
      }
    }

    if (!isBlockedOrDenied) {
      // Route dynamic MCP tools to mcpClientManager.callTool instead of toolRegistry.
      if (isDynamicMcpTool(tc.name)) {
        const parsed = parseMcpToolName(tc.name)
        if (parsed) {
          try {
            result = await mcpClientManager.callTool(
              parsed.serverId,
              parsed.toolName,
              tc.args as Record<string, unknown>
            )
          } catch (err: unknown) {
            result = {
              error: `MCP call failed: ${err instanceof Error ? err.message : String(err)}`
            }
          }
        } else {
          result = { error: `Could not parse MCP tool name: ${tc.name}` }
        }
      } else {
        result = await toolRegistry.execute(tc.name, tc.args, {
          projectRoot: context.projectPath,
          projectId: context.projectId,
          agentId: context.agentId,
          conversationId: context.messageId,
          toolCallId: tc.id
        })
      }

      if (tc.name === 'terminal_exec' && result?.timedOut === true && !context.disableQuotaLimits) {
        forceFinalSynthesis = true
        forcedFinalSynthesisReason = 'duplicate_loop'
      }
      if (
        tc.name === 'terminal_exec' &&
        typeof result?.failureKind === 'string' &&
        result.failureKind.startsWith('scaffold_')
      ) {
        forceFinalSynthesis = true
        forcedFinalSynthesisReason = 'duplicate_loop'
      }

      // PLAN-3A: Record successful tool call information in execution history
      if (result && !result.error) {
        const tcArgs = tc.args as Record<string, unknown>

        if (isDynamicMcpTool(tc.name)) {
          recordMcpStatusPoll({ toolCall: tc, context })
        }

        if (tc.name === 'readFile') {
          context.fullReadHistory.add(normalizePathValue(String(tcArgs.path || '')))
          const relativePath = String(tcArgs.path || '')
            .replace(context.projectPath, '')
            .replace(/^\//, '')
          markInspected(context.targetCoverage, relativePath, context.steps + 1)
        }

        // Record located targets
        if (tc.name === 'grepFile') {
          const grepRes = result as {
            matches?: Array<{ line: number; is_match: boolean }>
            path?: string
          }
          if (Array.isArray(grepRes.matches)) {
            const pattern =
              typeof tcArgs.pattern === 'string'
                ? tcArgs.pattern.trim().replace(/\s+/g, ' ').toLowerCase()
                : ''
            if (pattern) {
              const found = grepRes.matches
                .filter((m) => m.is_match && m.line > 0)
                .map((m) => ({
                  path: normalizePathValue(String(grepRes.path || tcArgs.path)),
                  line: m.line,
                  step: context.steps + 1
                }))
              if (found.length > 0) {
                const existing = context.locatedTargets.get(pattern) || []
                context.locatedTargets.set(pattern, [...existing, ...found])
              }
            }
          }
        } else if (tc.name === 'searchCode') {
          const searchRes = result as { files?: string[] }
          if (Array.isArray(searchRes.files)) {
            discoverTargets(
              context.targetCoverage,
              searchRes.files.map((file) =>
                file.replace(context.projectPath, '').replace(/^\//, '')
              ),
              context.steps + 1
            )
            const pattern = normalizeSearchPattern(tcArgs.pattern)
            if (pattern) {
              context.searchHistory.push({
                directory: normalizeSearchDirectory(tcArgs.directory),
                pattern,
                matchedFiles: searchRes.files.map((file) => normalizePathValue(file)),
                step: context.steps + 1,
                scopeIntent:
                  tcArgs.scopeIntent === 'user_requested_repeat'
                    ? 'user_requested_repeat'
                    : ('primary' satisfies SearchScopeIntent),
                resultIntent:
                  tcArgs.resultIntent === 'match_context'
                    ? 'match_context'
                    : ('files_only' satisfies SearchResultIntent)
              })
            }
          }
        }

        // Record read ranges
        if (tc.name === 'readFileLines') {
          const targetPath = normalizePathValue(String(tcArgs.path || ''))
          const startLine = Number(tcArgs.startLine || 1)
          const endLine = Number(tcArgs.endLine || startLine)
          const exists = context.readRangeHistory.some(
            (past) =>
              past.path === targetPath && past.startLine === startLine && past.endLine === endLine
          )
          if (!exists) {
            context.readRangeHistory.push({
              path: targetPath,
              startLine,
              endLine,
              step: context.steps + 1
            })
          }
        }

        // Record successful write operations
        if (result.success === true && WRITE_TOOL_NAMES.has(tc.name)) {
          const mutationPaths: string[] = []
          if (typeof tcArgs.path === 'string' && tcArgs.path) {
            mutationPaths.push(normalizePathValue(tcArgs.path))
          }

          const batchEntries =
            tc.name === 'createFiles' && Array.isArray(result.files)
              ? result.files
              : tc.name === 'createFolders' && Array.isArray(result.folders)
                ? result.folders
                : []
          for (const entry of batchEntries) {
            if (
              entry &&
              typeof entry === 'object' &&
              (entry as Record<string, unknown>).success === true &&
              typeof (entry as Record<string, unknown>).path === 'string'
            ) {
              mutationPaths.push(
                normalizePathValue(String((entry as Record<string, unknown>).path))
              )
            }
          }

          for (const targetPath of mutationPaths) {
            context.writeHistory.push({
              path: targetPath,
              toolName: tc.name,
              success: true,
              step: context.steps + 1
            })
            markModified(
              context.targetCoverage,
              targetPath.replace(context.projectPath, '').replace(/^\//, ''),
              context.steps + 1
            )
          }
        }

        // Discover targets from listFiles and getProjectTree results
        if (tc.name === 'listFiles' && Array.isArray(result.entries)) {
          discoverTargetEntries(
            context.targetCoverage,
            classifyStructuralListingTargets({
              entries: result.entries.map((entry: any) => ({
                ...entry,
                path:
                  typeof entry.path === 'string'
                    ? entry.path.replace(context.projectPath, '').replace(/^\//, '')
                    : entry.name || ''
              })),
              prompt: context.prompt,
              discoveryRoot: String(tcArgs.directory || '')
            }),
            context.steps + 1
          )
        }
        if (tc.name === 'getProjectTree' && Array.isArray(result.filePaths)) {
          const scopedPaths = filterDiscoveredPathsByPromptScope({
            paths: result.filePaths as string[],
            prompt: context.prompt,
            discoveryRoot: String(tcArgs.directory || '')
          })
          discoverTargets(context.targetCoverage, scopedPaths, context.steps + 1)
        }
      }
    }

    if (isWebTool && !isBlockedOrDenied) {
      if (tc.name === 'webResearch') {
        handledWebResearchInRound.value = true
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

    // Phase 3C-A: Store raw result in-memory for potential rehydration.
    // The raw result is preserved here; only the compact form goes to the LLM.
    if (result && !isBlockedOrDenied) {
      context.rawResults.store(tc.id, tc.name, result)
    }

    // Phase 3C-A: Build compact result for LLM context.
    // Tools with a registered compactor get deterministic compression;
    // others fall back to the existing generic trim.
    let resultForContext: unknown
    const shouldPreserveBoundedReadFile =
      context.toolGovernor.taskType === 'bounded_file_analysis' && tc.name === 'readFile'

    if (shouldPreserveBoundedReadFile) {
      resultForContext =
        context.providerId === 'agentrouter'
          ? trimToolResultForAgentRouter(result)
          : tokenManager.trimToolResult(result)
    } else if (hasCompactor(tc.name)) {
      const { compact } = compactToolResult(tc.name, result, tc.args as Record<string, unknown>)
      resultForContext =
        context.providerId === 'agentrouter'
          ? trimToolResultForAgentRouter(compact)
          : tokenManager.trimToolResult(compact)
    } else {
      resultForContext =
        context.providerId === 'agentrouter'
          ? trimToolResultForAgentRouter(result)
          : tokenManager.trimToolResult(result)
    }

    let finalResultForContext = resultForContext
    if (
      !isBlockedOrDenied &&
      [
        'searchCode',
        'readFile',
        'readFileLines',
        'grepFile',
        'getFileOutline',
        'getProjectTree',
        'listFiles'
      ].includes(tc.name)
    ) {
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

    const durationMs = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
    const toolStatus =
      result &&
      typeof result === 'object' &&
      'skipped' in result &&
      Boolean((result as Record<string, unknown>).skipped)
        ? 'skipped'
        : result &&
            typeof result === 'object' &&
            (Boolean((result as Record<string, unknown>).error) ||
              (result as Record<string, unknown>).success === false ||
              (result as Record<string, unknown>).timedOut === true)
          ? 'failed'
          : 'completed'
    const resultSizeBytes = Buffer.byteLength(JSON.stringify(result ?? null), 'utf8')
    const contextResultSizeBytes = Buffer.byteLength(
      JSON.stringify(finalResultForContext ?? null),
      'utf8'
    )
    recordGovernorResult({
      state: context.toolGovernor,
      toolCall: tc,
      result: (result || {}) as Record<string, unknown>,
      status: toolStatus,
      rawResultBytes: resultSizeBytes,
      contextResultBytes: contextResultSizeBytes
    })

    logToolResult(context.agentId, context.steps + 1, tc.name, result, durationMs)

    context.event.emit('agent:tool-call-complete', {
      toolCallId: tc.id,
      step: context.steps + 1,
      toolName: tc.name,
      toolArgs: tc.args,
      messageId: context.messageId,
      status: toolStatus,
      result,
      durationMs: durationMs,
      resultSizeBytes,
      sessionId: context.sessionId
    })

    // Compute a content hash from the RAW result (pre-compaction) so that
    // pruneOlderToolResults can identify duplicate reads across steps.
    // Key includes toolName + normalized args to avoid false matches across tools/paths.
    const contentHashInput =
      tc.name + '|' + JSON.stringify(tc.args ?? {}) + '|' + JSON.stringify(result ?? null)
    const contentHash = createHash('sha1').update(contentHashInput).digest('hex').slice(0, 16)

    toolResults.push({
      callId: tc.id,
      name: tc.name,
      result: finalResultForContext,
      contentHash
    })
    context.lastToolResultsForFallback.push({
      name: tc.name,
      result: result as Record<string, unknown>
    })

    if (context.projectId) {
      // Update existing running tool call with result
      try {
        console.log(
          `🟢 [UPDATE] Updating tool call to success: ${tc.name} (${tc.id.substring(0, 8)}...)`
        )
        const updateToolCall = db.prepare(`
          UPDATE tool_calls 
          SET tool_result = ?, status = ?
          WHERE id = ?
        `)
        const updateResult = updateToolCall.run(
          resultForContext === undefined ? null : JSON.stringify(resultForContext),
          'success',
          tc.id
        )
        console.log(`   ✅ Updated: ${updateResult.changes} rows affected`)
        console.log(`   Duration: ${durationMs}ms, Result size: ${resultSizeBytes} bytes`)
      } catch (error) {
        console.error(`   ❌ Failed to update tool call:`, error)
      }

      toolCallsToSave.push({
        id: tc.id,
        conversationId: context.messageId,
        projectId: context.projectId,
        agentId: context.agentId,
        step: context.steps + 1,
        toolName: tc.name,
        toolArgs: compressArgsForDB(tc.name, tc.args as Record<string, unknown>),
        toolResult: resultForContext,
        status: toolStatus,
        durationMs: durationMs,
        resultSizeBytes,
        agentTier: context.agentTier,
        parentRunId: context.parentRunId
      })
    }
  }

  // Partition tool calls by category
  const parallelizable: { tc: ToolCall; index: number }[] = []
  const sequential: ToolCall[] = []

  for (let i = 0; i < effectiveToolCalls.length; i++) {
    const tc = effectiveToolCalls[i]
    if (canRunToolCallInParallel(tc.name)) {
      parallelizable.push({ tc, index: i })
    } else {
      sequential.push(tc)
    }
  }

  // Execute parallelizable tool calls with race-safe pre-computation
  if (parallelizable.length > 0) {
    // Pre-compute dedup, web budget, and quota state BEFORE spawning parallel
    // promises. This eliminates TOCTOU races on shared Sets/counters.
    const preBlockedMap = new Map<
      string,
      {
        isDuplicate: boolean
        argsString: string
        webBlocked: boolean
        quotaBlocked: boolean
        governorDecision: ToolGovernorDecision
      }
    >()

    for (const { tc } of parallelizable) {
      const isDedupExempt = DEDUP_EXEMPT_TOOLS.has(tc.name)
      let isDuplicate = false
      let argsString = ''
      let webBlocked = false
      let quotaBlocked = false

      // Dedup check
      if (!isDedupExempt) {
        argsString = normalizeToolArgsForDedup(tc.name, tc.args)
        isDuplicate = context.executedToolCalls.some(
          (past) => past.name === tc.name && past.args === argsString
        )
        if (!isDuplicate) {
          context.executedToolCalls.push({ name: tc.name, args: argsString })
        }
      }

      const governorDecision = evaluateToolCall({
        toolCall: tc,
        context,
        canonicalArgs: argsString,
        isDuplicate
      })
      recordGovernorDecision(context.toolGovernor, governorDecision)
      const governorBlocked = governorDecision.action !== 'allow'
      if (governorBlocked) {
        context.executedToolCalls = context.executedToolCalls.filter(
          (past) => !(past.name === tc.name && past.args === argsString)
        )
      } else if (tc.name === 'readFileLines') {
        // Reserve immediately so later calls in this parallel batch see it.
        const tcArgs = tc.args as Record<string, unknown>
        const targetPath = normalizePathValue(String(tcArgs.path || ''))
        const startLine = Number(tcArgs.startLine || 1)
        const endLine = Number(tcArgs.endLine || startLine)
        context.readRangeHistory.push({
          path: targetPath,
          startLine,
          endLine,
          step: context.steps + 1
        })
      }

      // Search quota pre-check
      if (
        !isDuplicate &&
        !governorBlocked &&
        [
          'searchCode',
          'readFile',
          'readFileLines',
          'grepFile',
          'getFileOutline',
          'getProjectTree',
          'listFiles'
        ].includes(tc.name)
      ) {
        context.searchToolCount++
        if (context.searchToolCount > context.maxSearchQuota && !context.disableQuotaLimits) {
          quotaBlocked = true
        }
      }

      // Web budget pre-check & reservation
      if (!isDuplicate && !governorBlocked && isWebToolName(tc.name)) {
        if (tc.name === 'webResearch' && handledWebResearchInRound.value) {
          webBlocked = true
        }
        if (!webBlocked && tc.name === 'webResearch') {
          const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
          if (normalizedQuery && context.webBudget.seenQueries.has(normalizedQuery)) {
            webBlocked = true
          } else if (normalizedQuery) {
            context.webBudget.seenQueries.add(normalizedQuery)
          }
          if (!webBlocked) {
            handledWebResearchInRound.value = true
          }
        }
        if (!webBlocked && tc.name === 'webFetch') {
          const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
          if (normalizedUrl && context.webBudget.seenUrls.has(normalizedUrl)) {
            webBlocked = true
          } else if (normalizedUrl) {
            context.webBudget.seenUrls.add(normalizedUrl)
          }
        }
      }

      preBlockedMap.set(tc.id, {
        isDuplicate,
        argsString,
        webBlocked,
        quotaBlocked,
        governorDecision
      })
    }

    // Execute parallel calls with per-category concurrency cap:
    //   read/filesystem: MAX_CONCURRENT_READ — prevents context window flood
    //   web/mcp: MAX_CONCURRENT_WEB — respects external server rate limits
    const webGroup = parallelizable.filter(({ tc }) => isExternalToolName(tc.name))
    const readGroup = parallelizable.filter(({ tc }) => !isExternalToolName(tc.name))

    const [readSettled, webSettled] = await Promise.all([
      runConcurrentCapped(
        readGroup.map(
          ({ tc }) =>
            () =>
              executeSingle(tc, preBlockedMap.get(tc.id))
        ),
        MAX_CONCURRENT_READ
      ),
      runConcurrentCapped(
        webGroup.map(
          ({ tc }) =>
            () =>
              executeSingle(tc, preBlockedMap.get(tc.id))
        ),
        MAX_CONCURRENT_WEB
      )
    ])

    for (const [idx, s] of readSettled.entries()) {
      if (s.status === 'rejected')
        console.error(`[Parallel dispatch] Tool ${readGroup[idx].tc.name} rejected:`, s.reason)
    }
    for (const [idx, s] of webSettled.entries()) {
      if (s.status === 'rejected')
        console.error(`[Parallel dispatch] Tool ${webGroup[idx].tc.name} rejected:`, s.reason)
    }
  }

  // Execute sequential tool calls sequentially (these mutate shared state,
  // e.g. terminal, write, delete — must be ordered)
  for (const tc of sequential) {
    await executeSingle(tc)
  }

  // Add warning results for truncated tool calls
  if (currentToolCalls.length > MAX_TOOL_CALLS_PER_STEP) {
    recordGovernorPerStepDropped(
      context.toolGovernor,
      currentToolCalls.length - MAX_TOOL_CALLS_PER_STEP
    )
    for (let i = MAX_TOOL_CALLS_PER_STEP; i < currentToolCalls.length; i++) {
      const tc = currentToolCalls[i]
      recordGovernorDecision(context.toolGovernor, {
        action: 'skip_redundant',
        reason: 'per_step_tool_limit',
        result: { skipped: true }
      })
      toolResults.push({
        callId: tc.id,
        name: tc.name,
        result: {
          warning: `Tool call limit per step reached (${MAX_TOOL_CALLS_PER_STEP}). "${tc.name}" was not executed. Consolidate your remaining work into fewer tool calls — batch related reads together and stop after the edit is done.`,
          skipped: true
        }
      })
    }
  }

  logGovernorMetrics(context)

  return {
    toolResults,
    toolCallsToSave,
    forceWebSynthesis,
    forcedSynthesisByWebResearch,
    forceFinalSynthesis,
    forcedFinalSynthesisReason
  }
}
