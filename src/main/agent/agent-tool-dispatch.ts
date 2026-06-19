import { randomUUID } from 'crypto'
import db from '../db'
import { toolRegistry } from '../tools/tool-registry'
import { trimToolResultForAgentRouter } from '../providers/agentrouter-sanitize'
import { tokenManager } from '../services/token-manager'
import { logToolCall, logToolResult } from '../logger'
import { classifyCommand } from '../terminal/terminal-safety'
import { permissionManager } from './permission-manager'
import { getToolCategory, requiresPermission, describeToolAction } from '../tools/tool-categories'
import { normalizeToolArgsForDedup, normalizePathValue } from './search-read-quota'
import {
  isWebToolName,
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl,
  buildWebBudgetResult
} from './web-budget'
import { agentSessionManager } from './agent-session'
import {
  evaluateListFilesCoverage,
  findRedundantSearch,
  findSufficientFileSearch,
  normalizeSearchDirectory,
  normalizeSearchPattern
} from './tool-call-hygiene'
import type { SearchResultIntent, SearchScopeIntent } from './tool-call-hygiene'
import type { AgentExecutionContext } from './agent-executor-context'
import type { ToolCall } from '../providers/types'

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
const WRITE_OPS_PER_FILE_LIMIT = 2
/** Write tool names that count toward the per-file budget. */
const WRITE_TOOL_NAMES = new Set(['patchFile', 'editFile', 'createFile'])
/** Maximum tool calls allowed per step (per model response). Prevents runaway tool usage. */
const MAX_TOOL_CALLS_PER_STEP = 4
/** Maximum total tool calls across all steps in a single run. Prevents runaway loops
 *  while allowing multi-file edits (2 files may need ~10 calls: search×2 + read×2 + edit×2
 *  + buffer for ambiguous matches or verification). */
const MAX_TOTAL_TOOL_CALLS_PER_RUN = 12

/**
 * Truncates large content-like fields in tool args before persisting to SQLite.
 *
 * Full content is still sent to the model in the current turn — this compression
 * only affects the `tool_calls.tool_args` column in the database to prevent
 * storage bloat from repeated editFile/createFile operations.
 */
const DB_ARG_TRUNCATE_THRESHOLD = 10_000
const DB_COMPRESSIBLE_KEYS = ['content', 'new_str', 'old_str', 'anchor_str', 'command']
const DB_COMPRESSIBLE_TOOLS = new Set(['editFile', 'createFile', 'patchFile', 'terminalExec'])

function compressArgsForDB(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  if (!DB_COMPRESSIBLE_TOOLS.has(toolName)) return args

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
 * Performs hygiene and redundancy checks for a tool call.
 */
function checkHygiene(
  tc: ToolCall,
  context: AgentExecutionContext,
  argsString: string
): { blocked: boolean; result?: Record<string, unknown> } {
  const tcArgs = tc.args as Record<string, unknown>

  // 1. Cross-tool listFiles coverage check
  if (tc.name === 'listFiles') {
    const directory = normalizePathValue(String(tcArgs?.directory || ''))
    const purpose = String(tcArgs?.purpose || '')
    const coverageDecision = evaluateListFilesCoverage({
      directory,
      purpose,
      searchCoverageHistory: context.searchHistory
    })

    if (coverageDecision.blocked && coverageDecision.coverage) {
      const coverage = coverageDecision.coverage
      console.warn(
        `[HYGIENE-BLOCKED] listFiles search follow-up already covered by searchCode scope "${coverage.directory}".`
      )
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'covered_by_search',
          message: context.useEnglishPrompt
            ? `listFiles was skipped because searchCode already searched "${coverage.directory}" recursively for "${coverage.pattern}" and found ${coverage.matchedFiles.length} matching file(s). Use those matched files directly. Use purpose "structure" only when you genuinely need directory shape, or "existence_check" to verify a specific path.`
            : `listFiles dilewati karena searchCode sudah mencari pola "${coverage.pattern}" secara rekursif dalam "${coverage.directory}" dan menemukan ${coverage.matchedFiles.length} berkas. Gunakan langsung hasil tersebut. Gunakan purpose "structure" hanya jika benar-benar membutuhkan bentuk direktori, atau "existence_check" untuk memeriksa path tertentu.`,
          coveredDirectory: coverage.directory,
          matchedFiles: coverage.matchedFiles
        }
      }
    }
  }

  // 2. Scope-aware recursive search checks
  if (tc.name === 'searchCode') {
    const pattern = normalizeSearchPattern(tcArgs.pattern)
    const directory = normalizeSearchDirectory(tcArgs.directory)
    const scopeIntent =
      tcArgs.scopeIntent === 'user_requested_repeat' ? 'user_requested_repeat' : 'primary'
    const redundantSearch = findRedundantSearch({
      directory,
      pattern,
      scopeIntent,
      searchHistory: context.searchHistory
    })

    if (redundantSearch) {
      console.warn(
        `[HYGIENE-SKIPPED] searchCode scope "${directory}" already covered by "${redundantSearch.directory}".`
      )
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'covered_by_search',
          message: context.useEnglishPrompt
            ? `This search was skipped because the pattern "${pattern}" was already searched in the equal or broader scope "${redundantSearch.directory}". Use the existing matching file list. If the user explicitly requested this second scope, call searchCode with scopeIntent "user_requested_repeat".`
            : `Pencarian ini dilewati karena pola "${pattern}" sudah dicari pada scope yang sama atau lebih luas, yaitu "${redundantSearch.directory}". Gunakan daftar berkas yang sudah ditemukan. Jika user secara eksplisit meminta scope kedua ini, gunakan scopeIntent "user_requested_repeat".`
        }
      }
    }
  }

  // 3. A file-only search already answered which files match. Per-file grep adds
  // no value unless the original search declared that line context is required.
  if (tc.name === 'grepFile') {
    const pattern = normalizeSearchPattern(tcArgs.pattern)
    const targetPath = normalizePathValue(String(tcArgs.path || ''))
    const sufficientSearch = findSufficientFileSearch({
      path: targetPath,
      pattern,
      searchHistory: context.searchHistory
    })

    if (sufficientSearch) {
      console.warn(
        `[HYGIENE-SKIPPED] grepFile on "${targetPath}" is unnecessary after files-only search.`
      )
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'search_result_sufficient',
          message: context.useEnglishPrompt
            ? `grepFile was skipped because searchCode already confirmed that "${targetPath}" matches "${pattern}", and the requested result was file names only. Answer from the existing file list.`
            : `grepFile dilewati karena searchCode sudah memastikan "${targetPath}" cocok dengan pola "${pattern}", sedangkan hasil yang diminta hanya daftar nama berkas. Jawab menggunakan daftar yang sudah ada.`
        }
      }
    }
  }

  // 4. Similar grepFile check on the same file
  if (tc.name === 'grepFile') {
    const pattern = normalizeSearchPattern(tcArgs.pattern)
    const targetPath = normalizePathValue(String(tcArgs.path || ''))
    const isRedundantGrep = context.executedToolCalls.some((past) => {
      if (past.name !== 'grepFile' || past.args === argsString) return false
      try {
        const pastArgs = JSON.parse(past.args) as Record<string, unknown>
        return (
          normalizeSearchPattern(pastArgs.pattern) === pattern &&
          normalizePathValue(String(pastArgs.path || '')) === targetPath
        )
      } catch {
        return false
      }
    })

    if (isRedundantGrep) {
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'duplicate_search',
          message: context.useEnglishPrompt
            ? `grepFile was skipped because this pattern was already searched in "${targetPath}". Use the existing matches.`
            : `grepFile dilewati karena pola ini sudah dicari dalam "${targetPath}". Gunakan hasil yang sudah ada.`
        }
      }
    }
  }

  // 5. Overlapping readFileLines check
  if (tc.name === 'readFileLines') {
    const targetPath = normalizePathValue(String(tcArgs?.path || ''))
    const startLine = Number(tcArgs?.startLine || 1)
    const endLine = Number(tcArgs?.endLine || startLine)

    const fullyContainedRecord = context.readRangeHistory.find(
      (past) => past.path === targetPath && startLine >= past.startLine && endLine <= past.endLine
    )

    if (fullyContainedRecord) {
      console.warn(
        `[HYGIENE-BLOCKED] readFileLines range [${startLine}:${endLine}] fully contained in past range [${fullyContainedRecord.startLine}:${fullyContainedRecord.endLine}] (step ${fullyContainedRecord.step})`
      )
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'overlapping_read',
          message: context.useEnglishPrompt
            ? `The requested line range [${startLine}:${endLine}] is fully contained within a range already read in step ${fullyContainedRecord.step} ([${fullyContainedRecord.startLine}:${fullyContainedRecord.endLine}]). Do not read it again. Use the existing content or proceed with your next action.`
            : `Rentang baris yang diminta [${startLine}:${endLine}] sudah sepenuhnya dibaca pada langkah ${fullyContainedRecord.step} ([${fullyContainedRecord.startLine}:${fullyContainedRecord.endLine}]). Jangan membaca ulang. Gunakan konten yang sudah ada atau lanjutkan ke tindakan berikutnya.`
        }
      }
    }
  }

  // 6. Post-patch Verification check
  if (['readFile', 'readFileLines', 'grepFile'].includes(tc.name)) {
    const targetPath = normalizePathValue(String(tcArgs?.path || ''))
    const currentStep = context.steps + 1
    const writtenRecord = context.writeHistory.find(
      (past) => past.path === targetPath && past.success && currentStep - past.step <= 2
    )
    if (writtenRecord) {
      console.warn(
        `[HYGIENE-BLOCKED] Read/verify blocked on successfully edited file: ${targetPath}`
      )
      return {
        blocked: true,
        result: {
          skipped: true,
          reason: 'post_write_verification',
          message: context.useEnglishPrompt
            ? `The file "${targetPath}" was successfully modified in step ${writtenRecord.step} using ${writtenRecord.toolName}. Do not read or verify the file again. Trust the success status returned by the tool, summarize your changes, and proceed to the next task.`
            : `Berkas "${targetPath}" telah berhasil dimodifikasi pada langkah ${writtenRecord.step} menggunakan ${writtenRecord.toolName}. Jangan membaca atau memverifikasi berkas itu lagi. Percayai status sukses yang dikembalikan oleh tool, rangkum perubahan Anda, dan lanjutkan ke tugas berikutnya.`
        }
      }
    }
  }

  return { blocked: false }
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
}> {
  // D. Cumulative tool call budget: prevent multi-batch workaround (e.g., 2 batches
  // of 4 calls = 8 total). If the run already used too many calls, force synthesis.
  if (context.executedToolCalls.length >= MAX_TOTAL_TOOL_CALLS_PER_RUN) {
    console.warn(
      `Cumulative tool call limit reached: ${context.executedToolCalls.length}/${MAX_TOTAL_TOOL_CALLS_PER_RUN}. Forcing synthesis.`
    )
    return {
      toolResults: currentToolCalls.map((tc) => ({
        callId: tc.id,
        name: tc.name,
        result: {
          warning: `Total tool call limit reached (${MAX_TOTAL_TOOL_CALLS_PER_RUN} calls). Stop making tool calls and synthesize your final answer from existing findings.`,
          skipped: true
        }
      })),
      toolCallsToSave: [],
      forceWebSynthesis: false,
      forcedSynthesisByWebResearch: false,
      forceFinalSynthesis: true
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
  const handledWebResearchInRound = { value: false }

  // 1. Get agent configuration (cached for this dispatch batch)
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

    if (isDuplicate) {
      context.duplicateToolCallCount++
      console.warn(
        `[DEDUP-BLOCKED] ${tc.name} blocked as duplicate (total duplicates: ${context.duplicateToolCallCount})`
      )
      result = {
        skipped: true,
        reason: 'duplicate_tool_call',
        message: `Duplicate tool call skipped. You have already executed the tool "${tc.name}" with the exact same arguments in a previous step. Do not repeat the same query. Proceed to synthesize your answer from existing findings.`
      }
      isBlockedOrDenied = true
      if (context.duplicateToolCallCount >= DUPLICATE_TOOL_CALL_STOP_THRESHOLD) {
        forceFinalSynthesis = true
      }
    } else if (!isDedupExempt && !preBlocked) {
      context.executedToolCalls.push({ name: tc.name, args: argsString })
    }

    // PLAN-3A: Hygiene checks (use pre-computed state if available, otherwise run checks)
    if (!isBlockedOrDenied) {
      const preBlockedHygiene = preBlocked as any
      if (preBlockedHygiene?.hygieneBlocked) {
        result = preBlockedHygiene.hygieneResult
        isBlockedOrDenied = true
      } else {
        const hygieneRes = checkHygiene(tc, context, argsString)
        if (hygieneRes.blocked) {
          result = hygieneRes.result
          isBlockedOrDenied = true
          context.executedToolCalls = context.executedToolCalls.filter(
            (past) => !(past.name === tc.name && past.args === argsString)
          )
        } else {
          // Reserve range for sequential tool executions
          if (tc.name === 'readFileLines') {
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
        }
      }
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
      } else {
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

      // PLAN-3A: Record successful tool call information in execution history
      if (result && !result.error) {
        const tcArgs = tc.args as Record<string, unknown>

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
          const targetPath = normalizePathValue(String(tcArgs.path || ''))
          context.writeHistory.push({
            path: targetPath,
            toolName: tc.name,
            success: true,
            step: context.steps + 1
          })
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

    const resultForContext =
      context.providerId === 'agentrouter'
        ? trimToolResultForAgentRouter(result)
        : tokenManager.trimToolResult(result)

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

    const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
    const toolStatus =
      result &&
      typeof result === 'object' &&
      'skipped' in result &&
      Boolean((result as Record<string, unknown>).skipped)
        ? 'skipped'
        : result &&
            typeof result === 'object' &&
            'error' in result &&
            Boolean((result as Record<string, unknown>).error)
          ? 'failed'
          : 'completed'
    const resultSizeBytes = Buffer.byteLength(JSON.stringify(result ?? null), 'utf8')
    logToolResult(context.agentId, context.steps + 1, tc.name, result, toolDuration)

    context.event.emit('agent:tool-call-complete', {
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
        toolArgs: compressArgsForDB(tc.name, tc.args as Record<string, unknown>),
        toolResult: resultForContext,
        status: toolStatus,
        durationMs: toolDuration,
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
    const category = getToolCategory(tc.name)
    if (['read', 'web', 'mcp'].includes(category)) {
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
        hygieneBlocked: boolean
        hygieneResult?: Record<string, unknown>
      }
    >()

    for (const { tc } of parallelizable) {
      const isDedupExempt = DEDUP_EXEMPT_TOOLS.has(tc.name)
      let isDuplicate = false
      let argsString = ''
      let webBlocked = false
      let quotaBlocked = false
      let hygieneBlocked = false
      let hygieneResult: Record<string, unknown> | undefined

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

      // Hygiene precheck & range reservation (prevents intra-batch races)
      if (!isDuplicate) {
        const hygieneRes = checkHygiene(tc, context, argsString)
        if (hygieneRes.blocked) {
          hygieneBlocked = true
          hygieneResult = hygieneRes.result
          context.executedToolCalls = context.executedToolCalls.filter(
            (past) => !(past.name === tc.name && past.args === argsString)
          )
        } else {
          // Reserve the range immediately so subsequent calls in the same parallel batch see it
          if (tc.name === 'readFileLines') {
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
        }
      }

      // Search quota pre-check
      if (
        !isDuplicate &&
        !hygieneBlocked &&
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
        if (context.searchToolCount > context.maxSearchQuota) {
          quotaBlocked = true
        }
      }

      // Web budget pre-check & reservation
      if (!isDuplicate && !hygieneBlocked && isWebToolName(tc.name)) {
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
        hygieneBlocked,
        hygieneResult
      })
    }

    // Execute parallel calls with per-category concurrency cap:
    //   read/filesystem: MAX_CONCURRENT_READ — prevents context window flood
    //   web/mcp: MAX_CONCURRENT_WEB — respects external server rate limits
    const webGroup = parallelizable.filter(
      ({ tc }) => isWebToolName(tc.name) || tc.name.startsWith('context7_')
    )
    const readGroup = parallelizable.filter(
      ({ tc }) => !isWebToolName(tc.name) && !tc.name.startsWith('context7_')
    )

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
    for (let i = MAX_TOOL_CALLS_PER_STEP; i < currentToolCalls.length; i++) {
      const tc = currentToolCalls[i]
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

  return {
    toolResults,
    toolCallsToSave,
    forceWebSynthesis,
    forcedSynthesisByWebResearch,
    forceFinalSynthesis
  }
}
