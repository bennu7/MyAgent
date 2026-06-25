import {
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  statSync,
  realpathSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  rmdirSync,
  rmSync
} from 'fs'
import { join, resolve, dirname } from 'path'
import { randomUUID } from 'crypto'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

export const FILESYSTEM_TOOLS: ToolDefinition[] = [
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
      'List one level of files and folders within a directory. Declare whether the result is needed for structural exploration, an existence check, or a follow-up to a prior content search. Do not use search_followup after searchCode already covered the same directory tree.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Path to the directory. Can be absolute or relative to the project root.'
        },
        purpose: {
          type: 'string',
          enum: ['structure', 'existence_check', 'search_followup'],
          description:
            'Reason for listing: structure to inspect directory shape, existence_check to verify a file or folder exists, or search_followup only when checking for additional content-search targets.'
        }
      },
      required: ['directory', 'purpose']
    }
  },
  {
    name: 'searchCode',
    description:
      'Recursively search for a text or regex pattern and return matching file paths. Declare whether the scope is the primary search or an explicit repeated scope requested by the user, and whether file paths alone are sufficient or match context will be needed afterward.',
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
        },
        scopeIntent: {
          type: 'string',
          enum: ['primary', 'user_requested_repeat'],
          description:
            'Use primary for the normal search. Use user_requested_repeat only when the user explicitly asks to search the same pattern again in another scope.'
        },
        resultIntent: {
          type: 'string',
          enum: ['files_only', 'match_context'],
          description:
            'Use files_only when the user only needs matching file names. Use match_context when exact lines or usage details will be needed afterward.'
        }
      },
      required: ['pattern', 'scopeIntent', 'resultIntent']
    }
  },
  {
    name: 'createFile',
    description:
      'Create a file only when the target path does not exist. Check existence through prior discovery/listing first. If the file already exists, use editFile for a full rewrite or patchFile for a targeted change; do not spend a write attempt on createFile.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Path to a new, non-existing file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'Initial text content of the file.'
        }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'editFile',
    description:
      'Overwrite the full contents of an existing file. Prefer this over createFile when discovery or a prior read confirms the path already exists. Use patchFile instead when only a targeted section needs to change.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the existing file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'The new full content to write to the file.'
        }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'patchFile',
    description:
      'Apply a targeted patch to an existing file without reading or rewriting the whole file. Supports two operations:\n- "str_replace": replace an occurrence of old_str with new_str. Use this for precise edits when you know the exact text to replace.\n- "insert_after": insert new content immediately after an occurrence of anchor_str.\nWhen old_str/anchor_str matches multiple locations, set `occurrence` (1-indexed) to target a specific one. Prefer patchFile over editFile for small, targeted changes to large files.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        },
        operation: {
          type: 'string',
          enum: ['str_replace', 'insert_after'],
          description: 'The patch operation to perform.'
        },
        old_str: {
          type: 'string',
          description: 'Required for str_replace: the exact string to find and replace.'
        },
        new_str: {
          type: 'string',
          description:
            'Required for str_replace: the replacement string. Use empty string "" to delete old_str.'
        },
        anchor_str: {
          type: 'string',
          description: 'Required for insert_after: the exact string to insert content after.'
        },
        content: {
          type: 'string',
          description: 'Required for insert_after: the content to insert after anchor_str.'
        },
        occurrence: {
          type: 'number',
          description:
            '1-indexed match to target when old_str/anchor_str is not unique (default: 1). Lets you patch a specific occurrence without making the search string more specific.'
        }
      },
      required: ['path', 'operation']
    }
  },
  {
    name: 'readFileLines',
    description:
      'Read a specific line range from a file. Use after grepFile to inspect a region, or when you only need part of a file — far more token-efficient than readFile (which loads the whole file). Returns each line prefixed with its 1-indexed line number.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        },
        startLine: {
          type: 'number',
          description: '1-indexed start line (default: 1). Values below 1 are clamped to 1.'
        },
        endLine: {
          type: 'number',
          description: '1-indexed end line (default: file end). Values beyond the file are clamped.'
        }
      },
      required: ['path']
    }
  }
]

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)

  // To handle symlinks, find the closest existing ancestor path
  let current = resolved
  while (current && current !== '/' && !existsSync(current)) {
    current = dirname(current)
  }

  if (!current || current === '/') {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  const realCurrent = realpathSync(current)
  const realProjectRoot = realpathSync(projectRoot)

  // Reconstruct the resolved path with the real path of the existing ancestor
  const relativeFromAncestor = resolved.slice(current.length)
  const finalRealPath = join(realCurrent, relativeFromAncestor)

  if (finalRealPath !== realProjectRoot && !finalRealPath.startsWith(realProjectRoot + '/')) {
    throw new Error(`Access denied: '${inputPath}' is outside the project directory`)
  }

  return resolved
}

interface MutationResultInput {
  operation: string
  path?: string
  changed: boolean
  beforeExists?: boolean
  afterExists?: boolean
  details?: Record<string, unknown>
}

interface MutationErrorInput {
  operation: string
  path?: string
  error: string
  changed?: boolean
  beforeExists?: boolean
  afterExists?: boolean
  details?: Record<string, unknown>
}

function buildMutationSuccessResult({
  operation,
  path,
  changed,
  beforeExists,
  afterExists,
  details
}: MutationResultInput): Record<string, unknown> {
  return {
    success: true,
    operation,
    ...(path ? { path } : {}),
    changed,
    ...(typeof beforeExists === 'boolean' ? { beforeExists } : {}),
    ...(typeof afterExists === 'boolean' ? { afterExists } : {}),
    ...(details || {})
  }
}

function buildMutationErrorResult({
  operation,
  path,
  error,
  changed = false,
  beforeExists,
  afterExists,
  details
}: MutationErrorInput): Record<string, unknown> {
  return {
    success: false,
    operation,
    ...(path ? { path } : {}),
    error,
    changed,
    ...(typeof beforeExists === 'boolean' ? { beforeExists } : {}),
    ...(typeof afterExists === 'boolean' ? { afterExists } : {}),
    ...(details || {})
  }
}

/**
 * Writes content through a same-directory temporary file before renaming it
 * into place. This avoids leaving partially-written files when a write fails.
 */
function atomicWriteTextFile(targetPath: string, content: string): void {
  const tempPath = join(dirname(targetPath), `.myagent-${randomUUID()}.tmp`)
  try {
    writeFileSync(tempPath, content, 'utf-8')
    renameSync(tempPath, targetPath)
  } catch (err) {
    try {
      if (existsSync(tempPath)) unlinkSync(tempPath)
    } catch {
      // Best-effort cleanup only; preserve the original write error.
    }
    throw err
  }
}

function isProjectRootPath(path: string, projectRoot: string): boolean {
  return resolve(path) === resolve(projectRoot)
}

function isProtectedProjectPath(path: string, projectRoot: string): boolean {
  if (isProjectRootPath(path, projectRoot)) return true
  return path === join(projectRoot, '.git') || path.startsWith(join(projectRoot, '.git') + '/')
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

const READ_LINES_MAX = 200

/**
 * Reads a 1-indexed line range from a file and returns the slice prefixed with
 * line numbers. Capped at READ_LINES_MAX lines so it stays a token-cheap
 * alternative to readFile; larger ranges should use readFile directly.
 *
 * Returns an error object (never throws) when the path is a directory, the file
 * exceeds the 100KB limit, or the requested range exceeds the line cap.
 */
function handleReadFileLines(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (!existsSync(safePath)) return { error: `File not found: ${filePath}` }

    const stat = statSync(safePath)
    if (stat.isDirectory()) {
      return { error: `'${filePath}' is a directory, not a file. Use listFiles instead.` }
    }

    if (stat.size > 100 * 1024) {
      return {
        error: `File too large (${Math.round(stat.size / 1024)} KB). Maximum limit is 100 KB.`
      }
    }

    const lines = readFileSync(safePath, 'utf-8').split('\n')
    const totalLines = lines.length

    // Clamp bounds to the file. Missing params default to full range.
    const startRaw = Number(args.startLine)
    const endRaw = Number(args.endLine)
    const startLine = Number.isFinite(startRaw) && startRaw >= 1 ? Math.floor(startRaw) : 1
    const endLine = Number.isFinite(endRaw) && endRaw >= 1 ? Math.floor(endRaw) : totalLines

    const clampedStart = Math.max(1, Math.min(startLine, totalLines))
    const clampedEnd = Math.max(clampedStart, Math.min(endLine, totalLines))
    const requestedLines = clampedEnd - clampedStart + 1

    if (requestedLines > READ_LINES_MAX) {
      return {
        error: `Requested range ${clampedStart}-${clampedEnd} (${requestedLines} lines) exceeds the 200-line cap. Use readFile for the whole file, or split the range.`
      }
    }

    const slice = lines.slice(clampedStart - 1, clampedEnd)
    const numbered = slice.map((line, i) => `${clampedStart + i}│${line}`).join('\n')

    return {
      content: numbered,
      path: safePath,
      startLine: clampedStart,
      endLine: clampedEnd,
      totalLines,
      requestedLines,
      clamped: clampedStart !== startLine || clampedEnd !== endLine
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleListFiles(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const purpose = String(args.purpose ?? '')
  if (!['structure', 'existence_check', 'search_followup'].includes(purpose)) {
    return {
      error: 'Parameter "purpose" must be one of: structure, existence_check, search_followup.'
    }
  }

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

const IGNORED_FILE_EXTENSIONS = new Set([
  '.tsbuildinfo',
  '.map',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.webp',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.mp3',
  '.mp4',
  '.wav',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.wasm'
])

const IGNORED_FILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  '.DS_Store',
  '.eslintcache'
])

function handleSearchCode(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const pattern = String(args.pattern ?? '')
  if (!pattern) return { error: 'Parameter "pattern" is required' }
  const scopeIntent = String(args.scopeIntent ?? '')
  if (!['primary', 'user_requested_repeat'].includes(scopeIntent)) {
    return {
      error: 'Parameter "scopeIntent" must be one of: primary, user_requested_repeat.'
    }
  }
  const resultIntent = String(args.resultIntent ?? '')
  if (!['files_only', 'match_context'].includes(resultIntent)) {
    return {
      error: 'Parameter "resultIntent" must be one of: files_only, match_context.'
    }
  }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  // Compile pattern to RegExp. If invalid, escape regex chars and treat as literal.
  let regex: RegExp
  try {
    regex = new RegExp(pattern)
  } catch {
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    regex = new RegExp(escaped)
  }

  const files: string[] = []

  function searchRecursive(currentDir: string): void {
    const entries = readdirSync(currentDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.workspace') continue

      const fullPath = join(currentDir, entry.name)

      if (entry.isDirectory()) {
        if (
          [
            'node_modules',
            '.git',
            '.workspace',
            'scratch',
            'dist',
            'out',
            'build',
            '.next',
            '.nuxt',
            'coverage',
            '.pytest_cache',
            '__pycache__',
            '.venv',
            'venv',
            '.vscode',
            '.idea'
          ].includes(entry.name)
        ) {
          continue
        }
        searchRecursive(fullPath)
      } else if (entry.isFile()) {
        const dotIdx = entry.name.lastIndexOf('.')
        const ext = dotIdx !== -1 ? entry.name.substring(dotIdx).toLowerCase() : ''
        if (IGNORED_FILE_EXTENSIONS.has(ext) || IGNORED_FILE_NAMES.has(entry.name)) {
          continue
        }
        try {
          const stat = statSync(fullPath)
          if (stat.size > 2 * 1024 * 1024) continue // Skip files > 2MB

          const content = readFileSync(fullPath, 'utf-8')
          if (regex.test(content)) {
            files.push(fullPath)
          }
        } catch {
          // Skip binary or unreadable files
        }
      }
    }
  }

  try {
    searchRecursive(safePath)
    return {
      files,
      pattern,
      count: files.length,
      resultIntent,
      guidance:
        resultIntent === 'files_only'
          ? 'The matching file list is complete for this search scope. Do not call grepFile unless the user requested exact lines or usage context.'
          : 'Use grepFile only for matched files where exact lines or surrounding context are needed.'
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleCreateFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFile'
  const filePath = String(args.path ?? '')
  if (!filePath)
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })

  const content = String(args.content ?? '')

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot)
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: 'Project root is not available'
    })

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    const beforeExists = existsSync(safePath)
    if (existsSync(safePath)) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `File already exists at: ${filePath}. Use editFile to modify it.`,
        beforeExists,
        afterExists: true
      })
    }

    mkdirSync(dirname(safePath), { recursive: true })
    atomicWriteTextFile(safePath, content)

    return buildMutationSuccessResult({
      operation,
      path: safePath,
      changed: true,
      beforeExists,
      afterExists: existsSync(safePath),
      details: { message: `File created successfully at ${filePath}` }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

function handlePatchFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operationName = 'patchFile'
  const filePath = String(args.path ?? '')
  if (!filePath)
    return buildMutationErrorResult({
      operation: operationName,
      error: 'Parameter "path" is required'
    })

  const operation = String(args.operation ?? '')
  if (!operation) {
    return buildMutationErrorResult({
      operation: operationName,
      path: filePath,
      error: 'Parameter "operation" is required'
    })
  }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) {
    return buildMutationErrorResult({
      operation: operationName,
      path: filePath,
      error: 'Project root is not available'
    })
  }

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    const beforeExists = existsSync(safePath)
    if (!beforeExists) {
      return buildMutationErrorResult({
        operation: operationName,
        path: safePath,
        error: `File not found: ${filePath}`,
        beforeExists,
        afterExists: false
      })
    }

    const stat = statSync(safePath)
    if (stat.isDirectory()) {
      return buildMutationErrorResult({
        operation: operationName,
        path: safePath,
        error: `'${filePath}' is a directory, cannot patch it.`,
        beforeExists,
        afterExists: true
      })
    }

    const original = readFileSync(safePath, 'utf-8')

    // Resolve which occurrence to target. Defaults to 1 (first match), which
    // preserves backward compatibility for callers that omit the parameter.
    const requestedOccurrence = Number(args.occurrence)
    const occurrence =
      Number.isInteger(requestedOccurrence) && requestedOccurrence >= 1 ? requestedOccurrence : 1

    /**
     * Returns the character index of the `occurrence`-th (1-indexed) match of
     * `needle` in `haystack`, or -1 if there are fewer matches. Walks the string
     * from the start so each call is O(n) regardless of which occurrence.
     */
    const indexOfOccurrence = (haystack: string, needle: string, nth: number): number => {
      if (needle.length === 0) return -1
      let from = 0
      for (let i = 0; i < nth; i++) {
        const found = haystack.indexOf(needle, from)
        if (found === -1) return -1
        from = found + needle.length
      }
      return from - needle.length
    }

    if (operation === 'str_replace') {
      const oldStr = String(args.old_str ?? '')
      if (!oldStr) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: 'Parameter "old_str" is required for str_replace',
          beforeExists,
          afterExists: true
        })
      }
      const newStr = String(args.new_str ?? '')

      const count = original.split(oldStr).length - 1
      if (count === 0) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: `"old_str" not found in file: ${filePath}`,
          beforeExists,
          afterExists: true
        })
      }
      // Reject out-of-range occurrence so the caller knows exactly which values
      // are valid, instead of silently clamping to a wrong match.
      if (occurrence > count) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: `"old_str" matches ${count} occurrences but occurrence ${occurrence} was requested. Use occurrence 1-${count}.`,
          beforeExists,
          afterExists: true
        })
      }

      const idx = indexOfOccurrence(original, oldStr, occurrence)
      const patched = original.slice(0, idx) + newStr + original.slice(idx + oldStr.length)
      atomicWriteTextFile(safePath, patched)
      return buildMutationSuccessResult({
        operation: operationName,
        path: safePath,
        changed: true,
        beforeExists,
        afterExists: existsSync(safePath),
        details: { patchOperation: 'str_replace', replacements: 1, matchCount: count }
      })
    }

    if (operation === 'insert_after') {
      const anchorStr = String(args.anchor_str ?? '')
      if (!anchorStr) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: 'Parameter "anchor_str" is required for insert_after',
          beforeExists,
          afterExists: true
        })
      }
      const content = String(args.content ?? '')

      const count = original.split(anchorStr).length - 1
      if (count === 0) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: `"anchor_str" not found in file: ${filePath}`,
          beforeExists,
          afterExists: true
        })
      }
      if (occurrence > count) {
        return buildMutationErrorResult({
          operation: operationName,
          path: safePath,
          error: `"anchor_str" matches ${count} occurrences but occurrence ${occurrence} was requested. Use occurrence 1-${count}.`,
          beforeExists,
          afterExists: true
        })
      }

      const idx = indexOfOccurrence(original, anchorStr, occurrence)
      const insertAt = idx + anchorStr.length
      const patched = original.slice(0, insertAt) + content + original.slice(insertAt)
      atomicWriteTextFile(safePath, patched)
      return buildMutationSuccessResult({
        operation: operationName,
        path: safePath,
        changed: true,
        beforeExists,
        afterExists: existsSync(safePath),
        details: { patchOperation: 'insert_after', matchCount: count }
      })
    }

    return buildMutationErrorResult({
      operation: operationName,
      path: safePath,
      error: `Unknown operation: ${operation}. Use "str_replace" or "insert_after"`,
      beforeExists,
      afterExists: true
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation: operationName,
      path: filePath,
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

function handleEditFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'editFile'
  const filePath = String(args.path ?? '')
  if (!filePath)
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })

  const content = String(args.content ?? '')

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot)
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: 'Project root is not available'
    })

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    const beforeExists = existsSync(safePath)
    if (!beforeExists) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `File not found: ${filePath}. Use createFile to create it.`,
        beforeExists,
        afterExists: false
      })
    }

    const stat = statSync(safePath)
    if (stat.isDirectory()) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `'${filePath}' is a directory, cannot edit it.`,
        beforeExists,
        afterExists: true
      })
    }

    atomicWriteTextFile(safePath, content)

    return buildMutationSuccessResult({
      operation,
      path: safePath,
      changed: true,
      beforeExists,
      afterExists: existsSync(safePath),
      details: { message: `File updated successfully at ${filePath}` }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

// ── New tool definitions ──────────────────────────────────────────────────

const EXTRA_TOOLS: ToolDefinition[] = [
  {
    name: 'grepFile',
    description:
      'Search for a pattern inside a specific file and return matching lines with line numbers. Returns up to 50 matches with context lines — when truncated, totalMatchCount shows the real total. Use this instead of readFile when you only need to find where something occurs, not read the whole file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to search in.' },
        pattern: { type: 'string', description: 'Text or regex pattern to search for.' },
        context_lines: {
          type: 'number',
          description: 'Number of lines of context to show before/after each match (default: 2).'
        }
      },
      required: ['path', 'pattern']
    }
  },
  {
    name: 'getFileOutline',
    description:
      'Return a structural outline of a source file: top-level functions, classes, interfaces, type aliases, and exports with their line numbers. Use this to understand file structure without reading the entire file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the source file.' }
      },
      required: ['path']
    }
  },
  {
    name: 'getProjectTree',
    description:
      'Return a recursive directory tree of the project or a subdirectory. More useful than listFiles for understanding nested project structure at a glance.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Directory to start from. Defaults to project root.'
        },
        max_depth: {
          type: 'number',
          description: 'Maximum depth to recurse (default: 4, max: 8).'
        },
        include_files: {
          type: 'boolean',
          description: 'Include files in output, not just directories (default: true).'
        }
      },
      required: []
    }
  },
  {
    name: 'moveFile',
    description: 'Move or rename a file or directory within the project.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Current path of the file/directory.' },
        destination: { type: 'string', description: 'New path for the file/directory.' }
      },
      required: ['source', 'destination']
    }
  },
  {
    name: 'createFolder',
    description:
      'Create a folder within the project. Use this instead of terminal_exec mkdir. Existing folders are treated as success with changed=false.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Folder path to create.' },
        recursive: {
          type: 'boolean',
          description: 'Create parent folders as needed (default: true).'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'createFolders',
    description:
      'Create multiple folders within the project in one tool call. Prefer this for scaffolding project structures instead of calling createFolder repeatedly.',
    parameters: {
      type: 'object',
      properties: {
        folders: {
          type: 'array',
          description: 'Folders to create.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Folder path to create.' },
              recursive: {
                type: 'boolean',
                description: 'Create parent folders as needed (default: true).'
              }
            },
            required: ['path']
          }
        }
      },
      required: ['folders']
    }
  },
  {
    name: 'createFiles',
    description:
      'Create multiple files within the project in one tool call. Prefer this for greenfield scaffolding instead of many one-file createFile calls. Each item is written atomically and reports its own result.',
    parameters: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          description: 'Files to create.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'New file path.' },
              content: { type: 'string', description: 'Initial text content.' }
            },
            required: ['path', 'content']
          }
        }
      },
      required: ['files']
    }
  },
  {
    name: 'deleteFolder',
    description:
      'Delete a folder within the project. Empty folders can be deleted by default. Non-empty folders require recursive=true and explicit delete approval.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Folder path to delete.' },
        recursive: {
          type: 'boolean',
          description: 'Delete folder contents recursively. Default false.'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'deleteFile',
    description:
      'Delete a file or empty directory from the project. For non-empty directories, use deleteFolder with recursive=true instead of terminal_exec.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the file or empty directory to delete.' }
      },
      required: ['path']
    }
  }
]

// ── New handlers ──────────────────────────────────────────────────────────

function handleGrepFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  const pattern = String(args.pattern ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }
  if (!pattern) return { error: 'Parameter "pattern" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const contextLines = Math.max(0, Math.min(10, Number(args.context_lines ?? 2)))

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (!existsSync(safePath)) return { error: `File not found: ${filePath}` }
    if (statSync(safePath).isDirectory()) return { error: `'${filePath}' is a directory` }

    let regex: RegExp
    try {
      regex = new RegExp(pattern, 'g')
    } catch {
      regex = new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
    }

    const lines = readFileSync(safePath, 'utf-8').split('\n')
    const matchingLineNums = new Set<number>()

    lines.forEach((line, i) => {
      regex.lastIndex = 0
      if (regex.test(line)) matchingLineNums.add(i)
    })

    if (matchingLineNums.size === 0)
      return {
        matches: [],
        count: 0,
        totalMatchCount: 0,
        truncated: false,
        pattern,
        path: safePath
      }

    const GREP_MAX_MATCHES = 50
    const totalMatchCount = matchingLineNums.size
    let truncated = false

    // Cap matches to avoid huge responses for common patterns
    if (matchingLineNums.size > GREP_MAX_MATCHES) {
      const limited = [...matchingLineNums].sort((a, b) => a - b).slice(0, GREP_MAX_MATCHES)
      matchingLineNums.clear()
      limited.forEach((n) => matchingLineNums.add(n))
      truncated = true
    }

    // Expand with context lines
    const toInclude = new Set<number>()
    for (const ln of matchingLineNums) {
      for (let d = -contextLines; d <= contextLines; d++) {
        const idx = ln + d
        if (idx >= 0 && idx < lines.length) toInclude.add(idx)
      }
    }

    const sorted = [...toInclude].sort((a, b) => a - b)
    const matches: { line: number; content: string; is_match: boolean }[] = []
    let prev = -2
    for (const idx of sorted) {
      if (prev >= 0 && idx > prev + 1) matches.push({ line: -1, content: '---', is_match: false })
      matches.push({ line: idx + 1, content: lines[idx], is_match: matchingLineNums.has(idx) })
      prev = idx
    }

    return {
      matches,
      count: matchingLineNums.size,
      totalMatchCount,
      truncated,
      pattern,
      path: safePath
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleGetFileOutline(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (!existsSync(safePath)) return { error: `File not found: ${filePath}` }
    if (statSync(safePath).isDirectory()) return { error: `'${filePath}' is a directory` }

    const content = readFileSync(safePath, 'utf-8')
    const lines = content.split('\n')

    // Patterns for common constructs across TS/JS/Python/Go/Rust
    const patterns: { regex: RegExp; kind: string }[] = [
      { regex: /^export\s+(default\s+)?(async\s+)?function\s+(\w+)/, kind: 'function' },
      { regex: /^export\s+(abstract\s+)?class\s+(\w+)/, kind: 'class' },
      { regex: /^export\s+(type|interface)\s+(\w+)/, kind: 'type' },
      { regex: /^export\s+const\s+(\w+)\s*[:=]/, kind: 'const' },
      { regex: /^export\s+enum\s+(\w+)/, kind: 'enum' },
      { regex: /^(async\s+)?function\s+(\w+)/, kind: 'function' },
      { regex: /^class\s+(\w+)/, kind: 'class' },
      { regex: /^\s{2}(async\s+)?(\w+)\s*\(/, kind: 'method' },
      { regex: /^def\s+(\w+)/, kind: 'function' }, // Python
      { regex: /^func\s+(\w+)/, kind: 'function' }, // Go
      { regex: /^pub\s+(async\s+)?fn\s+(\w+)/, kind: 'function' } // Rust
    ]

    const symbols: { line: number; kind: string; name: string }[] = []

    lines.forEach((line, i) => {
      for (const { regex, kind } of patterns) {
        const m = line.match(regex)
        if (m) {
          // Extract name from last capture group that has a value
          const name =
            [...m].reverse().find((g, idx) => idx > 0 && g && /^\w/.test(g)) ?? m[0].trim()
          symbols.push({ line: i + 1, kind, name })
          break
        }
      }
    })

    return { path: safePath, symbols, total_lines: lines.length }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

const TREE_IGNORE = new Set([
  'node_modules',
  'node_modules.bun',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.nuxt',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.vscode',
  'target',
  'scratch',
  '.workspace'
])

function handleGetProjectTree(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const dir = String(args.directory ?? projectRoot)
  const maxDepth = Math.min(8, Math.max(1, Number(args.max_depth ?? 4)))
  const includeFiles = args.include_files !== false

  try {
    const safePath = resolveSafePath(dir, projectRoot)
    if (!existsSync(safePath)) return { error: `Directory not found: ${dir}` }

    const lines: string[] = []
    let fileCount = 0
    let dirCount = 0
    const filePaths: string[] = []

    function walk(current: string, depth: number, prefix: string) {
      if (depth > maxDepth) return
      const entries = readdirSync(current, { withFileTypes: true })
        .filter((e) => !TREE_IGNORE.has(e.name) && !e.name.startsWith('.'))
        .sort((a, b) => {
          // Dirs first, then files
          if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
          return a.name.localeCompare(b.name)
        })

      entries.forEach((entry, idx) => {
        const isLast = idx === entries.length - 1
        const connector = isLast ? '└── ' : '├── '
        const childPrefix = isLast ? prefix + '    ' : prefix + '│   '
        const fullPath = join(current, entry.name)

        if (entry.isDirectory()) {
          lines.push(`${prefix}${connector}${entry.name}/`)
          dirCount++
          walk(fullPath, depth + 1, childPrefix)
        } else if (includeFiles) {
          const dotIdx = entry.name.lastIndexOf('.')
          const ext = dotIdx !== -1 ? entry.name.substring(dotIdx).toLowerCase() : ''
          if (
            ext === '.tsbuildinfo' ||
            ext === '.map' ||
            entry.name === '.DS_Store' ||
            entry.name === '.eslintcache'
          ) {
            return
          }
          lines.push(`${prefix}${connector}${entry.name}`)
          fileCount++
          filePaths.push(fullPath.replace(projectRoot, '').replace(/^\//, ''))
        }
      })
    }

    lines.push(`${safePath.replace(projectRoot, '').replace(/^\//, '') || '.'}/`)
    walk(safePath, 1, '')

    return { tree: lines.join('\n'), dirs: dirCount, files: fileCount, filePaths }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

function handleMoveFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'moveFile'
  const src = String(args.source ?? '')
  const dst = String(args.destination ?? '')
  if (!src) return buildMutationErrorResult({ operation, error: 'Parameter "source" is required' })
  if (!dst)
    return buildMutationErrorResult({
      operation,
      path: src,
      error: 'Parameter "destination" is required'
    })

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot)
    return buildMutationErrorResult({
      operation,
      path: src,
      error: 'Project root is not available'
    })

  try {
    const safeSrc = resolveSafePath(src, projectRoot)
    const safeDst = resolveSafePath(dst, projectRoot)
    const beforeExists = existsSync(safeSrc)
    if (!beforeExists) {
      return buildMutationErrorResult({
        operation,
        path: safeSrc,
        error: `Source not found: ${src}`,
        beforeExists,
        afterExists: false,
        details: { source: safeSrc, destination: safeDst }
      })
    }
    if (existsSync(safeDst)) {
      return buildMutationErrorResult({
        operation,
        path: safeDst,
        error: `Destination already exists: ${dst}`,
        beforeExists: true,
        afterExists: true,
        details: { source: safeSrc, destination: safeDst }
      })
    }

    mkdirSync(dirname(safeDst), { recursive: true })
    renameSync(safeSrc, safeDst)
    return buildMutationSuccessResult({
      operation,
      path: safeDst,
      changed: true,
      beforeExists,
      afterExists: existsSync(safeDst),
      details: { source: safeSrc, destination: safeDst }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: src,
      error: err instanceof Error ? err.message : String(err),
      details: { source: src, destination: dst }
    })
  }
}

function handleCreateFolder(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFolder'
  const folderPath = String(args.path ?? '')
  if (!folderPath)
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) {
    return buildMutationErrorResult({
      operation,
      path: folderPath,
      error: 'Project root is not available'
    })
  }

  const recursive = args.recursive !== false

  try {
    const safePath = resolveSafePath(folderPath, projectRoot)
    const beforeExists = existsSync(safePath)

    if (beforeExists) {
      const stat = statSync(safePath)
      if (!stat.isDirectory()) {
        return buildMutationErrorResult({
          operation,
          path: safePath,
          error: `Path already exists and is not a folder: ${folderPath}`,
          beforeExists,
          afterExists: true
        })
      }

      return buildMutationSuccessResult({
        operation,
        path: safePath,
        changed: false,
        beforeExists,
        afterExists: true,
        details: { message: `Folder already exists at ${folderPath}` }
      })
    }

    mkdirSync(safePath, { recursive })

    return buildMutationSuccessResult({
      operation,
      path: safePath,
      changed: true,
      beforeExists,
      afterExists: existsSync(safePath),
      details: { recursive, message: `Folder created successfully at ${folderPath}` }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: folderPath,
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

function handleCreateFolders(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFolders'
  const folders = Array.isArray(args.folders)
    ? (args.folders as Array<Record<string, unknown>>)
    : []
  if (folders.length === 0) {
    return buildMutationErrorResult({
      operation,
      error: 'Parameter "folders" must be a non-empty array.'
    })
  }

  const results = folders.map((folder) =>
    handleCreateFolder(
      {
        path: folder.path,
        recursive: folder.recursive
      },
      context
    )
  )
  const failed = results.filter((result) => result.success === false || result.error)
  const changed = results.some((result) => result.changed === true)

  return {
    success: failed.length === 0,
    operation,
    changed,
    folders: results,
    count: results.length,
    failedCount: failed.length,
    changedCount: results.filter((result) => result.changed === true).length,
    ...(failed.length > 0
      ? { error: `${failed.length} folder(s) failed to create. See folders for details.` }
      : {})
  }
}

function handleCreateFiles(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFiles'
  const files = Array.isArray(args.files) ? (args.files as Array<Record<string, unknown>>) : []
  if (files.length === 0) {
    return buildMutationErrorResult({
      operation,
      error: 'Parameter "files" must be a non-empty array.'
    })
  }

  const results = files.map((file) =>
    handleCreateFile(
      {
        path: file.path,
        content: file.content
      },
      context
    )
  )
  const failed = results.filter((result) => result.success === false || result.error)
  const changed = results.some((result) => result.changed === true)

  return {
    success: failed.length === 0,
    operation,
    changed,
    files: results,
    count: results.length,
    failedCount: failed.length,
    changedCount: results.filter((result) => result.changed === true).length,
    ...(failed.length > 0
      ? { error: `${failed.length} file(s) failed to create. See files for details.` }
      : {})
  }
}

function handleDeleteFolder(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'deleteFolder'
  const folderPath = String(args.path ?? '')
  if (!folderPath)
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) {
    return buildMutationErrorResult({
      operation,
      path: folderPath,
      error: 'Project root is not available'
    })
  }

  const recursive = args.recursive === true

  try {
    const safePath = resolveSafePath(folderPath, projectRoot)
    if (isProtectedProjectPath(safePath, projectRoot)) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `Refusing to delete protected project path: ${folderPath}`,
        beforeExists: existsSync(safePath),
        afterExists: existsSync(safePath),
        details: { recursive }
      })
    }

    const beforeExists = existsSync(safePath)
    if (!beforeExists) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `Folder not found: ${folderPath}`,
        beforeExists,
        afterExists: false,
        details: { recursive }
      })
    }

    const stat = statSync(safePath)
    if (!stat.isDirectory()) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `'${folderPath}' is a file, not a folder. Use deleteFile instead.`,
        beforeExists,
        afterExists: true,
        details: { recursive }
      })
    }

    const entries = readdirSync(safePath)
    if (entries.length > 0 && !recursive) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `Folder is not empty: ${folderPath}. Set recursive=true to delete its contents.`,
        beforeExists,
        afterExists: true,
        details: { recursive, entryCount: entries.length }
      })
    }

    if (recursive) {
      rmSync(safePath, { recursive: true, force: false })
    } else {
      rmdirSync(safePath)
    }

    return buildMutationSuccessResult({
      operation,
      path: safePath,
      changed: true,
      beforeExists,
      afterExists: existsSync(safePath),
      details: { recursive, deletedEntryCount: entries.length }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: folderPath,
      error: err instanceof Error ? err.message : String(err),
      details: { recursive }
    })
  }
}

function handleDeleteFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'deleteFile'
  const filePath = String(args.path ?? '')
  if (!filePath)
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot)
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: 'Project root is not available'
    })

  try {
    const safePath = resolveSafePath(filePath, projectRoot)
    if (isProtectedProjectPath(safePath, projectRoot)) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `Refusing to delete protected project path: ${filePath}`,
        beforeExists: existsSync(safePath),
        afterExists: existsSync(safePath)
      })
    }

    const beforeExists = existsSync(safePath)
    if (!beforeExists) {
      return buildMutationErrorResult({
        operation,
        path: safePath,
        error: `Not found: ${filePath}`,
        beforeExists,
        afterExists: false
      })
    }

    const s = statSync(safePath)
    if (s.isDirectory()) {
      const entries = readdirSync(safePath)
      if (entries.length > 0)
        return buildMutationErrorResult({
          operation,
          path: safePath,
          error: `Directory is not empty: ${filePath}. Use deleteFolder with recursive=true for non-empty directories.`,
          beforeExists,
          afterExists: true,
          details: { type: 'directory', entryCount: entries.length }
        })
      rmdirSync(safePath)
    } else {
      unlinkSync(safePath)
    }

    return buildMutationSuccessResult({
      operation,
      path: safePath,
      changed: true,
      beforeExists,
      afterExists: existsSync(safePath),
      details: { type: s.isDirectory() ? 'directory' : 'file' }
    })
  } catch (err) {
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: err instanceof Error ? err.message : String(err)
    })
  }
}

export function registerFilesystemTools(): void {
  const allTools = [...FILESYSTEM_TOOLS, ...EXTRA_TOOLS]
  allTools.forEach((tool) => {
    switch (tool.name) {
      case 'readFile':
        toolRegistry.register(tool, handleReadFile)
        break
      case 'readFileLines':
        toolRegistry.register(tool, handleReadFileLines)
        break
      case 'listFiles':
        toolRegistry.register(tool, handleListFiles)
        break
      case 'searchCode':
        toolRegistry.register(tool, handleSearchCode)
        break
      case 'createFile':
        toolRegistry.register(tool, handleCreateFile)
        break
      case 'editFile':
        toolRegistry.register(tool, handleEditFile)
        break
      case 'patchFile':
        toolRegistry.register(tool, handlePatchFile)
        break
      case 'grepFile':
        toolRegistry.register(tool, handleGrepFile)
        break
      case 'getFileOutline':
        toolRegistry.register(tool, handleGetFileOutline)
        break
      case 'getProjectTree':
        toolRegistry.register(tool, handleGetProjectTree)
        break
      case 'moveFile':
        toolRegistry.register(tool, handleMoveFile)
        break
      case 'createFolder':
        toolRegistry.register(tool, handleCreateFolder)
        break
      case 'createFolders':
        toolRegistry.register(tool, handleCreateFolders)
        break
      case 'createFiles':
        toolRegistry.register(tool, handleCreateFiles)
        break
      case 'deleteFolder':
        toolRegistry.register(tool, handleDeleteFolder)
        break
      case 'deleteFile':
        toolRegistry.register(tool, handleDeleteFile)
        break
    }
  })
}
