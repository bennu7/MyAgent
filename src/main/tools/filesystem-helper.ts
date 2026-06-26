import { existsSync, realpathSync, writeFileSync, unlinkSync, renameSync } from 'fs'
import { join, resolve, dirname } from 'path'
import { randomUUID } from 'crypto'

/**
 * Resolves paths safely within the project root directory, preventing directory traversal.
 * Respects symlinks by verifying real path resolution.
 */
export function resolveSafePath(inputPath: string, projectRoot: string): string {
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

export function isProjectRootPath(path: string, projectRoot: string): boolean {
  return resolve(path) === resolve(projectRoot)
}

export function isProtectedProjectPath(path: string, projectRoot: string): boolean {
  if (isProjectRootPath(path, projectRoot)) return true
  return path === join(projectRoot, '.git') || path.startsWith(join(projectRoot, '.git') + '/')
}

export interface MutationResultInput {
  operation: string
  path?: string
  changed: boolean
  beforeExists?: boolean
  afterExists?: boolean
  details?: Record<string, unknown>
}

export interface MutationErrorInput {
  operation: string
  path?: string
  error: string
  changed?: boolean
  beforeExists?: boolean
  afterExists?: boolean
  details?: Record<string, unknown>
}

export function buildMutationSuccessResult({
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

export function buildMutationErrorResult({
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
export function atomicWriteTextFile(targetPath: string, content: string): void {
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
