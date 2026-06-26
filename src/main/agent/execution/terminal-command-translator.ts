import { toolRegistry } from '../../tools/tool-registry'
import type { ToolCall } from '../../providers/types'
import type { AgentExecutionContext } from '../runtime'

export type ForcedFinalSynthesisReason =
  | 'duplicate_loop'
  | 'total_tool_limit'
  | 'bounded_scope_complete'

export interface ParseGitCommandInput {
  command: string
  toolCallId: string
  availableToolNames: Set<string>
}

export interface ParsedGitCommandResult {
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

/**
 * Checks if a git diff command has compare syntax (e.g. branch..branch).
 */
export function isCompareStyleGitDiff(command: string): boolean {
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
export function tokenizeShellCommand(command: string): string[] | null {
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

/**
 * Translates a terminal execution git CLI call into a native git tool call.
 */
export function translateTerminalGitToolCall({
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

/**
 * Infers native tool name from a terminal CLI command.
 */
export function inferGitToolFromCommand(command: string): string | null {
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

/**
 * Checks if a terminal command matches a blocked read file analysis tool.
 */
export function getBlockedFileAnalysisShellCommand(command: string): string | null {
  const tokens = tokenizeShellCommand(command)
  if (!tokens || tokens.length === 0) return null

  const commandName = tokens[0].split('/').pop()?.toLowerCase() || ''
  return FILE_ANALYSIS_SHELL_COMMANDS.has(commandName) ? commandName : null
}

/**
 * Checks if a terminal command matches a blocked file mutation tool.
 */
export function getBlockedFilesystemMutationShellCommand(command: string): string | null {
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

/**
 * Normalizes terminal commands into clean family names to group timeouts/actions.
 */
export function normalizeTerminalCommandFamily(command: string): string {
  let normalized = command.trim().toLowerCase()
  normalized = normalized.replace(/^cd\s+[^&;|]+&&\s*/g, '')
  normalized = normalized.replace(/^\((.*)\)$/g, '$1')
  normalized = normalized.replace(/\s+2>&1\b/g, '')
  normalized = normalized.replace(/\s\|\s*(head|tail)\s+(-\d+|\d+)?\s*$/g, '')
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

/**
 * Checks if the context already has a timed out session for the same command family.
 */
export function hasTimedOutTerminalFamily(
  context: AgentExecutionContext,
  command: string
): boolean {
  const family = normalizeTerminalCommandFamily(command)
  if (!family) return false

  return context.lastToolResultsForFallback.some((entry) => {
    if (entry.name !== 'terminal_exec') return false
    const result = entry.result as Record<string, unknown>
    if (result.timedOut !== true) return false
    return normalizeTerminalCommandFamily(String(result.command || '')) === family
  })
}

/**
 * Checks if the context has an immediate terminal execution result.
 */
export function hasImmediateTerminalExecResult(context: AgentExecutionContext): boolean {
  const last = context.lastToolResultsForFallback[context.lastToolResultsForFallback.length - 1]
  if (!last || last.name !== 'terminal_exec') return false
  const result = last.result as Record<string, unknown>
  return Boolean(result.commandId || result.command || result.output || result.error)
}

/**
 * Gets the timeout limit in ms for specific command families.
 */
export function getTerminalTimeoutCapMs(command: string): number | null {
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

/**
 * Lists available tool names from the registry.
 */
export function getAvailableToolNames(context: AgentExecutionContext): Set<string> {
  if (context.availableToolNames && context.availableToolNames.size > 0) {
    return context.availableToolNames
  }
  return new Set(toolRegistry.list().map((tool) => tool.name))
}
