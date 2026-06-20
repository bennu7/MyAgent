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

  it('runs git status with path filtering', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'M src/main/agent/runtime.ts\n?? src/main/new.ts', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitStatus', { paths: ['src/main'] }, { projectRoot })

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['status', '--porcelain', '--', 'src/main'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      status: ['M src/main/agent/runtime.ts', '?? src/main/new.ts'],
      count: 2,
      paths: ['src/main']
    })
  })

  it('runs git log using execFile with limits', async () => {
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

  it('runs git diff with HEAD scope, stat format, and multiple paths', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: ' src/main/a.ts | 2 +-\n src/main/b.ts | 4 ++--\n', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute(
      'gitDiff',
      { scope: 'head', format: 'stat', paths: ['src/main/a.ts', 'src/main/b.ts'] },
      { projectRoot }
    )

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['diff', 'HEAD', '--stat', '--', 'src/main/a.ts', 'src/main/b.ts'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 5 * 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      diff: ' src/main/a.ts | 2 +-\n src/main/b.ts | 4 ++--\n',
      scope: 'head',
      format: 'stat',
      paths: ['src/main/a.ts', 'src/main/b.ts']
    })
  })

  it('preserves backward-compatible file diffs', async () => {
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
      diff: 'mock diff content',
      scope: 'unstaged',
      format: 'patch',
      paths: ['file1.txt']
    })
  })

  it('returns No changes when git diff is empty', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: '', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      diff: 'No changes',
      scope: 'unstaged',
      format: 'patch',
      paths: []
    })
  })

  it('truncates oversized patch output and returns guidance', async () => {
    const hugeDiff = 'a'.repeat(60_000)
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: hugeDiff, stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', { scope: 'head' }, { projectRoot })

    expect(result).toMatchObject({
      scope: 'head',
      format: 'patch',
      truncated: true,
      originalBytes: 60_000
    })
    expect(String((result as any).guidance)).toContain('format "stat"')
    expect(String((result as any).diff)).toContain('[truncated large git diff output]')
  })

  it('returns an error message when git diff execution fails', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(new Error('git not found'), null)
      return {} as any
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      error: 'Git repository not found or git is not installed'
    })
  })

  it('runs git show with scoped stat output', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, {
        stdout: 'abcdef | author | 2 days ago | commit message\n src/a.ts | 3 ++-\n',
        stderr: ''
      })
      return {} as any
    })

    const result = await toolRegistry.execute(
      'gitShow',
      { ref: 'HEAD~1', format: 'stat', paths: ['src/a.ts'] },
      { projectRoot }
    )

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['show', '--stat', '--format=%H | %an | %ar | %s', 'HEAD~1', '--', 'src/a.ts'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 5 * 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      show: 'abcdef | author | 2 days ago | commit message\n src/a.ts | 3 ++-\n',
      format: 'stat',
      ref: 'HEAD~1',
      paths: ['src/a.ts']
    })
  })

  it('runs git compare between two refs with merge-base mode', async () => {
    vi.mocked(execFile).mockImplementation((_cmd, _args, _opts, cb: any) => {
      cb(null, { stdout: 'M\tsrc/main/agent/runtime.ts\n', stderr: '' })
      return {} as any
    })

    const result = await toolRegistry.execute(
      'gitCompare',
      {
        base: 'main',
        target: 'HEAD',
        comparisonMode: 'merge-base',
        format: 'name-status',
        paths: ['src/main/agent']
      },
      { projectRoot }
    )

    expect(execFile).toHaveBeenCalledWith(
      'git',
      ['diff', 'main...HEAD', '--name-status', '--', 'src/main/agent'],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        maxBuffer: 5 * 1024 * 1024
      },
      expect.any(Function)
    )
    expect(result).toEqual({
      diff: 'M\tsrc/main/agent/runtime.ts\n',
      format: 'name-status',
      base: 'main',
      target: 'HEAD',
      comparisonMode: 'merge-base',
      paths: ['src/main/agent']
    })
  })

  it('runs git branch using execFile', async () => {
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

  it('runs git remote using execFile', async () => {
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
