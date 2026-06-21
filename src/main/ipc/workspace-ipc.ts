import { ipcMain } from 'electron'
import { readdirSync, existsSync, realpathSync, readFileSync } from 'fs'
import { join, resolve, dirname, relative } from 'path'

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)

  let current = resolved
  while (current && current !== '/' && !existsSync(current)) {
    current = dirname(current)
  }

  if (!current || current === '/') {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  const realCurrent = realpathSync(current)
  const realProjectRoot = realpathSync(projectRoot)

  const relativeFromAncestor = resolved.slice(current.length)
  const finalRealPath = join(realCurrent, relativeFromAncestor)

  if (finalRealPath !== realProjectRoot && !finalRealPath.startsWith(realProjectRoot + '/')) {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  return resolved
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.cache',
  'bin',
  'obj',
  'vendor',
  '.output',
  'coverage',
  '.yarn'
])

const IGNORED_FILES = new Set([
  '.DS_Store',
  'thumbs.db',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock'
])

export interface GitignoreRule {
  isNegated: boolean
  dirOnly: boolean
  regex: RegExp
}

/**
 * Parses the .gitignore file at the project root and returns the list of rules.
 */
export function parseGitignore(projectPath: string): GitignoreRule[] {
  const gitignorePath = join(projectPath, '.gitignore')
  if (!existsSync(gitignorePath)) {
    return []
  }

  try {
    const content = readFileSync(gitignorePath, 'utf8')
    const lines = content.split(/\r?\n/)
    const rules: GitignoreRule[] = []

    for (const line of lines) {
      const trimmed = line.trim()
      // Skip empty lines and comments
      if (!trimmed || trimmed.startsWith('#')) {
        continue
      }

      let pattern = trimmed
      let isNegated = false

      if (pattern.startsWith('!')) {
        isNegated = true
        pattern = pattern.slice(1).trim()
      }

      // Handle escaped characters
      if (pattern.startsWith('\\!')) {
        pattern = pattern.slice(1)
      }
      if (pattern.startsWith('\\#')) {
        pattern = pattern.slice(1)
      }

      let dirOnly = false
      if (pattern.endsWith('/')) {
        dirOnly = true
        pattern = pattern.slice(0, -1)
      }

      let matchAtAnyLevel = true
      if (pattern.startsWith('/')) {
        matchAtAnyLevel = false
        pattern = pattern.slice(1)
      } else if (pattern.includes('/')) {
        matchAtAnyLevel = false
      }

      // Convert glob pattern to regular expression
      let regexStr = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')

      // Replace glob wildcards
      regexStr = regexStr
        .split('**')
        .map((part) =>
          part
            .split('*')
            .map((subPart) =>
              subPart
                .split('?')
                .map((p) => p)
                .join('[^/]')
            )
            .join('[^/]*')
        )
        .join('.*')

      let regex: RegExp
      if (matchAtAnyLevel) {
        regex = new RegExp(`(^|/)${regexStr}($|/)`)
      } else {
        regex = new RegExp(`^${regexStr}($|/)`)
      }

      rules.push({ isNegated, dirOnly, regex })
    }

    return rules
  } catch (err) {
    console.error('Error parsing .gitignore:', err)
    return []
  }
}

/**
 * Checks if a relative path is ignored based on the parsed gitignore rules.
 */
export function isIgnored(relPath: string, isDir: boolean, rules: GitignoreRule[]): boolean {
  let ignored = false
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) {
      continue
    }
    if (rule.regex.test(relPath)) {
      ignored = !rule.isNegated
    }
  }
  return ignored
}

export function registerWorkspaceIpcHandlers(): void {
  ipcMain.handle('workspace:list-files', async (_, { projectPath, maxDepth = 5, limit = 5000 }) => {
    try {
      if (!projectPath) {
        throw new Error('projectPath is required')
      }

      const safeRoot = resolveSafePath(projectPath, projectPath)
      const items: Array<{ name: string; relativePath: string; type: 'file' | 'directory' }> = []
      const gitignoreRules = parseGitignore(safeRoot)

      function walk(dir: string, depth: number) {
        if (depth > maxDepth || items.length >= limit) return

        let entries: any[]
        try {
          entries = readdirSync(dir, { withFileTypes: true })
        } catch (err) {
          // Ignore unreadable directories
          return
        }

        for (const entry of entries) {
          if (items.length >= limit) break

          const name = String(entry.name)

          // Skip dotfolders (directories starting with '.')
          if (entry.isDirectory() && name.startsWith('.')) {
            continue
          }

          const fullPath = join(dir, name)
          const relPath = relative(safeRoot, fullPath)

          // Respect .gitignore rules
          if (isIgnored(relPath, entry.isDirectory(), gitignoreRules)) {
            continue
          }

          if (entry.isDirectory()) {
            if (IGNORED_DIRS.has(name)) continue
            items.push({ name, relativePath: relPath, type: 'directory' })
            walk(fullPath, depth + 1)
          } else if (entry.isFile()) {
            if (IGNORED_FILES.has(name)) continue
            items.push({ name, relativePath: relPath, type: 'file' })
          }
        }
      }

      walk(safeRoot, 1)
      return { success: true, items }
    } catch (err: unknown) {
      console.error('Error in workspace:list-files IPC:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
