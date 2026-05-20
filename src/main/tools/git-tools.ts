import { execSync } from 'child_process'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

const GIT_TOOLS: ToolDefinition[] = [
  {
    name: 'gitStatus',
    description:
      'Lihat status repository git. Menampilkan file yang berubah, staged, dan untracked.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'gitLog',
    description:
      'Lihat commit history dari repository. Menampilkan commit terbaru dengan pesan dan author.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Jumlah commit yang ditampilkan. Default: 10'
        }
      }
    }
  },
  {
    name: 'gitDiff',
    description: 'Lihat perubahan yang belum di-commit. Menampilkan diff dari working directory.',
    parameters: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          description: 'Opsional: lihat diff untuk file tertentu saja.'
        }
      }
    }
  },
  {
    name: 'gitBranch',
    description: 'Lihat daftar branch dan branch yang sedang aktif di repository.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'gitRemote',
    description: 'Lihat informasi remote repository (origin, upstream, dll).',
    parameters: {
      type: 'object',
      properties: {}
    }
  }
]

function handleGitStatus(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const output = execSync('git status --porcelain', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const lines = output.trim().split('\n').filter(Boolean)
    return { status: lines, count: lines.length }
  } catch (err) {
    return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
  }
}

function handleGitLog(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const limit = Number(args.limit ?? 10)
    const output = execSync(`git log --oneline -${limit} --format="%h | %an | %ar | %s"`, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const commits = output.trim().split('\n').filter(Boolean)
    return { commits, count: commits.length }
  } catch (err) {
    return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
  }
}

function handleGitDiff(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const file = args.file ? String(args.file) : undefined
    const cmd = file ? `git diff -- "${file}"` : 'git diff'
    const output = execSync(cmd, {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 5 * 1024 * 1024
    })
    return { diff: output || 'Tidak ada perubahan' }
  } catch (err) {
    return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
  }
}

function handleGitBranch(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const output = execSync('git branch -a', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const branches = output.trim().split('\n').filter(Boolean)
    return { branches, count: branches.length }
  } catch (err) {
    return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
  }
}

function handleGitRemote(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const output = execSync('git remote -v', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    const remotes = output.trim().split('\n').filter(Boolean)
    return { remotes, count: remotes.length }
  } catch (err) {
    return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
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
