import {
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  statSync,
  realpathSync,
  mkdirSync
} from 'fs'
import { join, resolve, dirname } from 'path'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

const FILESYSTEM_TOOLS: ToolDefinition[] = [
  {
    name: 'readFile',
    description:
      'Read the contents of a file from the project. Use this to view source code, configurations, or any text files.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'listFiles',
    description:
      'List files and folders within a directory. Use this to explore the project structure.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Path to the directory. Can be absolute or relative to the project root.'
        }
      },
      required: ['directory']
    }
  },
  {
    name: 'searchCode',
    description:
      'Search for text or regex pattern across all files in the project. Useful for finding functions, variables, or specific patterns in code, configs, docs, etc.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Text or regex pattern to search for.'
        },
        directory: {
          type: 'string',
          description: 'Optional: directory to search in. Default: project root.'
        }
      },
      required: ['pattern']
    }
  },
  {
    name: 'createFile',
    description: 'Create a new file with specified content in the project directory.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the new file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'Initial text content of the file.'
        }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'editFile',
    description: 'Edit or overwrite the contents of an existing file in the project directory.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the existing file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'The new full content to write to the file.'
        }
      },
      required: ['path', 'content']
    }
  }
]

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)

  // To handle symlinks, find the closest existing ancestor path
  let current = resolved
  while (current && current !== '/' && !existsSync(current)) {
    current = dirname(current)
  }

  if (!current || current === '/') {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  const realCurrent = realpathSync(current)
  const realProjectRoot = realpathSync(projectRoot)

  // Reconstruct the resolved path with the real path of the existing ancestor
  const relativeFromAncestor = resolved.slice(current.length)
  const finalRealPath = join(realCurrent, relativeFromAncestor)

  if (finalRealPath !== realProjectRoot && !finalRealPath.startsWith(realProjectRoot + '/')) {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  return resolved
}

function handleReadFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const safePath = resolveSafePath(filePath, projectRoot)
  if (!existsSync(safePath)) return { error: `File not found: ${safePath}` }

  const stat = statSync(safePath)
  if (stat.isDirectory()) {
    return { error: `'${safePath}' is a directory, not a file. Use listFiles instead.` }
  }

  const MAX_SIZE = 100 * 1024
  if (stat.size > MAX_SIZE) {
    return {
      error: `File too large (${Math.round(stat.size / 1024)} KB). Maximum limit is 100 KB.`
    }
  }

  return { content: readFileSync(safePath, 'utf-8'), path: safePath }
}

function handleListFiles(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  if (!existsSync(safePath)) return { error: `Directory not found: ${safePath}` }

  const stat = statSync(safePath)
  if (!stat.isDirectory()) {
    return { error: `'${safePath}' is a file, not a directory. Use readFile instead.` }
  }

  const entries = readdirSync(safePath, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') || e.name === '.workspace')
    .map((e) => ({
      name: e.name,
      type: e.isDirectory() ? 'directory' : 'file',
      path: join(safePath, e.name)
    }))

  return { entries, directory: safePath, count: entries.length }
}

function handleSearchCode(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const pattern = String(args.pattern ?? '')
  if (!pattern) return { error: 'Parameter "pattern" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  // Compile pattern to RegExp. If invalid, escape regex chars and treat as literal.
  let regex: RegExp
  try {
    regex = new RegExp(pattern)
  } catch {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    regex = new RegExp(escaped)
  }

  const files: string[] = []

  function searchRecursive(currentDir: string): void {
    const entries = readdirSync(currentDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.workspace') continue

      const fullPath = join(currentDir, entry.name)

      if (entry.isDirectory()) {
        if (
          [
            'node_modules',
            '.git',
            '.workspace',
            'dist',
            'out',
            'build',
            '.next',
            '.nuxt',
            'coverage',
            '.pytest_cache',
            '__pycache__',
            '.venv',
            'venv',
            '.vscode',
            '.idea'
          ].includes(entry.name)
        ) {
          continue
        }
        searchRecursive(fullPath)
      } else if (entry.isFile()) {
        try {
          const stat = statSync(fullPath)
          if (stat.size > 2 * 1024 * 1024) continue // Skip files > 2MB

          const content = readFileSync(fullPath, 'utf-8')
          if (regex.test(content)) {
            files.push(fullPath)
          }
        } catch {
          // Skip binary or unreadable files
        }
      }
    }
  }

  try {
    searchRecursive(safePath)
    return { files, pattern, count: files.length }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleCreateFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const content = String(args.content ?? '')

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (existsSync(safePath)) {
      return { error: `File already exists at: ${filePath}. Use editFile to modify it.` }
    }

    mkdirSync(dirname(safePath), { recursive: true })
    writeFileSync(safePath, content, 'utf-8')

    return { success: true, path: safePath, message: `File created successfully at ${filePath}` }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleEditFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const content = String(args.content ?? '')

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (!existsSync(safePath)) {
      return { error: `File not found: ${filePath}. Use createFile to create it.` }
    }

    const stat = statSync(safePath)
    if (stat.isDirectory()) {
      return { error: `'${filePath}' is a directory, cannot edit it.` }
    }

    writeFileSync(safePath, content, 'utf-8')

    return { success: true, path: safePath, message: `File updated successfully at ${filePath}` }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerFilesystemTools(): void {
  FILESYSTEM_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'readFile':
        toolRegistry.register(tool, handleReadFile)
        break
      case 'listFiles':
        toolRegistry.register(tool, handleListFiles)
        break
      case 'searchCode':
        toolRegistry.register(tool, handleSearchCode)
        break
      case 'createFile':
        toolRegistry.register(tool, handleCreateFile)
        break
      case 'editFile':
        toolRegistry.register(tool, handleEditFile)
        break
    }
  })
}
