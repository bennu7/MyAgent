import { randomUUID, createHash } from 'crypto'
import db from '../../db'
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
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl,
  buildWebBudgetResult
} from '../budget'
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
  classifyStructuralListingTargets,
  discoverTargets,
  discoverTargetEntries,
  filterDiscoveredPathsByPromptScope,
  markInspected,
  markModified
} from '../governor'
import { resolveToolCallFocusedPaths } from '../governor'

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

interface ParseGitCommandInput {
  command: string
  toolCallId: string
  availableToolNames: Set<string>
}

interface ParsedGitCommandResult {
  toolCall: ToolCall | null
  reason?: string
}

interface BuildToolCallInput {
  args: Record<string, unknown>
  name: string
  toolCallId: string
}

interface ExtractPositionalTokensResult {
  positional: string[]
  separatorIndex: number
}

const UNSUPPORTED_SHELL_GIT_PATTERN = /[|;&<>`$()]/
const FILE_ANALYSIS_SHELL_COMMANDS = new Set([
  'cat',
  'grep',
  'rg',
  'sed',
  'awk',
  'head',
  'tail',
  'find',
  'ls'
])
const FILESYSTEM_MUTATION_SHELL_COMMANDS = new Set(['rm', 'mv', 'cp', 'mkdir', 'rmdir'])

function isCompareStyleGitDiff(command: string): boolean {
  const afterDiff =
    command
      .replace(/^git\s+diff\s+/i, '')
      .split(/\s+--\s+/)[0]
      ?.trim() ?? ''
  if (!afterDiff) return false
  if (afterDiff.includes('..')) return true

  const positionalTokens = afterDiff
    .split(/\s+/)
    .filter((token) => token.length > 0 && !token.startsWith('-'))

  return positionalTokens.length >= 2
}

/**
 * Splits a simple shell command into tokens while preserving quoted substrings.
 *
 * This parser intentionally supports only straightforward commands because the
 * native git redirection layer must not reinterpret shell pipelines or other
 * control operators that would change execution semantics.
 */
function tokenizeShellCommand(command: string): string[] | null {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  for (let index = 0; index < command.length; index += 1) {
    const char = command[index]

    if (quote) {
      if (char === quote) {
        quote = null
      } else if (char === '\\' && index + 1 < command.length) {
        current += command[index + 1]
        index += 1
      } else {
        current += char
      }
      continue
    }

    if (char === '"' || char === "'") {
      quote = char
      continue
    }

    if (/\s/.test(char)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }

    if (char === '\\' && index + 1 < command.length) {
      current += command[index + 1]
      index += 1
      continue
    }

    current += char
  }

  if (quote) {
    return null
  }

  if (current.length > 0) {
    tokens.push(current)
  }

  return tokens
}

function buildNativeToolCall({ args, name, toolCallId }: BuildToolCallInput): ToolCall {
  return {
    id: toolCallId,
    name,
    args
  }
}

function extractPositionalTokens(tokens: string[]): ExtractPositionalTokensResult {
  const separatorIndex = tokens.indexOf('--')
  const beforeSeparator = separatorIndex >= 0 ? tokens.slice(0, separatorIndex) : tokens
  const positional = beforeSeparator.filter((token) => token.length > 0 && !token.startsWith('-'))

  return { positional, separatorIndex }
}

function extractGitPaths(tokens: string[]): string[] {
  const separatorIndex = tokens.indexOf('--')
  const rawPaths =
    separatorIndex >= 0
      ? tokens.slice(separatorIndex + 1)
      : tokens.filter((token) => token.length > 0 && !token.startsWith('-'))

  return [...new Set(rawPaths.map((token) => token.trim()).filter(Boolean))]
}

function hasUnsupportedFlag({
  allowedFlags,
  tokens
}: {
  allowedFlags: Set<string>
  tokens: string[]
}): boolean {
  return tokens.some((token) => token.startsWith('-') && token !== '--' && !allowedFlags.has(token))
}

function parseGitFormat(tokens: string[]): 'patch' | 'stat' | 'name-status' {
  if (tokens.includes('--name-status')) return 'name-status'
  if (tokens.includes('--stat')) return 'stat'
  return 'patch'
}

function parseGitLogLimit(tokens: string[]): number | undefined {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (/^-\d+$/.test(token)) {
      return Number(token.slice(1))
    }
    if (token === '-n' || token === '--max-count') {
      const next = Number(tokens[index + 1] ?? '')
      if (Number.isFinite(next) && next > 0) {
        return next
      }
    }
    if (token.startsWith('--max-count=')) {
      const parsed = Number(token.slice('--max-count='.length))
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed
      }
    }
  }

  return undefined
}

function parseGitCommitMessage(tokens: string[]): string | null {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token === '-m' || token === '--message') {
      return tokens[index + 1] ?? null
    }
    if (token.startsWith('--message=')) {
      return token.slice('--message='.length) || null
    }
  }

  return null
}

function parseGitDiffToolCall({
  availableToolNames,
  tokens,
  toolCallId
}: ParseGitCommandInput & { tokens: string[] }): ParsedGitCommandResult {
  const allowedFlags = new Set(['--cached', '--staged', '--stat', '--name-status', '--'])
  if (hasUnsupportedFlag({ allowedFlags, tokens })) {
    return { toolCall: null, reason: 'unsupported_diff_flag' }
  }

  const format = parseGitFormat(tokens)
  const paths = extractGitPaths(tokens)
  const { positional } = extractPositionalTokens(tokens)

  const comparisonToken = positional.find((token) => token.includes('...') || token.includes('..'))
  if (comparisonToken) {
    if (!availableToolNames.has('gitCompare')) {
      return { toolCall: null, reason: 'git_compare_not_visible' }
    }

    const delimiter = comparisonToken.includes('...') ? '...' : '..'
    const [base, target] = comparisonToken.split(delimiter)
    if (!base || !target) {
      return { toolCall: null, reason: 'invalid_compare_ref' }
    }

    return {
      toolCall: buildNativeToolCall({
        toolCallId,
        name: 'gitCompare',
        args: {
          base,
          target,
          comparisonMode: delimiter === '...' ? 'merge-base' : 'direct',
          ...(format !== 'patch' ? { format } : {}),
          ...(paths.length > 0 ? { paths } : {})
        }
      })
    }
  }

  if (positional.length >= 2) {
    if (!availableToolNames.has('gitCompare')) {
      return { toolCall: null, reason: 'git_compare_not_visible' }
    }

    return {
      toolCall: buildNativeToolCall({
        toolCallId,
        name: 'gitCompare',
        args: {
          base: positional[0],
          target: positional[1],
          comparisonMode: 'direct',
          ...(format !== 'patch' ? { format } : {}),
          ...(paths.length > 0 ? { paths } : {})
        }
      })
    }
  }

  const scope =
    tokens.includes('--cached') || tokens.includes('--staged')
      ? 'staged'
      : positional[0] === 'HEAD'
        ? 'head'
        : 'unstaged'

  if (positional.length > 1 || (positional.length === 1 && positional[0] !== 'HEAD')) {
    return { toolCall: null, reason: 'ambiguous_diff_arguments' }
  }

  return {
    toolCall: buildNativeToolCall({
      toolCallId,
      name: 'gitDiff',
      args: {
        ...(scope !== 'unstaged' ? { scope } : {}),
        ...(format !== 'patch' ? { format } : {}),
        ...(paths.length > 0 ? { paths } : {})
      }
    })
  }
}

function parseGitShowToolCall({
  availableToolNames,
  tokens,
  toolCallId
}: ParseGitCommandInput & { tokens: string[] }): ParsedGitCommandResult {
  if (!availableToolNames.has('gitShow')) {
    return { toolCall: null, reason: 'git_show_not_visible' }
  }

  const allowedFlags = new Set(['--stat', '--name-status', '--'])
  if (hasUnsupportedFlag({ allowedFlags, tokens })) {
    return { toolCall: null, reason: 'unsupported_show_flag' }
  }

  const format = parseGitFormat(tokens)
  const paths = extractGitPaths(tokens)
  const { positional } = extractPositionalTokens(tokens)
  const ref = positional[0] ?? 'HEAD'

  return {
    toolCall: buildNativeToolCall({
      toolCallId,
      name: 'gitShow',
      args: {
        ref,
        ...(format !== 'patch' ? { format } : {}),
        ...(paths.length > 0 ? { paths } : {})
      }
    })
  }
}

function translateTerminalGitToolCall({
  availableToolNames,
  command,
  toolCallId
}: ParseGitCommandInput): ParsedGitCommandResult {
  if (!command.trim().toLowerCase().startsWith('git')) {
    return { toolCall: null, reason: 'not_git' }
  }

  if (UNSUPPORTED_SHELL_GIT_PATTERN.test(command)) {
    return { toolCall: null, reason: 'shell_operator_not_supported' }
  }

  const tokens = tokenizeShellCommand(command)
  if (!tokens || tokens.length < 2 || tokens[0] !== 'git') {
    return { toolCall: null, reason: 'tokenize_failed' }
  }

  const subcommand = tokens[1]
  const rest = tokens.slice(2)

  switch (subcommand) {
    case 'status': {
      if (!availableToolNames.has('gitStatus')) {
        return { toolCall: null, reason: 'git_status_not_visible' }
      }
      const allowedFlags = new Set(['--short', '--porcelain', '-s', '-sb', '--'])
      if (hasUnsupportedFlag({ allowedFlags, tokens: rest })) {
        return { toolCall: null, reason: 'unsupported_status_flag' }
      }
      const paths = extractGitPaths(rest)
      return {
        toolCall: buildNativeToolCall({
          toolCallId,
          name: 'gitStatus',
          args: paths.length > 0 ? { paths } : {}
        })
      }
    }
    case 'diff':
      return parseGitDiffToolCall({ availableToolNames, command, toolCallId, tokens: rest })
    case 'show':
      return parseGitShowToolCall({ availableToolNames, command, toolCallId, tokens: rest })
    case 'log': {
      if (!availableToolNames.has('gitLog')) {
        return { toolCall: null, reason: 'git_log_not_visible' }
      }
      const allowedFlags = new Set(['--oneline', '-n', '--max-count'])
      if (
        rest.some(
          (token) =>
            token.startsWith('-') &&
            token !== '--' &&
            !allowedFlags.has(token) &&
            !/^-\d+$/.test(token) &&
            !token.startsWith('--max-count=')
        )
      ) {
        return { toolCall: null, reason: 'unsupported_log_flag' }
      }
      const limit = parseGitLogLimit(rest)
      return {
        toolCall: buildNativeToolCall({
          toolCallId,
          name: 'gitLog',
          args: typeof limit === 'number' ? { limit } : {}
        })
      }
    }
    case 'branch':
      if (!availableToolNames.has('gitBranch')) {
        return { toolCall: null, reason: 'git_branch_not_visible' }
      }
      if (rest.some((token) => token.startsWith('-') && token !== '-a')) {
        return { toolCall: null, reason: 'unsupported_branch_flag' }
      }
      return { toolCall: buildNativeToolCall({ toolCallId, name: 'gitBranch', args: {} }) }
    case 'remote':
      if (!availableToolNames.has('gitRemote')) {
        return { toolCall: null, reason: 'git_remote_not_visible' }
      }
      if (rest.some((token) => token.startsWith('-') && token !== '-v')) {
        return { toolCall: null, reason: 'unsupported_remote_flag' }
      }
      return { toolCall: buildNativeToolCall({ toolCallId, name: 'gitRemote', args: {} }) }
    case 'add': {
      if (!availableToolNames.has('gitAdd')) {
        return { toolCall: null, reason: 'git_add_not_visible' }
      }
      if (rest.some((token) => token.startsWith('-') && token !== '--')) {
        return { toolCall: null, reason: 'unsupported_add_flag' }
      }
      const files = extractGitPaths(rest)
      if (files.length === 0) {
        return { toolCall: null, reason: 'missing_add_paths' }
      }
      return {
        toolCall: buildNativeToolCall({
          toolCallId,
          name: 'gitAdd',
          args: { files }
        })
      }
    }
    case 'commit': {
      if (!availableToolNames.has('gitCommit')) {
        return { toolCall: null, reason: 'git_commit_not_visible' }
      }
      const allowedFlags = new Set(['-m', '--message', '--no-verify'])
      if (hasUnsupportedFlag({ allowedFlags, tokens: rest })) {
        return { toolCall: null, reason: 'unsupported_commit_flag' }
      }
      const message = parseGitCommitMessage(rest)
      if (!message) {
        return { toolCall: null, reason: 'missing_commit_message' }
      }
      return {
        toolCall: buildNativeToolCall({
          toolCallId,
          name: 'gitCommit',
          args: { message }
        })
      }
    }
    default:
      return { toolCall: null, reason: 'unsupported_git_subcommand' }
  }
}

function inferGitToolFromCommand(command: string): string | null {
  const trimmed = command.trim().toLowerCase()
  if (!trimmed.startsWith('git')) return null
  if (/^git\s+add\b/.test(trimmed)) return 'gitAdd'
  if (/^git\s+commit\b/.test(trimmed)) return 'gitCommit'
  if (/^git\s+status\b/.test(trimmed)) return 'gitStatus'
  if (/^git\s+diff\b/.test(trimmed)) {
    if (isCompareStyleGitDiff(trimmed)) {
      return 'gitCompare'
    }
    return 'gitDiff'
  }
  if (/^git\s+log\b/.test(trimmed)) return 'gitLog'
  if (/^git\s+branch\b/.test(trimmed)) return 'gitBranch'
  if (/^git\s+remote\b/.test(trimmed)) return 'gitRemote'
  if (/^git\s+show\b/.test(trimmed)) return 'gitShow'
  return null
}

function getBlockedFileAnalysisShellCommand(command: string): string | null {
  const tokens = tokenizeShellCommand(command)
  if (!tokens || tokens.length === 0) return null

  const commandName = tokens[0].split('/').pop()?.toLowerCase() || ''
  return FILE_ANALYSIS_SHELL_COMMANDS.has(commandName) ? commandName : null
}

function getBlockedFilesystemMutationShellCommand(command: string): string | null {
  const segments = command
    .split(/&&|\|\||;|\|/)
    .map((segment) => segment.trim())
    .filter(Boolean)

  for (const segment of segments) {
    const tokens = tokenizeShellCommand(segment)
    if (!tokens || tokens.length === 0) continue
    const commandName = tokens[0].split('/').pop()?.toLowerCase() || ''
    if (FILESYSTEM_MUTATION_SHELL_COMMANDS.has(commandName)) {
      return commandName
    }
  }

  return null
}

function normalizeTerminalCommandFamily(command: string): string {
  let normalized = command.trim().toLowerCase()
  normalized = normalized.replace(/^cd\s+[^&;|]+&&\s*/g, '')
  normalized = normalized.replace(/^\((.*)\)$/g, '$1')
  normalized = normalized.replace(/\s+2>&1\b/g, '')
  normalized = normalized.replace(/\s+\|\s*(head|tail)\s+(-\d+|\d+)?\s*$/g, '')
  normalized = normalized.replace(
    /\s*;\s*echo\s+["']?(?:-{0,3})?(?:exit|exitcode|done):?\$?\??.*$/g,
    ''
  )
  normalized = normalized.replace(/\s*;\s*echo\s+["']?\$?\??.*$/g, '')
  normalized = normalized.replace(/\bnode_modules\/\.bin\//g, '')
  normalized = normalized.replace(/\bnpx\s+/g, '')
  normalized = normalized.replace(/\bnpm\s+exec\s+/g, '')
  normalized = normalized.replace(/\s+/g, ' ').trim()

  if (/\bnpm\s+(install|i)\b|\b(pnpm|yarn|bun)\s+install\b/.test(normalized)) {
    return 'package_install'
  }
  if (/\b(vitest|jest|mocha|playwright|cypress)\b|\bnpm\s+(run\s+)?test\b/.test(normalized)) {
    return 'test_runner'
  }
  if (/\btsc\b|\bnpm\s+run\s+(typecheck|type-check|build)\b/.test(normalized)) {
    return 'typescript_or_build_check'
  }
  if (/\beslint\b|\bnpm\s+run\s+lint\b/.test(normalized)) {
    return 'lint_check'
  }
  return normalized
}

function hasTimedOutTerminalFamily(context: AgentExecutionContext, command: string): boolean {
  const family = normalizeTerminalCommandFamily(command)
  if (!family) return false

  return context.lastToolResultsForFallback.some((entry) => {
    if (entry.name !== 'terminal_exec') return false
    const result = entry.result as Record<string, unknown>
    if (result.timedOut !== true) return false
    return normalizeTerminalCommandFamily(String(result.command || '')) === family
  })
}

function hasImmediateTerminalExecResult(context: AgentExecutionContext): boolean {
  const last = context.lastToolResultsForFallback[context.lastToolResultsForFallback.length - 1]
  if (!last || last.name !== 'terminal_exec') return false
  const result = last.result as Record<string, unknown>
  return Boolean(result.commandId || result.command || result.output || result.error)
}

function getTerminalTimeoutCapMs(command: string): number | null {
  const family = normalizeTerminalCommandFamily(command)
  if (family === 'package_install') return 120_000
  if (
    family === 'test_runner' ||
    family === 'typescript_or_build_check' ||
    family === 'lint_check'
  ) {
    return 30_000
  }
  return null
}

function getAvailableToolNames(context: AgentExecutionContext): Set<string> {
  if (context.availableToolNames && context.availableToolNames.size > 0) {
    return context.availableToolNames
  }
  return new Set(toolRegistry.list().map((tool) => tool.name))
}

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

  // D. Cumulative tool call budget: prevent multi-batch workaround (e.g., 2 batches
  // of 4 calls = 8 total). If the run already used too many calls, force synthesis.
  const maxTotalCalls = MAX_TOTAL_TOOL_CALLS_BY_TASK[context.toolGovernor.taskType] || 12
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
      if (hasTimedOutTerminalFamily(context, command)) {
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
        const timeoutCapMs = getTerminalTimeoutCapMs(command)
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

      if (tc.name === 'terminal_exec' && result?.timedOut === true) {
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

    const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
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
    const progressEvents = recordGovernorResult({
      state: context.toolGovernor,
      toolCall: tc,
      result: (result || {}) as Record<string, unknown>,
      status: toolStatus,
      rawResultBytes: resultSizeBytes,
      contextResultBytes: contextResultSizeBytes
    })
    if (progressEvents.length > 0) {
      console.log(
        `[TOOL_GOVERNOR_PROGRESS] step=${context.steps + 1} tool=${tc.name} events=${progressEvents.join(',')}`
      )
    }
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
        if (context.searchToolCount > context.maxSearchQuota) {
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
