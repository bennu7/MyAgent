import { readFileSync, readdirSync, statSync, existsSync } from 'fs'
import { join } from 'path'
import { resolveSafePath } from './filesystem-helper'

export const TREE_IGNORE = new Set([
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

export const DEFAULT_RANK_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.swift',
  '.vue',
  '.svelte',
  '.css',
  '.scss',
  '.html',
  '.md'
]

const TEST_FILE_PATTERN = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/
const TEST_DIR_SEGMENTS = ['__tests__', '__test__']

export const MAX_RANK_SCAN_FILES = 3000

export interface RankedFileEntry {
  path: string
  lines: number
  bytes?: number
}

export interface RankProjectFilesBySizeResult {
  directory: string
  scanned_files: number
  threshold_lines: number
  large_files: RankedFileEntry[]
  total_large_files: number
  scan_truncated: boolean
  guidance: string
}

export interface RankProjectFilesBySizeInput {
  projectRoot: string
  directory?: string
  minLines?: number
  topN?: number
  excludeTests?: boolean
  includeBytes?: boolean
  extensions?: string[]
}

export function normalizeRankExtensions(extensions: unknown): string[] {
  if (!Array.isArray(extensions) || extensions.length === 0) {
    return DEFAULT_RANK_EXTENSIONS
  }
  return extensions
    .map((ext) => String(ext).trim().toLowerCase())
    .filter(Boolean)
    .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
}

export function shouldSkipRankedFile({
  relativePath,
  excludeTests
}: {
  relativePath: string
  excludeTests: boolean
}): boolean {
  if (!excludeTests) return false
  const normalized = relativePath.replace(/\\/g, '/')
  if (TEST_FILE_PATTERN.test(normalized)) return true
  return TEST_DIR_SEGMENTS.some(
    (segment) => normalized.includes(`/${segment}/`) || normalized.startsWith(`${segment}/`)
  )
}

export function countTextFileLines(filePath: string): number {
  const content = readFileSync(filePath, 'utf-8')
  return content.split('\n').length
}

/**
 * Recursively scans a directory and returns the largest source files ranked by line count.
 * Designed for codebase structure audits without one getFileOutline call per file.
 */
export function rankProjectFilesBySize(
  input: RankProjectFilesBySizeInput
): RankProjectFilesBySizeResult {
  const projectRoot = input.projectRoot
  if (!projectRoot) {
    throw new Error('Project root is not available')
  }

  const directory = input.directory ?? projectRoot
  const minLines = Math.max(1, input.minLines ?? 400)
  const topN = Math.min(50, Math.max(1, input.topN ?? 20))
  const excludeTests = input.excludeTests !== false
  const includeBytes = input.includeBytes !== false
  const extensions = normalizeRankExtensions(input.extensions)

  const safePath = resolveSafePath(directory, projectRoot)
  if (!existsSync(safePath)) {
    throw new Error(`Directory not found: ${directory}`)
  }
  if (!statSync(safePath).isDirectory()) {
    throw new Error(`'${directory}' is not a directory`)
  }

  const candidates: RankedFileEntry[] = []
  let scannedFiles = 0
  let scanTruncated = false

  function walk(current: string): void {
    if (scanTruncated) return
    const entries = readdirSync(current, { withFileTypes: true })
      .filter((entry) => !TREE_IGNORE.has(entry.name) && !entry.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name))

    for (const entry of entries) {
      if (scanTruncated) break
      const fullPath = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
        continue
      }

      scannedFiles++
      if (scannedFiles > MAX_RANK_SCAN_FILES) {
        scanTruncated = true
        break
      }

      const dotIdx = entry.name.lastIndexOf('.')
      const ext = dotIdx !== -1 ? entry.name.substring(dotIdx).toLowerCase() : ''
      if (!extensions.includes(ext)) continue
      if (ext === '.map' || ext === '.tsbuildinfo') continue

      const relativePath = fullPath
        .replace(projectRoot, '')
        .replace(/^[/\\]+/, '')
        .replace(/\\/g, '/')
      if (shouldSkipRankedFile({ relativePath, excludeTests })) continue

      const fileStat = statSync(fullPath)
      if (!fileStat.isFile()) continue

      const lines = countTextFileLines(fullPath)
      if (lines < minLines) continue

      const record: RankedFileEntry = { path: relativePath, lines }
      if (includeBytes) {
        record.bytes = fileStat.size
      }
      candidates.push(record)
    }
  }

  walk(safePath)

  candidates.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path))
  const largeFiles = candidates.slice(0, topN)
  const relativeDirectory =
    safePath
      .replace(projectRoot, '')
      .replace(/^[/\\]+/, '')
      .replace(/\\/g, '/') || '.'

  return {
    directory: relativeDirectory,
    scanned_files: scannedFiles,
    threshold_lines: minLines,
    large_files: largeFiles,
    total_large_files: candidates.length,
    scan_truncated: scanTruncated,
    guidance:
      'Use getFileOutline on the top candidates for structure detail. Avoid readFile on files above ~600 lines unless a specific region is required.'
  }
}
