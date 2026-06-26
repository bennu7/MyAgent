import { existsSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import {
  resolveSafePath,
  buildMutationSuccessResult,
  buildMutationErrorResult,
  atomicWriteTextFile
} from '../filesystem-helper'

/**
 * Handles creation of a single file if it does not already exist.
 */
export function handleCreateFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'createFile'
  const filePath = String(args.path ?? '')
  if (!filePath) {
    return buildMutationErrorResult({ operation, error: 'Parameter "path" is required' })
  }

  const content = String(args.content ?? '')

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
    const beforeExists = existsSync(safePath)
    if (beforeExists) {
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

/**
 * Handles creation of multiple files in one batch call.
 */
export function handleCreateFiles(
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
