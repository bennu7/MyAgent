import { describe, it, expect, vi, beforeEach } from 'vitest'
import { execSync, execFileSync } from 'child_process'
import { registerGitTools } from '../git-tools'
import { toolRegistry } from '../tool-registry'

vi.mock('child_process', () => ({
  execSync: vi.fn(),
  execFileSync: vi.fn()
}))

describe('Git Tools', () => {
  const projectRoot = '/mock-project-root'

  beforeEach(() => {
    registerGitTools()
    vi.clearAllMocks()
  })

  it('should run git status using execSync', async () => {
    vi.mocked(execSync).mockReturnValue('M file1.txt\n?? untracked.txt')

    const result = await toolRegistry.execute('gitStatus', {}, { projectRoot })

    expect(execSync).toHaveBeenCalledWith('git status --porcelain', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    expect(result).toEqual({
      status: ['M file1.txt', '?? untracked.txt'],
      count: 2
    })
  })

  it('should run git log using execSync with limits', async () => {
    vi.mocked(execSync).mockReturnValue('abcdef | author | 2 days ago | commit message')

    const result = await toolRegistry.execute('gitLog', { limit: 5 }, { projectRoot })

    expect(execSync).toHaveBeenCalledWith('git log --oneline -5 --format="%h | %an | %ar | %s"', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    expect(result).toEqual({
      commits: ['abcdef | author | 2 days ago | commit message'],
      count: 1
    })
  })

  it('should run git diff using execFileSync to prevent command injection', async () => {
    vi.mocked(execFileSync).mockReturnValue('mock diff content')

    const result = await toolRegistry.execute('gitDiff', { file: 'file1.txt' }, { projectRoot })

    expect(execFileSync).toHaveBeenCalledWith('git', ['diff', '--', 'file1.txt'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 5 * 1024 * 1024
    })
    expect(result).toEqual({
      diff: 'mock diff content'
    })
  })

  it('should run git diff without file argument using execFileSync', async () => {
    vi.mocked(execFileSync).mockReturnValue('mock global diff')

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(execFileSync).toHaveBeenCalledWith('git', ['diff'], {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 5 * 1024 * 1024
    })
    expect(result).toEqual({
      diff: 'mock global diff'
    })
  })

  it('should handle git diff returning empty as No changes', async () => {
    vi.mocked(execFileSync).mockReturnValue('')

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      diff: 'No changes'
    })
  })

  it('should return error message when git diff execution fails', async () => {
    vi.mocked(execFileSync).mockImplementation(() => {
      throw new Error('git not found')
    })

    const result = await toolRegistry.execute('gitDiff', {}, { projectRoot })

    expect(result).toEqual({
      error: 'Git repository not found or git is not installed'
    })
  })

  it('should run git branch using execSync', async () => {
    vi.mocked(execSync).mockReturnValue('* main\n  feature-1')

    const result = await toolRegistry.execute('gitBranch', {}, { projectRoot })

    expect(execSync).toHaveBeenCalledWith('git branch -a', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    expect(result).toEqual({
      branches: ['* main', '  feature-1'],
      count: 2
    })
  })

  it('should run git remote using execSync', async () => {
    vi.mocked(execSync).mockReturnValue(
      'origin\tgit@github.com:user/repo.git (fetch)\norigin\tgit@github.com:user/repo.git (push)'
    )

    const result = await toolRegistry.execute('gitRemote', {}, { projectRoot })

    expect(execSync).toHaveBeenCalledWith('git remote -v', {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: 1024 * 1024
    })
    expect(result).toEqual({
      remotes: [
        'origin\tgit@github.com:user/repo.git (fetch)',
        'origin\tgit@github.com:user/repo.git (push)'
      ],
      count: 2
    })
  })
})
