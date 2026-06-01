/**
 * Utility to classify shell commands into risk levels.
 */

export type RiskLevel = 'safe' | 'caution' | 'destructive'

const DESTRUCTIVE_KEYWORDS = [
  'rm -rf',
  'rm -r',
  'rmdir',
  'git push -f',
  'git push --force',
  'drop database',
  'drop table',
  'truncate table',
  'mkfs',
  'dd if=',
  'shutdown',
  'reboot'
]

const CAUTION_KEYWORDS = [
  'install',
  'add',
  'remove',
  'uninstall',
  'update',
  'upgrade',
  'git checkout',
  'git reset',
  'git clean',
  'git pull',
  'git fetch',
  'git merge',
  'chmod',
  'chown',
  'kill',
  'pkill'
]

const SAFE_COMMANDS = [
  'pwd',
  'ls',
  'git status',
  'git diff',
  'git log',
  'git branch',
  'git remote',
  'bun test',
  'npm test',
  'yarn test',
  'echo',
  'cat',
  'head',
  'tail',
  'grep',
  'find',
  'file',
  'which',
  'whoami'
]

/**
 * Classifies a command string into a risk level.
 */
export function classifyCommand(commandLine: string): RiskLevel {
  const normalized = commandLine.trim().toLowerCase()
  if (!normalized) {
    return 'safe'
  }

  // 1. Check for destructive keywords/substrings anywhere in the command line
  for (const kw of DESTRUCTIVE_KEYWORDS) {
    if (normalized.includes(kw)) {
      return 'destructive'
    }
  }

  // 2. Split by common shell operators to analyze subcommands
  const parts = normalized.split(/[&|;]/)
  let highestRisk: RiskLevel = 'safe'

  for (const part of parts) {
    const trimmedPart = part.trim()
    if (!trimmedPart) continue

    // If it is in safe commands list, check next
    const isExplicitSafe = SAFE_COMMANDS.some(
      (sc) => trimmedPart === sc || trimmedPart.startsWith(sc + ' ')
    )
    if (isExplicitSafe) {
      continue
    }

    // Check for caution keywords
    const isCaution = CAUTION_KEYWORDS.some((ck) => trimmedPart.includes(ck))
    if (isCaution) {
      highestRisk = 'caution'
      continue
    }

    // Any command that isn't explicitly classified as safe, we default to caution
    // (such as running arbitrary scripts, binary executables, node scripts, etc.)
    if (highestRisk !== 'caution') {
      highestRisk = 'caution'
    }
  }

  return highestRisk
}
