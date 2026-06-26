import { readFileSync, statSync, existsSync } from 'fs'
import {
  resolveSafePath,
  buildMutationSuccessResult,
  buildMutationErrorResult,
  atomicWriteTextFile
} from '../filesystem-helper'

/**
 * Handles full overwrite/edit of an existing file.
 */
export function handleEditFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operation = 'editFile'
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

/**
 * Handles targeted patch edits (str_replace / insert_after) on an existing file.
 */
export function handlePatchFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const operationName = 'patchFile'
  const filePath = String(args.path ?? '')
  if (!filePath) {
    return buildMutationErrorResult({
      operation: operationName,
      error: 'Parameter "path" is required'
    })
  }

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

    // Resolve which occurrence to target. Defaults to 1 (first match).
    const requestedOccurrence = Number(args.occurrence)
    const occurrence =
      Number.isInteger(requestedOccurrence) && requestedOccurrence >= 1 ? requestedOccurrence : 1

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
