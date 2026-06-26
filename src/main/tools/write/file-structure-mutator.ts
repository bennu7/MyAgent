import {
  existsSync,
  statSync,
  mkdirSync,
  renameSync,
  readdirSync,
  rmSync,
  rmdirSync,
  unlinkSync
} from 'fs'
import { dirname } from 'path'
import {
  resolveSafePath,
  isProtectedProjectPath,
  buildMutationSuccessResult,
  buildMutationErrorResult
} from '../filesystem-helper'

/**
 * Handles moving or renaming a file or directory.
 */
export function handleMoveFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'moveFile'
  const src = String(args.source ?? '')
  const dst = String(args.destination ?? '')
  if (!src) return buildMutationErrorResult({ operation, error: 'Parameter "source" is required' })
  if (!dst) {
    return buildMutationErrorResult({
      operation,
      path: src,
      error: 'Parameter "destination" is required'
    })
  }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) {
    return buildMutationErrorResult({
      operation,
      path: src,
      error: 'Project root is not available'
    })
  }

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

/**
 * Handles creating a single folder.
 */
export function handleCreateFolder(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFolder'
  const folderPath = String(args.path ?? '')
  if (!folderPath) {
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })
  }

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

/**
 * Handles creating multiple folders in one call.
 */
export function handleCreateFolders(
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

/**
 * Handles deleting a folder, enforcing protection guards.
 */
export function handleDeleteFolder(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'deleteFolder'
  const folderPath = String(args.path ?? '')
  if (!folderPath) {
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })
  }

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

/**
 * Handles deleting a single file or empty directory.
 */
export function handleDeleteFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'deleteFile'
  const filePath = String(args.path ?? '')
  if (!filePath) {
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })
  }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) {
    return buildMutationErrorResult({
      operation,
      path: filePath,
      error: 'Project root is not available'
    })
  }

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
      if (entries.length > 0) {
        return buildMutationErrorResult({
          operation,
          path: safePath,
          error: `Directory is not empty: ${filePath}. Use deleteFolder with recursive=true for non-empty directories.`,
          beforeExists,
          afterExists: true,
          details: { type: 'directory', entryCount: entries.length }
        })
      }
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
