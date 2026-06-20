import { isAbsolute, relative } from 'path'
import type { ToolCall } from '../../providers/types'
import { normalizePathValue } from '../runtime/model-routing'

const FOCUSED_PATH_TOOL_ARGS: Record<string, readonly string[]> = {
  readFile: ['path'],
  readFileLines: ['path'],
  grepFile: ['path'],
  getFileOutline: ['path'],
  searchCode: ['directory'],
  listFiles: ['directory'],
  getProjectTree: ['directory'],
  createFile: ['path'],
  editFile: ['path'],
  patchFile: ['path'],
  moveFile: ['source', 'destination'],
  deleteFile: ['path']
}

/**
 * Extracts the explicit per-turn workspace scope from focus-style language.
 *
 * The returned path is project-relative. File paths are ignored because a
 * focused root must represent a directory that can resolve later relative
 * paths such as "src/services".
 */
export function extractFocusedRoot(prompt: string): string | null {
  const match = prompt.match(
    /(?:fokus|focus)\s+(?:pada|on|in)?\s*(?:(?:folder|directory)\s+)*(?:pada\s+(?:folder|directory)\s+)*[`"']?([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)/
  )
  const normalized = normalizePathValue(match?.[1] || '')
  if (!normalized || normalized.split('/').pop()?.includes('.')) return null
  return normalized
}

/**
 * Resolves a model-provided path against the focused root for the current turn.
 *
 * Paths already rooted at the focused directory are preserved. Absolute paths
 * inside the project are first converted to project-relative form so accidental
 * references such as "/project/src" cannot escape a focused subproject.
 */
export function resolvePathAgainstFocusedRoot({
  value,
  focusedRoot,
  projectRoot
}: {
  value: string
  focusedRoot?: string
  projectRoot: string
}): string {
  if (!focusedRoot) return value

  let normalized = normalizePathValue(value)
  if (!normalized || normalized === '.') return focusedRoot

  if (isAbsolute(value) && projectRoot) {
    const projectRelative = normalizePathValue(relative(projectRoot, value))
    if (!projectRelative.startsWith('..')) {
      normalized = projectRelative
    }
  }

  if (normalized === focusedRoot || normalized.startsWith(`${focusedRoot}/`)) {
    return normalized
  }

  return normalizePathValue(`${focusedRoot}/${normalized}`)
}

/**
 * Applies focused-root resolution to filesystem tool arguments before dedup,
 * governor checks, permission handling, logging, and execution.
 */
export function resolveToolCallFocusedPaths({
  toolCall,
  focusedRoot,
  projectRoot
}: {
  toolCall: ToolCall
  focusedRoot?: string
  projectRoot: string
}): ToolCall {
  const pathKeys = FOCUSED_PATH_TOOL_ARGS[toolCall.name]
  if (!focusedRoot || !pathKeys) return toolCall

  const args = { ...toolCall.args }
  let changed = false
  for (const key of pathKeys) {
    const value = args[key]
    if (typeof value !== 'string' || !value.trim()) continue
    const resolved = resolvePathAgainstFocusedRoot({ value, focusedRoot, projectRoot })
    if (resolved !== value) {
      args[key] = resolved
      changed = true
    }
  }

  return changed ? { ...toolCall, args } : toolCall
}

/**
 * Builds deterministic prompt guidance for a turn scoped to a subdirectory.
 */
export function buildFocusedRootGuidance(focusedRoot: string, useEnglish: boolean): string {
  return useEnglish
    ? `## Focused Root for This Turn\n- Path: ${focusedRoot}\n- Resolve every relative filesystem path from this focused root. For example, "src" means "${focusedRoot}/src". Do not inspect the repository-level "src" directory unless the user explicitly changes the focus.\n\n`
    : `## Root Fokus untuk Turn Ini\n- Path: ${focusedRoot}\n- Resolve setiap path filesystem relatif dari root fokus ini. Contoh: "src" berarti "${focusedRoot}/src". Jangan inspeksi direktori "src" pada root repository kecuali user secara eksplisit mengubah fokus.\n\n`
}
