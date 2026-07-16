import { readFileSync, readdirSync, statSync, existsSync } from 'fs'
import { join } from 'path'
import { resolveSafePath } from '../filesystem-helper'
import { rankProjectFilesBySize, TREE_IGNORE } from '../project-file-ranker'

/**
 * Handles listing one level of a directory.
 */
export function handleListFiles(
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
  try {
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
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Handles extracting symbols (classes, functions, types, etc.) from a file.
 */
export function handleGetFileOutline(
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
      { regex: /^def\s+(\w+)/, kind: 'function' },
      { regex: /^func\s+(\w+)/, kind: 'function' },
      { regex: /^pub\s+(async\s+)?fn\s+(\w+)/, kind: 'function' }
    ]

    const symbols: { line: number; kind: string; name: string }[] = []

    lines.forEach((line, i) => {
      for (const { regex, kind } of patterns) {
        const m = line.match(regex)
        if (m) {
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

/**
 * Handles printing a recursive tree representation of folders/files.
 */
export function handleGetProjectTree(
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

/**
 * Recursively scans a directory and returns the largest source files ranked by line count.
 * Designed for codebase structure audits without one getFileOutline call per file.
 */
export function handleRankFilesBySize(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    return rankProjectFilesBySize({
      projectRoot,
      directory: String(args.directory ?? ''),
      minLines: Number(args.min_lines ?? 400),
      topN: Number(args.top_n ?? 20),
      excludeTests: args.exclude_tests !== false,
      includeBytes: args.include_bytes !== false,
      extensions: args.extensions as string[] | undefined
    }) as unknown as Record<string, unknown>
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
