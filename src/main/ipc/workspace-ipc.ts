import { ipcMain } from 'electron'
import { access, realpath, readFile, readdir } from 'fs/promises'
import { join, resolve, dirname, relative } from 'path'
import { rankProjectFilesBySize } from '../tools/project-file-ranker'
import {
  listDetectedExternalEditors,
  openFileWithExternalEditor,
  openFileWithSystemDefault,
  resolveDefaultExternalEditorId,
  resolveExternalEditorForOpen
} from './external-editors'

async function resolveSafePath(inputPath: string, projectRoot: string): Promise<string> {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)

  let current = resolved
  while (current && current !== '/') {
    try {
      await access(current)
      break
    } catch {
      current = dirname(current)
    }
  }

  if (!current || current === '/') {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  const realCurrent = await realpath(current)
  const realProjectRoot = await realpath(projectRoot)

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
export async function parseGitignore(projectPath: string): Promise<GitignoreRule[]> {
  const gitignorePath = join(projectPath, '.gitignore')

  let content: string
  try {
    await access(gitignorePath)
    content = await readFile(gitignorePath, 'utf8')
  } catch {
    return []
  }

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

interface OpenWorkspaceFileInput {
  projectPath: string
  relativePath: string
  line?: number
  editorId?: string
}

interface OpenWorkspaceFileResult {
  success: boolean
  method?: string
  editorId?: string
  error?: string
}

/**
 * Opens a project file in a detected external editor, optionally at a line.
 *
 * Uses `cli -r -g file:line projectRoot` when supported so the file opens
 * inside the project workspace. Silently falls back when the requested editor
 * is no longer on PATH.
 */
async function openWorkspaceFileInEditor({
  projectPath,
  relativePath,
  line,
  editorId
}: OpenWorkspaceFileInput): Promise<OpenWorkspaceFileResult> {
  const absolutePath = await resolveSafePath(relativePath, projectPath)
  const detectedEditors = await listDetectedExternalEditors()
  const editor = resolveExternalEditorForOpen({ editors: detectedEditors, editorId })

  if (editor) {
    const result = await openFileWithExternalEditor({
      editor,
      projectPath,
      absolutePath,
      line
    })

    return result.success ? { ...result, editorId: editor.id } : result
  }

  return openFileWithSystemDefault(absolutePath)
}

export function registerWorkspaceIpcHandlers(): void {
  ipcMain.handle('workspace:list-editors', async () => {
    try {
      const editors = await listDetectedExternalEditors()
      return {
        success: true,
        editors,
        defaultEditorId: resolveDefaultExternalEditorId(editors)
      }
    } catch (err: unknown) {
      console.error('Error in workspace:list-editors IPC:', err)
      return {
        success: false,
        editors: [],
        defaultEditorId: null,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('workspace:open-file', async (_, params: OpenWorkspaceFileInput) => {
    try {
      if (!params?.projectPath) {
        throw new Error('projectPath is required')
      }
      if (!params?.relativePath) {
        throw new Error('relativePath is required')
      }

      return await openWorkspaceFileInEditor(params)
    } catch (err: unknown) {
      console.error('Error in workspace:open-file IPC:', err)
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('workspace:list-files', async (_, { projectPath, maxDepth = 5, limit = 5000 }) => {
    try {
      if (!projectPath) {
        throw new Error('projectPath is required')
      }

      const safeRoot = await resolveSafePath(projectPath, projectPath)
      const items: Array<{ name: string; relativePath: string; type: 'file' | 'directory' }> = []
      const gitignoreRules = await parseGitignore(safeRoot)

      async function walk(dir: string, depth: number): Promise<void> {
        if (depth > maxDepth || items.length >= limit) return

        let entries: any[]
        try {
          entries = await readdir(dir, { withFileTypes: true })
        } catch {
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
            await walk(fullPath, depth + 1)
          } else if (entry.isFile()) {
            if (IGNORED_FILES.has(name)) continue
            items.push({ name, relativePath: relPath, type: 'file' })
          }
        }
      }

      await walk(safeRoot, 1)
      return { success: true, items }
    } catch (err: unknown) {
      console.error('Error in workspace:list-files IPC:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('workspace:rank-files', async (_, params) => {
    try {
      if (!params?.projectPath) {
        throw new Error('projectPath is required')
      }

      const result = rankProjectFilesBySize({
        projectRoot: params.projectPath,
        directory: params.directory,
        minLines: params.minLines,
        topN: params.topN,
        excludeTests: params.excludeTests,
        includeBytes: params.includeBytes,
        extensions: params.extensions
      })

      return { success: true, ...result }
    } catch (err: unknown) {
      console.error('Error in workspace:rank-files IPC:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
