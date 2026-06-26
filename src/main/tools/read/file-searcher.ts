import { readFileSync, readdirSync, statSync, existsSync } from 'fs'
import { join } from 'path'
import { resolveSafePath } from '../filesystem-helper'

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

/**
 * Handles recursive code search by RegExp pattern.
 */
export function handleSearchCode(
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
  try {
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

/**
 * Handles searching for matches and surrounding lines inside a specific file.
 */
export function handleGrepFile(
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

    if (matchingLineNums.size === 0) {
      return {
        matches: [],
        count: 0,
        totalMatchCount: 0,
        truncated: false,
        pattern,
        path: safePath
      }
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
