import type { AgentExecutionContext } from '../runtime/context'
import { resolveTerminalOutputBudget } from '../compaction/terminal-output-budget'

/** Block further wide dumps after this many truncated terminal_exec results in a run. */
export const TERMINAL_TRUNCATE_RETRY_LIMIT = 2

/**
 * Commands that tend to produce huge dumps and trigger re-query loops when truncated.
 * Narrow commands (LIMIT, single-table DESCRIBE) are allowed to continue.
 */
export function isWideTerminalDumpCommand(command: string): boolean {
  const c = String(command || '').trim()
  if (!c) return false

  // Explicitly narrow — never block these solely due to prior truncation
  if (/\blimit\s+\d+/i.test(c)) return false
  if (/^describe\s+[`"']?[\w.]+[`"']?\s*;?\s*$/i.test(c)) return false
  if (/^desc\s+[`"']?[\w.]+[`"']?\s*;?\s*$/i.test(c)) return false
  if (/^show\s+tables\b/i.test(c) && !/information_schema/i.test(c)) return false
  if (/^show\s+databases\b/i.test(c)) return false
  if (/^\\d\s+\w+/i.test(c)) return false // psql describe one relation
  if (/^\.schema\s+\w+/i.test(c)) return false // sqlite one table

  // Wide / multi-table / full-catalog dumps
  if (/information_schema/i.test(c)) return true
  if (/^select\b/i.test(c)) return true
  if (/^show\s+(full\s+)?(columns|fields|index|indexes|create|table\s+status)\b/i.test(c)) {
    return true
  }
  if (/^show\s+table\s+status\b/i.test(c)) return true

  return false
}

/**
 * Whether a past terminal_exec result was large enough that the model only saw a compact form.
 */
export function wasTerminalResultTruncatedForModel(
  result: Record<string, unknown>,
  commandHint = ''
): boolean {
  if (result.compacted === true || result.outputTruncated === true) {
    return true
  }
  const output = String(result.output ?? '')
  if (!output) return false
  const budget = resolveTerminalOutputBudget({
    command: String(result.command ?? commandHint ?? ''),
    currentPrompt: String(result.currentPrompt ?? ''),
    isInteractivePrompt: result.isInteractivePrompt === true
  })
  return output.length > budget.maxChars
}

/**
 * Count truncated terminal_exec results already in this run.
 */
export function countTruncatedTerminalExecs(context: AgentExecutionContext): number {
  return context.lastToolResultsForFallback.filter((entry) => {
    if (entry.name !== 'terminal_exec') return false
    return wasTerminalResultTruncatedForModel(entry.result)
  }).length
}

export interface TerminalTruncationBlockDecision {
  shouldBlock: boolean
  truncatedCount: number
  reason: string
  message: string
}

/**
 * After enough truncated terminal dumps, block further wide queries so the agent
 * synthesizes from existing evidence instead of one-table-at-a-time loops.
 */
export function evaluateTerminalTruncationLoop({
  context,
  command,
  useEnglish = false
}: {
  context: AgentExecutionContext
  command: string
  useEnglish?: boolean
}): TerminalTruncationBlockDecision {
  const truncatedCount = countTruncatedTerminalExecs(context)
  if (truncatedCount < TERMINAL_TRUNCATE_RETRY_LIMIT) {
    return {
      shouldBlock: false,
      truncatedCount,
      reason: 'under_limit',
      message: ''
    }
  }

  if (!isWideTerminalDumpCommand(command)) {
    return {
      shouldBlock: false,
      truncatedCount,
      reason: 'narrow_command_allowed',
      message: ''
    }
  }

  return {
    shouldBlock: true,
    truncatedCount,
    reason: 'terminal_truncation_loop_blocked',
    message: useEnglish
      ? `This run already had ${truncatedCount} truncated terminal dump(s). Do NOT re-run wide SELECT/SHOW/information_schema dumps or one-table-at-a-time retries to reconstruct truncated data. Synthesize the schema/answer from the evidence already returned (and the PTY UI if the user can see it). If more detail is essential, run ONE narrow query with LIMIT/WHERE or DESCRIBE a single table — then answer.`
      : `Run ini sudah punya ${truncatedCount} hasil terminal yang ter-truncate. JANGAN ulangi dump SELECT/SHOW/information_schema lebar atau retry per-tabel untuk merekonstruksi data terpotong. Susun jawaban dari evidence yang sudah ada. Jika detail masih kurang, jalankan SATU query sempit dengan LIMIT/WHERE atau DESCRIBE satu tabel — lalu jawab.`
  }
}
