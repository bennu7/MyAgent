import { execFile } from 'child_process'
import { promisify } from 'util'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

const execFileAsync = promisify(execFile)

const GIT_TOOLS: ToolDefinition[] = [
  {
    name: 'gitStatus',
    description: 'View git repository status. Shows modified, staged, and untracked files.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'gitLog',
    description:
      'View repository commit history. Shows recent commits with their messages and authors.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Number of commits to show. Default: 10'
        }
      }
    }
  },
  {
    name: 'gitDiff',
    description: 'View uncommitted changes. Shows diff from the working directory.',
    parameters: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          description: 'Optional: view diff for a specific file only.'
        }
      }
    }
  },
  {
    name: 'gitBranch',
    description: 'View list of branches and the active branch in the repository.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'gitRemote',
    description: 'View remote repository information (origin, upstream, etc).',
    parameters: {
      type: 'object',
      properties: {}
    }
  }
]

async function handleGitStatus(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const { stdout } = await execFileAsync('git', ['status', '--porcelain'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const lines = stdout.trim().split('\n').filter(Boolean)
    return { status: lines, count: lines.length }
  } catch (err) {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitLog(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const limit = Number(args.limit ?? 10)
    const { stdout } = await execFileAsync(
      'git',
      ['log', '--oneline', `-${limit}`, '--format=%h | %an | %ar | %s'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      }
    )
    const commits = stdout.trim().split('\n').filter(Boolean)
    return { commits, count: commits.length }
  } catch (err) {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitDiff(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const file = args.file ? String(args.file) : undefined
    const execArgs = ['diff']
    if (file) {
      execArgs.push('--', file)
    }
    const { stdout } = await execFileAsync('git', execArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 5 * 1024 * 1024
    })
    return { diff: stdout.toString() || 'No changes' }
  } catch (err) {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitBranch(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const { stdout } = await execFileAsync('git', ['branch', '-a'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const branches = stdout.trim().split('\n').filter(Boolean)
    return { branches, count: branches.length }
  } catch (err) {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitRemote(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const { stdout } = await execFileAsync('git', ['remote', '-v'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const remotes = stdout.trim().split('\n').filter(Boolean)
    return { remotes, count: remotes.length }
  } catch (err) {
    return { error: 'Git repository not found or git is not installed' }
  }
}

export function registerGitTools(): void {
  GIT_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'gitStatus':
        toolRegistry.register(tool, handleGitStatus)
        break
      case 'gitLog':
        toolRegistry.register(tool, handleGitLog)
        break
      case 'gitDiff':
        toolRegistry.register(tool, handleGitDiff)
        break
      case 'gitBranch':
        toolRegistry.register(tool, handleGitBranch)
        break
      case 'gitRemote':
        toolRegistry.register(tool, handleGitRemote)
        break
    }
  })
}
