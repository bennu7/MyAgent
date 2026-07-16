import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, symlinkSync, rmSync, existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import { FILESYSTEM_TOOLS, registerFilesystemTools } from '../filesystem-tools'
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
        { directory: 'subdir', purpose: 'structure' },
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
        { directory: 'file1.txt', purpose: 'existence_check' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('is a file')
    })

    it('should require a valid listing purpose', async () => {
      const result = await toolRegistry.execute(
        'listFiles',
        { directory: 'subdir' },
        { projectRoot: testRoot }
      )

      expect(result).toHaveProperty('error')
      expect(result.error).toContain('Parameter "purpose"')
    })
  })

  describe('searchCode Tool (ISSUE-035)', () => {
    it('should find text pattern in files successfully', async () => {
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'pattern', scopeIntent: 'primary', resultIntent: 'files_only' },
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
        { pattern: 'function.*helper', scopeIntent: 'primary', resultIntent: 'files_only' },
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
        { pattern: 'function(', scopeIntent: 'primary', resultIntent: 'files_only' },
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
        { pattern: 'pattern', scopeIntent: 'primary', resultIntent: 'files_only' },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      const fileNames = (res.files as string[]).map((f: string) => join(f))

      // Node modules and git directory files should NOT be in the results
      expect(fileNames).not.toContain(join(testRoot, 'node_modules/ignored.txt'))
      expect(fileNames).not.toContain(join(testRoot, '.git/ignored.txt'))
    })

    it('should require search scope and result intent', async () => {
      const result = await toolRegistry.execute(
        'searchCode',
        { pattern: 'pattern' },
        { projectRoot: testRoot }
      )

      expect(result.error).toContain('scopeIntent')
    })
  })

  describe('createFile and editFile', () => {
    it('describes existence-aware create versus edit behavior to the model', () => {
      const createTool = FILESYSTEM_TOOLS.find((tool) => tool.name === 'createFile')
      const editTool = FILESYSTEM_TOOLS.find((tool) => tool.name === 'editFile')

      expect(createTool?.description).toContain('target path does not exist')
      expect(createTool?.description).toContain('use editFile')
      expect(editTool?.description).toContain('existing file')
      expect(editTool?.description).toContain('Prefer this over createFile')
    })

    it('should create a new file successfully', async () => {
      const result = await toolRegistry.execute(
        'createFile',
        { path: 'new_created.txt', content: 'new content here' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.operation).toBe('createFile')
      expect(result.changed).toBe(true)
      expect(result.beforeExists).toBe(false)
      expect(result.afterExists).toBe(true)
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
      expect(result.operation).toBe('editFile')
      expect(result.changed).toBe(true)
      expect(result.beforeExists).toBe(true)
      expect(result.afterExists).toBe(true)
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

  describe('folder mutation tools', () => {
    it('creates a folder and returns a normalized mutation result', async () => {
      const result = await toolRegistry.execute(
        'createFolder',
        { path: 'features/auth' },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.operation).toBe('createFolder')
      expect(result.changed).toBe(true)
      expect(result.beforeExists).toBe(false)
      expect(result.afterExists).toBe(true)
      expect(existsSync(join(testRoot, 'features/auth'))).toBe(true)
    })

    it('treats existing folders as idempotent success', async () => {
      mkdirSync(join(testRoot, 'existing-folder'), { recursive: true })

      const result = await toolRegistry.execute(
        'createFolder',
        { path: 'existing-folder' },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.changed).toBe(false)
      expect(result.beforeExists).toBe(true)
      expect(result.afterExists).toBe(true)
    })

    it('fails createFolder when an existing file uses the target path', async () => {
      const result = await toolRegistry.execute(
        'createFolder',
        { path: 'file1.txt' },
        { projectRoot: testRoot }
      )

      expect(result).toHaveProperty('error')
      expect(result.success).toBe(false)
      expect(result.error).toContain('not a folder')
    })

    it('creates multiple folders in one batch', async () => {
      const result = await toolRegistry.execute(
        'createFolders',
        {
          folders: [{ path: 'features/auth' }, { path: 'features/billing' }]
        },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.operation).toBe('createFolders')
      expect(result.count).toBe(2)
      expect(result.changedCount).toBe(2)
      expect(existsSync(join(testRoot, 'features/auth'))).toBe(true)
      expect(existsSync(join(testRoot, 'features/billing'))).toBe(true)
    })

    it('creates multiple files in one batch', async () => {
      const result = await toolRegistry.execute(
        'createFiles',
        {
          files: [
            { path: 'src/main.ts', content: 'export const app = true\n' },
            { path: 'src/config.ts', content: 'export const port = 3000\n' }
          ]
        },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.operation).toBe('createFiles')
      expect(result.count).toBe(2)
      expect(result.changedCount).toBe(2)
      expect(readFileSync(join(testRoot, 'src/main.ts'), 'utf-8')).toContain('app')
      expect(readFileSync(join(testRoot, 'src/config.ts'), 'utf-8')).toContain('3000')
    })

    it('reports partial failure for createFiles without hiding successful writes', async () => {
      writeFileSync(join(testRoot, 'existing.ts'), 'already here', 'utf-8')

      const result = await toolRegistry.execute(
        'createFiles',
        {
          files: [
            { path: 'existing.ts', content: 'new content' },
            { path: 'new-file.ts', content: 'export const ok = true\n' }
          ]
        },
        { projectRoot: testRoot }
      )

      expect(result.success).toBe(false)
      expect(result.error).toContain('1 file(s) failed')
      expect(result.count).toBe(2)
      expect(result.failedCount).toBe(1)
      expect(result.changedCount).toBe(1)
      expect(readFileSync(join(testRoot, 'existing.ts'), 'utf-8')).toBe('already here')
      expect(readFileSync(join(testRoot, 'new-file.ts'), 'utf-8')).toContain('ok')
    })

    it('deletes an empty folder', async () => {
      mkdirSync(join(testRoot, 'empty-folder'), { recursive: true })

      const result = await toolRegistry.execute(
        'deleteFolder',
        { path: 'empty-folder' },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.operation).toBe('deleteFolder')
      expect(result.changed).toBe(true)
      expect(result.beforeExists).toBe(true)
      expect(result.afterExists).toBe(false)
      expect(existsSync(join(testRoot, 'empty-folder'))).toBe(false)
    })

    it('blocks non-empty folder deletion unless recursive=true', async () => {
      const result = await toolRegistry.execute(
        'deleteFolder',
        { path: 'subdir' },
        { projectRoot: testRoot }
      )

      expect(result).toHaveProperty('error')
      expect(result.success).toBe(false)
      expect(result.error).toContain('not empty')
      expect(existsSync(join(testRoot, 'subdir'))).toBe(true)
    })

    it('deletes a non-empty folder when recursive=true', async () => {
      const result = await toolRegistry.execute(
        'deleteFolder',
        { path: 'subdir', recursive: true },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.changed).toBe(true)
      expect(result.afterExists).toBe(false)
      expect(existsSync(join(testRoot, 'subdir'))).toBe(false)
    })

    it('refuses to delete the project root', async () => {
      const result = await toolRegistry.execute(
        'deleteFolder',
        { path: '.', recursive: true },
        { projectRoot: testRoot }
      )

      expect(result).toHaveProperty('error')
      expect(result.success).toBe(false)
      expect(result.error).toContain('protected project path')
      expect(existsSync(testRoot)).toBe(true)
    })
  })

  describe('patchFile Tool', () => {
    const uniqueFile = 'patch_unique.txt'
    const multiFile = 'patch_multi.txt'

    beforeEach(() => {
      writeFileSync(
        join(testRoot, uniqueFile),
        ['line one', 'function foo() {', '  return 1', '}', 'line five'].join('\n')
      )
      // Three occurrences of `TODO` for occurrence-targeting tests.
      writeFileSync(
        join(testRoot, multiFile),
        ['TODO first', 'middle', 'TODO second', 'gap', 'TODO third'].join('\n')
      )
    })

    it('replaces a unique str_replace match', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: uniqueFile, operation: 'str_replace', old_str: 'return 1', new_str: 'return 42' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.success).toBe(true)
      expect(result.matchCount).toBe(1)
      const after = readFileSync(join(testRoot, uniqueFile), 'utf-8')
      expect(after).toContain('return 42')
      expect(after).not.toContain('return 1')
    })

    it('errors when str_replace old_str is not found', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: uniqueFile, operation: 'str_replace', old_str: 'nope', new_str: 'yes' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('not found')
    })

    it('replaces the first occurrence by default when matches are multiple (backward compat)', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: multiFile, operation: 'str_replace', old_str: 'TODO', new_str: 'DONE' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      expect(result.matchCount).toBe(3)
      const after = readFileSync(join(testRoot, multiFile), 'utf-8')
      // Only the first TODO is replaced; the other two remain.
      expect(after).toBe(['DONE first', 'middle', 'TODO second', 'gap', 'TODO third'].join('\n'))
    })

    it('replaces a specific occurrence via the occurrence parameter', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        {
          path: multiFile,
          operation: 'str_replace',
          old_str: 'TODO',
          new_str: 'DONE',
          occurrence: 2
        },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      const after = readFileSync(join(testRoot, multiFile), 'utf-8')
      expect(after).toBe(['TODO first', 'middle', 'DONE second', 'gap', 'TODO third'].join('\n'))
    })

    it('errors when occurrence exceeds match count', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        {
          path: multiFile,
          operation: 'str_replace',
          old_str: 'TODO',
          new_str: 'DONE',
          occurrence: 5
        },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('3 occurrences')
      expect(result.error).toContain('occurrence 5')
    })

    it('deletes old_str when new_str is empty', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: uniqueFile, operation: 'str_replace', old_str: 'line five', new_str: '' },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      const after = readFileSync(join(testRoot, uniqueFile), 'utf-8')
      expect(after).not.toContain('line five')
    })

    it('inserts after a unique anchor', async () => {
      // Seed: replace `return 1` with `return 42` first so the anchor exists.
      const seeded = await toolRegistry.execute(
        'patchFile',
        { path: uniqueFile, operation: 'str_replace', old_str: 'return 1', new_str: 'return 42' },
        { projectRoot: testRoot }
      )
      expect(seeded).not.toHaveProperty('error')

      const result = await toolRegistry.execute(
        'patchFile',
        {
          path: uniqueFile,
          operation: 'insert_after',
          anchor_str: 'return 42',
          content: '\n  // added'
        },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      const after = readFileSync(join(testRoot, uniqueFile), 'utf-8')
      expect(after).toContain('return 42\n  // added')
    })

    it('inserts after a specific occurrence when anchor is ambiguous', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        {
          path: multiFile,
          operation: 'insert_after',
          anchor_str: 'TODO second',
          content: ' <-HERE',
          occurrence: 1
        },
        { projectRoot: testRoot }
      )
      expect(result).not.toHaveProperty('error')
      const after = readFileSync(join(testRoot, multiFile), 'utf-8')
      expect(after).toContain('TODO second <-HERE')
      expect(after).not.toContain('TODO first <-HERE')
    })

    it('errors on unknown operation', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: uniqueFile, operation: 'delete', old_str: 'x', new_str: 'y' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('Unknown operation')
    })

    it('errors when patching a directory', async () => {
      const result = await toolRegistry.execute(
        'patchFile',
        { path: 'subdir', operation: 'str_replace', old_str: 'a', new_str: 'b' },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('directory')
    })
  })

  describe('readFileLines Tool', () => {
    const linesFile = 'readlines.txt'

    beforeEach(() => {
      const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
      writeFileSync(join(testRoot, linesFile), lines.join('\n'))
    })

    it('reads a specific line range with 1-indexed prefixes and metadata', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: linesFile, startLine: 3, endLine: 5 },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.totalLines).toBe(30)
      expect(res.startLine).toBe(3)
      expect(res.endLine).toBe(5)
      expect(res.requestedLines).toBe(3)
      expect(res.content).toContain('3│line 3')
      expect(res.content).toContain('5│line 5')
    })

    it('clamps startLine below 1 to 1', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: linesFile, startLine: -5, endLine: 2 },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.startLine).toBe(1)
      expect(res.content).toContain('1│line 1')
    })

    it('clamps endLine beyond file length to totalLines', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: linesFile, startLine: 28, endLine: 999 },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.endLine).toBe(30)
      expect(res.content).toContain('30│line 30')
    })

    it('returns full file when startLine and endLine are omitted', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: linesFile },
        { projectRoot: testRoot }
      )
      const res = result as Record<string, any>
      expect(res).not.toHaveProperty('error')
      expect(res.startLine).toBe(1)
      expect(res.endLine).toBe(30)
      expect(res.requestedLines).toBe(30)
    })

    it('errors when the requested range exceeds 200 lines', async () => {
      // Write a file just over 200 lines so startLine=1,endLine=201 is reachable.
      const big = Array.from({ length: 250 }, (_, i) => `big ${i + 1}`)
      writeFileSync(join(testRoot, 'readlines_big.txt'), big.join('\n'))

      const result = await toolRegistry.execute(
        'readFileLines',
        { path: 'readlines_big.txt', startLine: 1, endLine: 201 },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('exceeds the 200-line')
    })

    it('errors on a directory', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: 'subdir', startLine: 1, endLine: 5 },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('directory')
    })

    it('errors when the file is larger than 100KB', async () => {
      const result = await toolRegistry.execute(
        'readFileLines',
        { path: 'file_large.txt', startLine: 1, endLine: 5 },
        { projectRoot: testRoot }
      )
      expect(result).toHaveProperty('error')
      expect(result.error).toContain('too large')
    })
  })

  describe('rankFilesBySize', () => {
    beforeEach(() => {
      const auditDir = join(testRoot, 'audit-src')
      mkdirSync(auditDir, { recursive: true })
      writeFileSync(join(auditDir, 'small.ts'), 'export const small = 1\n')
      writeFileSync(join(auditDir, 'medium.ts'), `${'line\n'.repeat(450)}export const medium = 1\n`)
      writeFileSync(join(auditDir, 'large.ts'), `${'line\n'.repeat(900)}export const large = 1\n`)

      const testsDir = join(auditDir, '__tests__')
      mkdirSync(testsDir, { recursive: true })
      writeFileSync(join(testsDir, 'ignored.test.ts'), `${'t\n'.repeat(500)}`)
    })

    it('ranks files by line count and excludes test files by default', async () => {
      const result = await toolRegistry.execute(
        'rankFilesBySize',
        { directory: 'audit-src', min_lines: 400, top_n: 5, extensions: ['.ts'] },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect(result.large_files).toEqual([
        { path: 'audit-src/large.ts', lines: 902, bytes: expect.any(Number) },
        { path: 'audit-src/medium.ts', lines: 452, bytes: expect.any(Number) }
      ])
      expect(result.total_large_files).toBe(2)
      expect(result.scanned_files).toBeGreaterThanOrEqual(3)
    })

    it('can include test files when exclude_tests is false', async () => {
      const result = await toolRegistry.execute(
        'rankFilesBySize',
        { directory: 'audit-src', min_lines: 400, exclude_tests: false, extensions: ['.ts'] },
        { projectRoot: testRoot }
      )

      expect(result).not.toHaveProperty('error')
      expect((result.large_files as Array<{ path: string }>).map((entry) => entry.path)).toContain(
        'audit-src/__tests__/ignored.test.ts'
      )
    })
  })
})
