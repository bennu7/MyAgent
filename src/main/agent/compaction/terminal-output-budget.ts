import {
  TERMINAL_MAX_OUTPUT_CHARS,
  TERMINAL_OUTPUT_BUDGET_DEFAULT,
  TERMINAL_OUTPUT_BUDGET_INTERACTIVE,
  TERMINAL_OUTPUT_BUDGET_NOISY,
  type TerminalOutputFamily
} from './compact-types'

export interface ResolveTerminalOutputBudgetInput {
  /** Command string from tool args or result.command. */
  command?: string
  /** Live prompt from terminal_exec result (e.g. mysql>). */
  currentPrompt?: string
  isInteractivePrompt?: boolean
}

export interface ResolveTerminalOutputBudgetResult {
  family: TerminalOutputFamily
  maxChars: number
  reason: string
}

const INTERACTIVE_PROMPT_HINT =
  /mysql>|mariadb|postgres|=\>|sqlite>|jshell>|>>>|irb\(|node>|redis>/i

const INTERACTIVE_COMMAND =
  /^\s*(?:select|show|describe|desc|explain|with|use|pragma|\\d|\\dt|\\l|\\c|call)\b/i

const NOISY_COMMAND =
  /\b(?:npm\s+(?:test|run\s+test|run\s+build|install|ci)|pnpm\s+(?:test|install|build)|yarn\s+(?:test|install|build)|bun\s+(?:test|install|run\s+test)|npx\s+vitest|vitest|jest|mocha|pytest|cargo\s+test|go\s+test|tsc\b|typecheck|eslint|prettier|webpack|vite\s+build|docker\s+build|mvn\s+test|gradle\s+test)\b/i

/**
 * Classifies a terminal_exec invocation so compaction can use adaptive budgets.
 *
 * Interactive/SQL work needs a much larger window than test runners; blind 600-char
 * head-truncate previously forced multi-call schema audit loops.
 */
export function resolveTerminalOutputBudget({
  command = '',
  currentPrompt = '',
  isInteractivePrompt = false
}: ResolveTerminalOutputBudgetInput): ResolveTerminalOutputBudgetResult {
  const cmd = String(command || '')
  const prompt = String(currentPrompt || '')

  if (
    isInteractivePrompt ||
    INTERACTIVE_PROMPT_HINT.test(prompt) ||
    INTERACTIVE_COMMAND.test(cmd)
  ) {
    return {
      family: 'interactive',
      maxChars: TERMINAL_OUTPUT_BUDGET_INTERACTIVE,
      reason: 'interactive_or_sql'
    }
  }

  if (NOISY_COMMAND.test(cmd)) {
    return {
      family: 'noisy',
      maxChars: TERMINAL_OUTPUT_BUDGET_NOISY,
      reason: 'test_or_build_family'
    }
  }

  return {
    family: 'default',
    maxChars: TERMINAL_OUTPUT_BUDGET_DEFAULT,
    reason: 'default_shell'
  }
}

/**
 * Truncates keeping both the start (headers/context) and end (errors, prompt, last rows).
 * Head-only truncation was destroying failure tails and SQL result footers.
 */
export function truncateHeadTail(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value

  const omitted = value.length - maxChars
  const marker =
    `\n...[truncated middle: ~${omitted} chars omitted; ` +
    `use LIMIT/WHERE or a narrower query — full output is still in the PTY UI]\n`

  const available = maxChars - marker.length
  if (available < 200) {
    return (
      value.slice(0, Math.max(0, maxChars - 40)) +
      `\n...[truncated: ${value.length - maxChars} more chars]`
    )
  }

  const headLen = Math.floor(available * 0.6)
  const tailLen = available - headLen
  return value.slice(0, headLen) + marker + value.slice(value.length - tailLen)
}

/** @deprecated Prefer resolveTerminalOutputBudget — kept for simple imports. */
export function getDefaultTerminalMaxChars(): number {
  return TERMINAL_MAX_OUTPUT_CHARS
}
