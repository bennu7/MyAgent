import { readFileSync, statSync, existsSync } from 'fs'
import { resolveSafePath } from '../filesystem-helper'

const READ_LINES_MAX = 200

/**
 * Handles reading the full content of a file.
 */
export function handleReadFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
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
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Handles reading a specific line range from a file.
 */
export function handleReadFileLines(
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
