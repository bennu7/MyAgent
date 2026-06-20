import { execFile } from 'child_process'
import { promisify } from 'util'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

const execFileAsync = promisify(execFile)

const GIT_STATUS_BUFFER_BYTES = 1024 * 1024
const GIT_DIFF_BUFFER_BYTES = 5 * 1024 * 1024
const GIT_OUTPUT_TRUNCATE_BYTES = 50_000

type GitDiffScope = 'unstaged' | 'staged' | 'head'
type GitDiffFormat = 'patch' | 'stat' | 'name-status'
type GitComparisonMode = 'direct' | 'merge-base'
type GitShowFormat = 'patch' | 'stat' | 'name-status'

interface NormalizeGitPathInput {
  file?: unknown
  paths?: unknown
}

interface BuildGitDiffArgsInput {
  scope: GitDiffScope
  format: GitDiffFormat
  paths: string[]
}

interface BuildGitCompareArgsInput {
  base: string
  target: string
  format: GitDiffFormat
  comparisonMode: GitComparisonMode
  paths: string[]
}

interface TruncateGitOutputInput {
  output: string
  outputKey: string
  format: GitDiffFormat | GitShowFormat
  emptyMessage: string
  metadata: Record<string, unknown>
}

const GIT_TOOLS: ToolDefinition[] = [
  {
    name: 'gitStatus',
    description:
      'View git repository status. Shows modified, staged, and untracked files. Accepts optional path filters to keep the result scoped to the relevant directory or file.',
    parameters: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional array of files or directories relative to project root. Use this to scope status to a subdirectory such as src/main/agent.'
        }
      }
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
      'View repository changes using scoped native git diff modes. Supports unstaged-only, staged-only, or full HEAD comparison, plus patch/stat/name-status output. Prefer this over terminal_exec for any git diff operation.',
    parameters: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          description:
            'Backward-compatible optional single file or directory path to diff. Use paths for multiple targets.'
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional array of files or directories relative to project root. Use this to narrow the diff scope.'
        },
        scope: {
          type: 'string',
          enum: ['unstaged', 'staged', 'head'],
          description:
            'Diff scope: unstaged = working tree only, staged = index only, head = everything relative to HEAD including staged and unstaged changes.'
        },
        format: {
          type: 'string',
          enum: ['patch', 'stat', 'name-status'],
          description:
            'Output format: patch for full hunks, stat for summary counts, name-status for changed files and statuses.'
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
    name: 'gitShow',
    description:
      'Inspect a specific commit, tag, or revision using native git show. Supports patch/stat/name-status output and optional path scoping for historical review.',
    parameters: {
      type: 'object',
      properties: {
        ref: {
          type: 'string',
          description:
            'Git ref to inspect, such as HEAD, HEAD~1, a commit SHA, branch name, or tag. Defaults to HEAD.'
        },
        file: {
          type: 'string',
          description:
            'Optional single file or directory path to scope the historical output. Use paths for multiple targets.'
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional array of files or directories relative to project root. Use this to narrow the historical patch.'
        },
        format: {
          type: 'string',
          enum: ['patch', 'stat', 'name-status'],
          description:
            'Output format: patch for full hunks, stat for summary counts, name-status for changed file statuses.'
        }
      }
    }
  },
  {
    name: 'gitCompare',
    description:
      'Compare two refs or revisions natively without terminal_exec. Use this for refactor verification, baseline-vs-current checks, or arbitrary ref-to-ref comparisons with optional path scoping.',
    parameters: {
      type: 'object',
      properties: {
        base: {
          type: 'string',
          description: 'Required base ref, such as HEAD~1, main, a branch name, or a commit SHA.'
        },
        target: {
          type: 'string',
          description: 'Optional target ref. Defaults to HEAD.'
        },
        file: {
          type: 'string',
          description:
            'Optional single file or directory path to compare. Use paths for multiple targets.'
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional array of files or directories relative to project root. Use this to keep comparison output focused.'
        },
        format: {
          type: 'string',
          enum: ['patch', 'stat', 'name-status'],
          description:
            'Output format: patch for full hunks, stat for summary counts, name-status for changed file statuses.'
        },
        comparisonMode: {
          type: 'string',
          enum: ['direct', 'merge-base'],
          description:
            'direct compares base to target as-is. merge-base compares the merge-base(base, target) against target, which is useful for branch review.'
        }
      },
      required: ['base']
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

function getProjectRoot(context: Record<string, unknown>): string | null {
  const projectRoot = String(context.projectRoot ?? '')
  return projectRoot || null
}

function normalizeGitPaths({ file, paths }: NormalizeGitPathInput): string[] {
  const rawValues = [
    typeof file === 'string' ? file : null,
    ...(Array.isArray(paths) ? paths.map((value) => String(value)) : [])
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)

  return [...new Set(rawValues.map((value) => value.trim()))]
}

function buildGitDiffArgs({ scope, format, paths }: BuildGitDiffArgsInput): string[] {
  const args = ['diff']

  if (scope === 'staged') {
    args.push('--cached')
  } else if (scope === 'head') {
    args.push('HEAD')
  }

  if (format === 'stat') {
    args.push('--stat')
  } else if (format === 'name-status') {
    args.push('--name-status')
  }

  if (paths.length > 0) {
    args.push('--', ...paths)
  }

  return args
}

function buildGitCompareArgs({
  base,
  target,
  format,
  comparisonMode,
  paths
}: BuildGitCompareArgsInput): string[] {
  const args = ['diff']

  if (comparisonMode === 'merge-base') {
    args.push(`${base}...${target}`)
  } else {
    args.push(base, target)
  }

  if (format === 'stat') {
    args.push('--stat')
  } else if (format === 'name-status') {
    args.push('--name-status')
  }

  if (paths.length > 0) {
    args.push('--', ...paths)
  }

  return args
}

function normalizeGitRefValue(value: unknown, fallback?: string): string | null {
  if (value == null || String(value).trim().length === 0) {
    return fallback ?? null
  }

  const ref = String(value).trim()
  if (ref.startsWith('-')) {
    return null
  }

  return ref
}

function truncateGitOutput({
  output,
  outputKey,
  format,
  emptyMessage,
  metadata
}: TruncateGitOutputInput): Record<string, unknown> {
  const truncatedLabel =
    outputKey === 'show' ? '[truncated large git show output]' : '[truncated large git diff output]'
  const outputBytes = Buffer.byteLength(output, 'utf8')
  const trimmed = output.trim()
  if (!trimmed) {
    return {
      [outputKey]: emptyMessage,
      format,
      ...metadata
    }
  }

  if (format !== 'patch' || outputBytes <= GIT_OUTPUT_TRUNCATE_BYTES) {
    return {
      [outputKey]: output,
      format,
      ...metadata
    }
  }

  return {
    [outputKey]: `${output.slice(0, GIT_OUTPUT_TRUNCATE_BYTES)}\n\n${truncatedLabel}`,
    format,
    ...metadata,
    truncated: true,
    originalBytes: outputBytes,
    guidance:
      'The patch output was truncated. Narrow the paths or rerun with format "stat" or "name-status" before asking for another full patch.'
  }
}

async function handleGitStatus(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const paths = normalizeGitPaths({ paths: args.paths })
    const execArgs = ['status', '--porcelain']
    if (paths.length > 0) {
      execArgs.push('--', ...paths)
    }

    const { stdout } = await execFileAsync('git', execArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
    })
    const lines = stdout.trim().split('\n').filter(Boolean)
    return { status: lines, count: lines.length, paths }
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitLog(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const limit = Number(args.limit ?? 10)
    const { stdout } = await execFileAsync(
      'git',
      ['log', '--oneline', `-${limit}`, '--format=%h | %an | %ar | %s'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: GIT_STATUS_BUFFER_BYTES
      }
    )
    const commits = stdout.trim().split('\n').filter(Boolean)
    return { commits, count: commits.length }
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitDiff(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const scope = (args.scope ? String(args.scope) : 'unstaged') as GitDiffScope
    const format = (args.format ? String(args.format) : 'patch') as GitDiffFormat
    const paths = normalizeGitPaths({ file: args.file, paths: args.paths })
    const execArgs = buildGitDiffArgs({ scope, format, paths })

    const { stdout } = await execFileAsync('git', execArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_DIFF_BUFFER_BYTES
    })

    return truncateGitOutput({
      output: stdout.toString(),
      outputKey: 'diff',
      format,
      emptyMessage: 'No changes',
      metadata: { scope, paths }
    })
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitBranch(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const { stdout } = await execFileAsync('git', ['branch', '-a'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
    })
    const branches = stdout.trim().split('\n').filter(Boolean)
    return { branches, count: branches.length }
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitRemote(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const { stdout } = await execFileAsync('git', ['remote', '-v'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
    })
    const remotes = stdout.trim().split('\n').filter(Boolean)
    return { remotes, count: remotes.length }
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitShow(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const ref = normalizeGitRefValue(args.ref, 'HEAD')
    if (!ref) {
      return { error: 'Parameter "ref" must be a valid git revision and cannot start with "-"' }
    }

    const format = (args.format ? String(args.format) : 'patch') as GitShowFormat
    const paths = normalizeGitPaths({ file: args.file, paths: args.paths })
    const execArgs = ['show']

    if (format === 'stat') {
      execArgs.push('--stat')
    } else if (format === 'name-status') {
      execArgs.push('--name-status')
    }

    execArgs.push('--format=%H | %an | %ar | %s', ref)

    if (paths.length > 0) {
      execArgs.push('--', ...paths)
    }

    const { stdout } = await execFileAsync('git', execArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_DIFF_BUFFER_BYTES
    })

    return truncateGitOutput({
      output: stdout.toString(),
      outputKey: 'show',
      format,
      emptyMessage: 'No output',
      metadata: { ref, paths }
    })
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitCompare(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const base = normalizeGitRefValue(args.base)
    if (!base) {
      return { error: 'Parameter "base" is required and must be a valid git revision' }
    }

    const target = normalizeGitRefValue(args.target, 'HEAD')
    if (!target) {
      return { error: 'Parameter "target" must be a valid git revision and cannot start with "-"' }
    }

    const format = (args.format ? String(args.format) : 'patch') as GitDiffFormat
    const comparisonMode = (
      args.comparisonMode ? String(args.comparisonMode) : 'direct'
    ) as GitComparisonMode
    const paths = normalizeGitPaths({ file: args.file, paths: args.paths })
    const execArgs = buildGitCompareArgs({
      base,
      target,
      format,
      comparisonMode,
      paths
    })

    const { stdout } = await execFileAsync('git', execArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_DIFF_BUFFER_BYTES
    })

    return truncateGitOutput({
      output: stdout.toString(),
      outputKey: 'diff',
      format,
      emptyMessage: 'No changes',
      metadata: { base, target, comparisonMode, paths }
    })
  } catch {
    return { error: 'Git repository not found or git is not installed' }
  }
}

async function handleGitAdd(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = getProjectRoot(context)
  if (!projectRoot) return { error: 'Project root is not available' }

  const files = Array.isArray(args.files) ? args.files.map(String) : [String(args.files ?? '.')]
  if (files.length === 0) return { error: 'Parameter "files" is required' }

  try {
    const { stdout, stderr } = await execFileAsync('git', ['add', '--', ...files], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: GIT_STATUS_BUFFER_BYTES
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
  const projectRoot = getProjectRoot(context)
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
        maxBuffer: GIT_STATUS_BUFFER_BYTES
      }
    )
    const output = stdout.trim() || stderr.trim() || 'Commit created'
    return { success: true, output }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    return { success: false, error: errorMessage }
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
      case 'gitShow':
        toolRegistry.register(tool, handleGitShow)
        break
      case 'gitCompare':
        toolRegistry.register(tool, handleGitCompare)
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
