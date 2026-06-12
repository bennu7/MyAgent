import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, symlinkSync, rmSync, existsSync } from 'fs'
import { join, resolve } from 'path'
import { registerFilesystemTools } from '../filesystem-tools'
import { toolRegistry } from '../tool-registry'

describe('Filesystem Tools', () => {
  const testRoot = resolve(__dirname, 'temp-test-project')
  const outsideRoot = resolve(__dirname, 'temp-test-outside')

  beforeEach(() => {
    // Register filesystem tools
    registerFilesystemTools()

    // Clean up if previous run crashed
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
    if (existsSync(outsideRoot)) {
      rmSync(outsideRoot, { recursive: true, force: true })
    }

    // Create test project root and files
    mkdirSync(testRoot, { recursive: true })
    mkdirSync(outsideRoot, { recursive: true })

    // Create standard test files
    writeFileSync(join(testRoot, 'file1.txt'), 'hello world, this is a test pattern')

    // Create subdirectory and nested file
    const subdir = join(testRoot, 'subdir')
    mkdirSync(subdir, { recursive: true })
    writeFileSync(join(subdir, 'file2.txt'), 'another function call helper pattern')

    // Create ignored directories
    const nodeModules = join(testRoot, 'node_modules')
    mkdirSync(nodeModules, { recursive: true })
    writeFileSync(join(nodeModules, 'ignored.txt'), 'node_modules pattern')

    const gitDir = join(testRoot, '.git')
    mkdirSync(gitDir, { recursive: true })
    writeFileSync(join(gitDir, 'ignored.txt'), 'git pattern')

    // Create a large file (> 100KB)
    const largeContent = 'a'.repeat(101 * 1024)
    writeFileSync(join(testRoot, 'file_large.txt'), largeContent)

    // Create a secret file outside project root
    writeFileSync(join(outsideRoot, 'secret.txt'), 'my secret password')

    // Create symlink inside project root pointing to the secret outside
    try {
      symlinkSync(join(outsideRoot, 'secret.txt'), join(testRoot, 'symlink_to_outside'))
    } catch (e) {
      console.warn('Skipping symlink creation (e.g. permission or OS issue on Windows):', e)
    }
  })

  afterEach(() => {
    // Clean up directories
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
    if (existsSync(outsideRoot)) {
      rmSync(outsideRoot, { recursive: true, force: true })
    }
  })

  describe('resolveSafePath Security Validation', () => {
    it('should allow reading file inside project root', async () => {
      const result = await toolRegistry.execute(
        'readFile',
        { path: 'file1.txt' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.content).toBe('hello world, this is a test pattern')
    })

    it('should block reading file outside project root (relative path escape)', async () => {
      const result = await toolRegistry.execute(
        'readFile',
        { path: '../temp-test-outside/secret.txt' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('Access denied')
    })

    it('should block reading file outside project root (absolute path)', async () => {
      const outsidePath = join(outsideRoot, 'secret.txt')
      const result = await toolRegistry.execute(
        'readFile',
        { path: outsidePath },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('Access denied')
    })

    it('should block accessing symlink pointing outside project root (ISSUE-036)', async () => {
      if (!existsSync(join(testRoot, 'symlink_to_outside'))) {
        return // Symlinks might not be supported on this host (e.g. Windows without developer mode)
      }
      const result = await toolRegistry.execute(
        'readFile',
        { path: 'symlink_to_outside' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('Access denied')
    })
  })

  describe('readFile Tool', () => {
    it('should fail if file size exceeds 100KB', async () => {
      const result = await toolRegistry.execute(
        'readFile',
        { path: 'file_large.txt' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('File too large')
    })

    it('should fail if target path is a directory', async () => {
      const result = await toolRegistry.execute(
        'readFile',
        { path: 'subdir' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('is a directory')
    })

    it('should fail if file does not exist', async () => {
      const result = await toolRegistry.execute(
        'readFile',
        { path: 'does_not_exist.txt' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('File not found')
    })
  })

  describe('listFiles Tool', () => {
    it('should list files in directory successfully', async () => {
      const result = await toolRegistry.execute(
        'listFiles',
        { directory: 'subdir' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.count).toBe(1)
      expect(res.entries[0].name).toBe('file2.txt')
    })

    it('should fail if target path is a file', async () => {
      const result = await toolRegistry.execute(
        'listFiles',
        { directory: 'file1.txt' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('is a file')
    })
  })

  describe('searchCode Tool (ISSUE-035)', () => {
    it('should find text pattern in files successfully', async () => {
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'pattern' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.count).toBe(2)

      const fileNames = (res.files as string[]).map((f: string) => join(f))
      expect(fileNames).toContain(join(testRoot, 'file1.txt'))
      expect(fileNames).toContain(join(testRoot, 'subdir/file2.txt'))
    })

    it('should match regex pattern in files successfully', async () => {
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'function.*helper' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.count).toBe(1)
      expect(join(res.files[0])).toBe(join(testRoot, 'subdir/file2.txt'))
    })

    it('should fall back to literal matching if invalid regex is supplied', async () => {
      // "function(" is invalid in Regex but can be matched literally
      writeFileSync(join(testRoot, 'invalid_regex_file.txt'), 'function(')
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'function(' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.count).toBe(1)
      expect(join(res.files[0])).toBe(join(testRoot, 'invalid_regex_file.txt'))
    })

    it('should ignore excluded directories (node_modules, .git)', async () => {
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'pattern' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      const fileNames = (res.files as string[]).map((f: string) => join(f))

      // Node modules and git directory files should NOT be in the results
      expect(fileNames).not.toContain(join(testRoot, 'node_modules/ignored.txt'))
      expect(fileNames).not.toContain(join(testRoot, '.git/ignored.txt'))
    })
  })

  describe('createFile and editFile', () => {
    it('should create a new file successfully', async () => {
      const result = await toolRegistry.execute(
        'createFile',
        { path: 'new_created.txt', content: 'new content here' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(existsSync(join(testRoot, 'new_created.txt'))).toBe(true)
    })

    it('should fail to create a file that already exists', async () => {
      const result = await toolRegistry.execute(
        'createFile',
        { path: 'file1.txt', content: 'new content here' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('already exists')
    })

    it('should edit an existing file successfully', async () => {
      const result = await toolRegistry.execute(
        'editFile',
        { path: 'file1.txt', content: 'edited content' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(existsSync(join(testRoot, 'file1.txt'))).toBe(true)
    })

    it('should fail to edit a file that does not exist', async () => {
      const result = await toolRegistry.execute(
        'editFile',
        { path: 'nonexistent.txt', content: 'edited content' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('not found')
    })
  })
})
