import { maskSecrets } from '../../terminal/terminal-manager'

export const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export const ZSH_AUTOCOMPLETE_NOISE = /^(?:\(%?\)|%|>\s*$|\(\)\s*$|cmdand\s+cmdand\s+cmdand)/
export const INTERACTIVE_PROMPT_REGEX =
  /(?:mysql|mariadb)(?:\s+\[[^\]]+\])?>\s*$|(?:mysql|mariadb)\s+->\s*$|[\w.-]+(?:=>|=\#)\s*$|sqlite\d*>\s*$|>>>\s*$|^\s*>\s*$/i
export const SYSTEM_SHELL_PROMPT_REGEX = /[%$#❯➜→▶]\s*$|[\w.-]+(?:>\s*$)|^\s*>\s*$/iu
export const MANUAL_INPUT_PROMPT_REGEX =
  /password(?:\s+for\s+[\w.-]+)?:\s*$|passphrase:\s*$|[?\[\((](?:y\/n|yes\/no)[\)\]?]\s*$|\bok\s+to\s+proceed\?\s*\(?y(?:es)?\)?\s*$|\bproceed\?\s*\(?y(?:es)?\)?\s*$/i

export interface InferredTerminalFailure {
  failureKind: string
  error: string
}

/**
 * Prompt patterns specific to interactive database CLIs (mysql/mariadb/psql/sqlite).
 *
 * Narrower than INTERACTIVE_PROMPT_REGEX (which also matches generic REPL/shell
 * prompts) so the shell-vs-SQL mismatch guard only fires inside an actual DB CLI.
 */
export const DB_CLI_PROMPT_REGEX =
  /(?:mysql|mariadb)(?:\s+\[[^\]]+\])?>\s*$|(?:mysql|mariadb)\s+->\s*$|[\w.-]+=[>#]\s*$|sqlite\d*>\s*$/i

/**
 * Common OS/shell binaries that should never be sent into a database CLI.
 * Used by the smart terminal guard to detect a shell-vs-SQL mismatch.
 */
const SHELL_COMMAND_REGEX =
  /^\s*(?:sudo\s+|time\s+|env\s+)?(?:ls|ll|la|cat|cd|pwd|grep|egrep|fgrep|rg|ag|ack|find|fd|head|tail|less|more|cp|mv|rm|mkdir|rmdir|touch|ln|chmod|chown|tree|stat|file|du|df|echo|printf|export|unset|which|whereis|type|ps|top|htop|kill|killall|clear|history|man|git|npm|npx|pnpm|yarn|bun|node|deno|python3?|pip3?|ruby|gem|php|composer|go|cargo|rustc|java|javac|mvn|gradle|make|cmake|docker|docker-compose|podman|kubectl|helm|terraform|curl|wget|ssh|scp|sftp|rsync|tar|zip|unzip|gzip|gunzip|awk|sed|cut|sort|uniq|wc|xargs|tee|nano|vim|vi|nvim|emacs|code|open|brew|apt|apt-get|yum|dnf|pacman|systemctl|service|nginx|pm2|cd\.\.)\b/i

/**
 * SQL statement starters and DB-CLI meta-commands (mysql/psql backslash,
 * sqlite dot-commands). Used to confirm a command is legitimately meant for
 * the database CLI before the shell-mismatch guard blocks it.
 */
const SQL_STATEMENT_REGEX =
  /^\s*(?:select|insert|update|delete|replace|show|use|describe|desc|explain|create|drop|alter|truncate|grant|revoke|set|begin|start|commit|rollback|savepoint|with|values|call|pragma|analyze|vacuum|attach|detach|reindex|source|lock|unlock|flush|optimize|repair|check)\b/i

/**
 * Determines whether a command looks like an OS shell command rather than SQL.
 */
export function looksLikeShellCommand(command: string): boolean {
  return SHELL_COMMAND_REGEX.test(command)
}

/**
 * Determines whether a command looks like a SQL statement or DB-CLI meta-command
 * (backslash command like \q/\dt, or sqlite dot-command like .tables/.quit),
 * which is safe to send into an interactive database CLI.
 */
export function looksLikeSqlInput(command: string): boolean {
  const trimmed = command.trim()
  if (!trimmed) return false
  // Meta-commands: mysql/psql backslash (\q, \dt) or sqlite dot (.tables, .quit)
  if (/^[\\.]/.test(trimmed)) return true
  if (SQL_STATEMENT_REGEX.test(trimmed)) return true
  // A statement terminated by a semicolon is almost certainly SQL.
  if (trimmed.endsWith(';')) return true
  return false
}

/**
 * Infers command failure from well-known CLI output when a shell integration
 * sentinel is lost and the terminal reports a misleading zero exit code.
 */
export function inferTerminalFailureFromOutput(output: string): InferredTerminalFailure | null {
  const normalized = output.replace(/\s+/g, ' ').trim()
  if (!normalized) return null

  if (/contains files that could conflict/i.test(normalized)) {
    return {
      failureKind: 'scaffold_directory_conflict',
      error: 'Scaffold command failed because the target directory contains conflicting files.'
    }
  }

  if (/could not create a project called/i.test(normalized)) {
    return {
      failureKind: 'scaffold_invalid_project_name',
      error: 'Scaffold command failed because the project directory name is invalid.'
    }
  }

  if (
    /\bnpm\s+error\b|\berror:\s|command\s+not\s+found|no such file or directory/i.test(normalized)
  ) {
    return {
      failureKind: 'terminal_output_error',
      error: 'Terminal output contains an error even though the shell exit code was unavailable.'
    }
  }

  return null
}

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
