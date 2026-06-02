import { readFileSync, readdirSync, existsSync, statSync } from 'fs'
import { join, resolve, normalize } from 'path'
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
  }
]

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)
  const normalizedProject = normalize(projectRoot)

  if (resolved !== normalizedProject && !resolved.startsWith(normalizedProject + '/')) {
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
  const { execSync } = require('child_process')

  const pattern = String(args.pattern ?? '')
  if (!pattern) return { error: 'Parameter "pattern" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  const escapedPattern = pattern.replace(/'/g, "'\\''")

  const cmd = [
    'grep -r',
    '--exclude-dir=node_modules',
    '--exclude-dir=.git',
    '--exclude-dir=.workspace',
    '--exclude-dir=dist',
    '--exclude-dir=out',
    '--exclude-dir=build',
    '--exclude-dir=.next',
    '--exclude-dir=.nuxt',
    '--exclude-dir=coverage',
    '--exclude-dir=.pytest_cache',
    '--exclude-dir=__pycache__',
    '--exclude-dir=.venv',
    '--exclude-dir=venv',
    '--exclude-dir=.vscode',
    '--exclude-dir=.idea',
    `-l '${escapedPattern}'`,
    `"${safePath}"`,
    '2>/dev/null || true'
  ].join(' ')

  try {
    const output = execSync(cmd, {
      maxBuffer: 1024 * 1024,
      timeout: 5000
    })
      .toString()
      .trim()

    const files = output ? output.split('\n').filter(Boolean) : []
    return { files, pattern, count: files.length }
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
    }
  })
}
