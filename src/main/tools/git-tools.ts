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
    description:
      'View uncommitted changes in the working directory. Use this to verify, review, or check what has changed in a file or the whole project — e.g. "periksa git diff", "apakah perubahan sudah sesuai", "cek diff file ini". Prefer this over terminal_exec for any git diff operation.',
    parameters: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          description:
            'Optional: path to a specific file to diff. If omitted, shows all uncommitted changes.'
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
  },
  {
    name: 'gitAdd',
    description:
      'Stage files for commit. Use this instead of terminal_exec for all git add operations. Accepts one or more file paths relative to project root.',
    parameters: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of file paths to stage. Use "." to stage all changes.'
        }
      },
      required: ['files']
    }
  },
  {
    name: 'gitCommit',
    description:
      'Commit staged changes with a message. Use this instead of terminal_exec for all git commit operations. IMPORTANT: Use --no-verify to skip hooks (Co-authored-by trailers, etc). The commit message MUST end with: Co-authored-by: CommandCodeBot <noreply@commandcode.ai>',
    parameters: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'Commit message following conventional commits format.'
        }
      },
      required: ['message']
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

async function handleGitAdd(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const files = Array.isArray(args.files) ? args.files.map(String) : [String(args.files ?? '.')]
  if (files.length === 0) return { error: 'Parameter "files" is required' }

  try {
    const { stdout, stderr } = await execFileAsync('git', ['add', '--', ...files], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const output = stdout.trim() || stderr.trim() || 'Files staged successfully'
    return { success: true, output, files }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { success: false, error: message }
  }
}

async function handleGitCommit(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const message = String(args.message ?? '').trim()
  if (!message) return { error: 'Parameter "message" is required' }

  try {
    const { stdout, stderr } = await execFileAsync(
      'git',
      ['commit', '--no-verify', '-m', message],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      }
    )
    const output = stdout.trim() || stderr.trim() || 'Commit created'
    return { success: true, output }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { success: false, error: message }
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
      case 'gitAdd':
        toolRegistry.register(tool, handleGitAdd)
        break
      case 'gitCommit':
        toolRegistry.register(tool, handleGitCommit)
        break
    }
  })
}
