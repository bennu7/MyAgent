import { describe, it, expect, vi, beforeEach } from 'vitest'
import { execFile } from 'child_process'
import { registerGitTools } from '../git-tools'
import { toolRegistry } from '../tool-registry'

vi.mock('child_process', () => ({
  execFile: vi.fn((_cmd, _args, _opts, cb) => {
    cb(null, { stdout: '' })
  })
}))

describe('Git Tools', () => {
  const projectRoot = '/mock-project-root'

  beforeEach(() => {
    registerGitTools()
    vi.clearAllMocks()
  })

  it('should run git status using execFile', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'M file1.txt\n?? untracked.txt', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitStatus', {}, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['status', '--porcelain'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      status: ['M file1.txt', '?? untracked.txt'],
      count: 2
    })
  })

  it('should run git log using execFile with limits', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'abcdef | author | 2 days ago | commit message', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitLog', { limit: 5 }, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['log', '--oneline', '-5', '--format=%h | %an | %ar | %s'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      commits: ['abcdef | author | 2 days ago | commit message'],
      count: 1
    })
  })

  it('should run git diff using execFile', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'mock diff content', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', { file: 'file1.txt' }, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['diff', '--', 'file1.txt'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 5 * 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      diff: 'mock diff content'
    })
  })

  it('should run git diff without file argument using execFile', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'mock global diff', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['diff'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 5 * 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      diff: 'mock global diff'
    })
  })

  it('should handle git diff returning empty as No changes', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: '', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      diff: 'No changes'
    })
  })

  it('should return error message when git diff execution fails', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(new Error('git not found'), null)
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      error: 'Git repository not found or git is not installed'
    })
  })

  it('should run git branch using execFile', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: '* main\n  feature-1', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitBranch', {}, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['branch', '-a'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      branches: ['* main', '  feature-1'],
      count: 2
    })
  })

  it('should run git remote using execFile', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, {
        stdout:
          'origin\tgit@github.com:user/repo.git (fetch)\norigin\tgit@github.com:user/repo.git (push)',
        stderr: ''
      })
      return {} as any
    })

    const result = await toolRegistry.execute('gitRemote', {}, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['remote', '-v'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      remotes: [
        'origin\tgit@github.com:user/repo.git (fetch)',
        'origin\tgit@github.com:user/repo.git (push)'
      ],
      count: 2
    })
  })
})
