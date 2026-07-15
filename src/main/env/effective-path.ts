import { execFile } from 'child_process'
import { promisify } from 'util'
import * as os from 'os'
import { join } from 'path'

const execFileAsync = promisify(execFile)

let cachedEffectivePath: string | null = null

/**
 * Builds a fallback PATH for subprocesses when the login shell PATH is unavailable.
 *
 * Packaged macOS Electron apps launched from Finder inherit a minimal PATH that
 * omits Homebrew, user-local bins, and IDE shell-command install locations.
 */
export function buildAugmentedPath({
  basePath = process.env.PATH,
  homeDir = process.env.HOME || os.homedir()
}: {
  basePath?: string
  homeDir?: string
} = {}): string {
  const fallbackBase =
    basePath || (process.platform === 'darwin' ? '/usr/bin:/bin:/usr/sbin:/sbin' : '')

  if (process.platform === 'darwin') {
    const prefixes = [
      '/opt/homebrew/bin',
      '/usr/local/bin',
      join(homeDir, '.local/bin'),
      join(homeDir, 'Library/Application Support/JetBrains/Toolbox/scripts'),
      '/Applications/Visual Studio Code.app/Contents/Resources/app/bin',
      '/Applications/Cursor.app/Contents/Resources/app/bin'
    ]
    return [...prefixes, fallbackBase].join(':')
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA
    const prefixes = localAppData
      ? [
          join(localAppData, 'Programs', 'Microsoft VS Code', 'bin'),
          join(localAppData, 'Programs', 'cursor', 'resources', 'app', 'bin')
        ]
      : []
    return [...prefixes, fallbackBase].filter(Boolean).join(';')
  }

  return fallbackBase
}

/**
 * Resolves a PATH suitable for spawning child processes in packaged Electron apps.
 *
 * Dev mode inherits the terminal PATH, but production GUI launches do not. Editor
 * CLI detection (`which code`) and open-in-editor commands depend on this.
 */
export async function resolveEffectivePath(): Promise<string> {
  if (cachedEffectivePath) {
    return cachedEffectivePath
  }

  if (process.platform === 'darwin') {
    const shell = process.env.SHELL || '/bin/zsh'
    try {
      const { stdout } = await execFileAsync(shell, ['-l', '-c', 'printf %s "$PATH"'], {
        timeout: 5_000
      })
      const loginPath = stdout.trim()
      if (loginPath) {
        cachedEffectivePath = loginPath
        return loginPath
      }
    } catch {
      // Fall through to static augmentation.
    }
  }

  cachedEffectivePath = buildAugmentedPath()
  return cachedEffectivePath
}

export function clearEffectivePathCache(): void {
  cachedEffectivePath = null
}
