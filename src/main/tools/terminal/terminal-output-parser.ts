import { maskSecrets } from '../../terminal/terminal-manager'

export const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export const ZSH_AUTOCOMPLETE_NOISE = /^(?:\(%?\)|%|>\s*$|\(\)\s*$|cmdand\s+cmdand\s+cmdand)/
export const INTERACTIVE_PROMPT_REGEX =
  /(?:mysql|mariadb)(?:\s+\[[^\]]+\])?>\s*$|(?:mysql|mariadb)\s+->\s*$|[\w.-]+(?:=>|=\#)\s*$|sqlite\d*>\s*$|>>>\s*$|^\s*>\s*$/i
export const SYSTEM_SHELL_PROMPT_REGEX = /[%$#❯➜→▶]\s*$|[\w.-]+(?:>\s*$)|^\s*>\s*$/iu
export const MANUAL_INPUT_PROMPT_REGEX =
  /password(?:\s+for\s+[\w.-]+)?:\s*$|passphrase:\s*$|[?\[\((](?:y\/n|yes\/no)[\)\]?]\s*$/i

/**
 * Decodes backslash escape sequences in terminal command inputs.
 */
export function decodeCommandEscapes(cmd: string): string {
  return cmd
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\+u0003|\\+x03/gi, '\x03') // Ctrl+C robust against multi-backslash
    .replace(/\\+u0004|\\+x04/gi, '\x04') // Ctrl+D robust against multi-backslash
    .replace(/\\+u000d/g, '\r')
}

/**
 * Cleans ANSI escape sequences, carriage returns, autocomplete noise,
 * and sentinels from a list of terminal output lines.
 */
export function cleanTerminalOutputLines(lines: string[]): string[] {
  return lines
    .map((line) => line.replace(ANSI_ESCAPE_PATTERN, '').replace(/\r$/, '').trimEnd())
    .filter((line) => {
      const trimmed = line.trim()
      if (!trimmed) return false
      if (ZSH_AUTOCOMPLETE_NOISE.test(trimmed)) return false
      if (/^[\s%()]+\(\)\s*$/.test(trimmed)) return false
      if (trimmed.includes('__CMD_FINISHED_CODE_')) return false
      return true
    })
    .map((line) => line.replace(/__CMD_FINISHED_CODE_[a-z0-9]+__(_\d+)?/gi, '').trimEnd())
}

/**
 * Cleans terminal output text by splitting into lines, cleaning, and joining.
 */
export function cleanTerminalOutputText(text: string): string {
  return cleanTerminalOutputLines(text.split('\n')).join('\n')
}

/**
 * Evaluates the terminal output buffer to extract prompt info.
 */
export function getPromptInfo(buffer: string[]): {
  currentPrompt: string
  isInteractivePrompt: boolean
} {
  const currentCleanHistory = cleanTerminalOutputText(maskSecrets(buffer.join('')))
  const historyLines = currentCleanHistory.split('\n')
  const lastHistoryLine = (historyLines[historyLines.length - 1] || '').trim()
  return {
    currentPrompt: lastHistoryLine,
    isInteractivePrompt:
      INTERACTIVE_PROMPT_REGEX.test(lastHistoryLine) ||
      MANUAL_INPUT_PROMPT_REGEX.test(lastHistoryLine)
  }
}
