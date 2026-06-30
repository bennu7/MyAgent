import { maskSecrets } from '../../terminal/terminal-manager'

export const ANSI_ESCAPE_PATTERN =
  /[\u001b\u009b](?:\[[0-9;?]*[ -/]*[@-~]|\([A-Za-z0-9]|\)[A-Za-z0-9])/g
export const ZSH_AUTOCOMPLETE_NOISE = /^(?:\(%?\)|%|>\s*$|\(\)\s*$|cmdand\s+cmdand\s+cmdand)/
/**
 * Matches interactive REPL/CLI prompts so terminal_exec can return control once
 * the prompt reappears. Includes Python's `...` continuation prompt so that
 * multi-line statements (for/if/def/class/with) do not cause the handler to
 * wait until timeout while the REPL is still accepting body lines.
 */
export const INTERACTIVE_PROMPT_REGEX =
  /(?:mysql|mariadb)(?:\s+\[[^\]]+\])?>\s*$|(?:mysql|mariadb)\s+->\s*$|[\w.-]+(?:=>|=\#)\s*$|sqlite\d*>\s*$|>>>\s*$|^\s*>\s*$|\.\.\.\s*$/i
export const SYSTEM_SHELL_PROMPT_REGEX =
  /[%$#❯➜→▶\u276f\u279c\u2192\u25b6]\s*(?:\u001b\[[0-9;]*[a-zA-Z])*\s*$/iu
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
    .map((line) => line.replace(ANSI_ESCAPE_PATTERN, '').replace(/\r/g, '').trimEnd())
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

export interface CommandLimits {
  timeoutMs: number
  idleTimeoutMs: number
}

export type CommandCategory = 'slow' | 'fast' | 'medium'

/**
 * Command prefixes that imply a long-running, network-bound, or package
 * installation operation. Matched against the first token of each segment so
 * substring false positives (e.g. `echo "install this"`) cannot trigger SLOW.
 */
const SLOW_COMMAND_PREFIXES: RegExp[] = [
  /^npm\s+(?:install|i|ci|update|upgrade|reinstall|fund|audit(?:\s+fix)?)\b/,
  /^pnpm\s+(?:install|add|update|upgrade|rebuild|fetch)\b/,
  /^yarn\s+(?:install|add|upgrade|fund)\b/,
  /^bun\s+(?:install|add|update|upgrade)\b/,
  /^pip3?\s+install\b/,
  /^pipx\s+install\b/,
  /^uv\s+(?:pip\s+install|install|sync|lock|fetch)\b/,
  /^poetry\s+(?:install|add|update)\b/,
  /^gem\s+install\b/,
  /^bundle\s+install\b/,
  /^composer\s+(?:install|update|require)\b/,
  /^cargo\s+install\b/,
  /^go\s+(?:install|get|mod\s+(?:download|tidy|vendor))\b/,
  /^apt(?:-get)?\s+(?:install|update|upgrade|dist-upgrade)\b/,
  /^brew\s+(?:install|update|upgrade|reinstall)\b/,
  /^yum\s+(?:install|update|upgrade)\b/,
  /^dnf\s+(?:install|update|upgrade)\b/,
  /^pacman\s+-S\b/,
  /^dotnet\s+(?:restore|tool\s+install)\b/,
  /^mvn\s+(?:install|clean\s+install|dependency:resolve)\b/,
  /^git\s+clone\b/,
  /^git\s+fetch\b/,
  /^git\s+pull\b/,
  /^git\s+push\b/,
  /^git\s+submodule\s+(?:update|init)\b/,
  /^wget\b/,
  /^docker\s+(?:build|pull|compose\s+(?:build|pull))\b/,
  /^docker-compose\s+(?:build|pull)\b/
]

/**
 * Command prefixes that are reliably quick: read-only queries, cheap filesystem
 * ops, and text utilities. Used only after confirming no SLOW segment exists.
 */
const FAST_COMMAND_PREFIXES: RegExp[] = [
  /^ls\b/,
  /^ll\b/,
  /^la\b/,
  /^pwd\b/,
  /^cd\b/,
  /^tree\b/,
  /^stat\b/,
  /^file\b/,
  /^du\b/,
  /^df\b/,
  /^cat\b/,
  /^head\b/,
  /^tail\b/,
  /^less\b/,
  /^more\b/,
  /^mkdir\b/,
  /^touch\b/,
  /^ln\b/,
  /^cp\b/,
  /^mv\b/,
  /^rm\b/,
  /^chmod\b/,
  /^chown\b/,
  /^rmdir\b/,
  /^echo\b/,
  /^printf\b/,
  /^export\b/,
  /^unset\b/,
  /^env\b/,
  /^printenv\b/,
  /^which\b/,
  /^whereis\b/,
  /^type\b/,
  /^command\b/,
  /^grep\b/,
  /^egrep\b/,
  /^fgrep\b/,
  /^rg\b/,
  /^ag\b/,
  /^ack\b/,
  /^find\b/,
  /^fd\b/,
  /^locate\b/,
  /^wc\b/,
  /^sort\b/,
  /^uniq\b/,
  /^cut\b/,
  /^tr\b/,
  /^awk\b/,
  /^sed\b/,
  /^tee\b/,
  /^git\s+status\b/,
  /^git\s+diff\b/,
  /^git\s+branch\b/,
  /^git\s+log\b/,
  /^git\s+show\b/,
  /^git\s+stash\s+list\b/,
  /^git\s+remote\b/,
  /^git\s+rev-parse\b/,
  /^git\s+config\b/,
  /^git\s+blame\b/,
  /^git\s+shortlog\b/,
  /^git\s+describe\b/,
  /^git\s+tag\b/,
  /^git\s+ls-files\b/,
  /^git\s+symbolic-ref\b/,
  /^clear\b/,
  /^history\b/,
  /^date\b/,
  /^whoami\b/,
  /^hostname\b/,
  /^uname\b/,
  /^test\b/,
  /^\[\s*\[/,
  /^true\b/,
  /^false\b/,
  /^basename\b/,
  /^dirname\b/,
  /^realpath\b/,
  /^readlink\b/,
  /^seq\b/,
  /^yes\b/
]

/**
 * Strips one level of subshell parentheses and splits on `&&` / `||` so each
 * segment can be classified independently. Leading `cd` segments are skipped
 * when picking the effective command because they are navigation-only.
 */
function splitCommandSegments(command: string): string[] {
  let rest = command.trim().toLowerCase()
  if (rest.startsWith('(') && rest.endsWith(')')) {
    rest = rest.slice(1, -1).trim()
  }
  return rest
    .split(/\s*(?:&&|\|\|)\s*/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
}

/**
 * Classifies a command into a timeout category. Every chain segment is
 * inspected so a fast prefix cannot mask a slow tail (`ls && npm install` is
 * SLOW). `userTimeoutMs` overrides only the hard cap; idle stays per-category.
 */
export function classifyCommand(command: string): CommandCategory {
  const segments = splitCommandSegments(command)
  if (segments.length === 0) return 'medium'

  if (segments.some((segment) => SLOW_COMMAND_PREFIXES.some((re) => re.test(segment)))) {
    return 'slow'
  }

  const firstReal = segments.find((segment) => !/^cd\b/.test(segment)) ?? segments[0]
  if (FAST_COMMAND_PREFIXES.some((re) => re.test(firstReal))) {
    return 'fast'
  }
  return 'medium'
}

export function getCommandLimits(command: string, userTimeoutMs?: number): CommandLimits {
  switch (classifyCommand(command)) {
    case 'slow':
      return {
        timeoutMs: userTimeoutMs ?? 300000, // 5 minutes
        idleTimeoutMs: 45000 // 45 seconds idle
      }
    case 'fast':
      return {
        timeoutMs: userTimeoutMs ?? 10000, // 10 seconds
        idleTimeoutMs: 5000 // 5 seconds idle
      }
    case 'medium':
    default:
      return {
        timeoutMs: userTimeoutMs ?? 60000, // 60 seconds
        idleTimeoutMs: 45000 // 45 seconds idle (raised from 30s for cold builds)
      }
  }
}
