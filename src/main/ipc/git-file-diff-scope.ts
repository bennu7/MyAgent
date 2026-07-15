import type { GitChangeKind } from './git-porcelain'

export type FileDiffScope = 'untracked' | 'staged' | 'unstaged' | 'head'

interface ResolveFileDiffScopeInput {
  kind: GitChangeKind
  codes: string
  /** Legacy fallback when porcelain codes were trimmed to one character. */
  staged?: boolean
}

interface BuildFileDiffArgsInput {
  path: string
  kind: GitChangeKind
  codes: string
  staged?: boolean
}

function parsePorcelainStatuses(codes: string): { indexStatus: string; workTreeStatus: string } {
  if (codes === '??') {
    return { indexStatus: '?', workTreeStatus: '?' }
  }

  const padded = codes.padEnd(2, ' ').slice(0, 2)
  return {
    indexStatus: padded[0] ?? ' ',
    workTreeStatus: padded[1] ?? ' '
  }
}

function isActiveStatus(status: string): boolean {
  return status !== ' ' && status !== '?'
}

/**
 * Maps porcelain status codes to the single git diff scope that matches the
 * change row shown in the Changes panel.
 */
export function resolveFileDiffScope({
  kind,
  codes,
  staged = false
}: ResolveFileDiffScopeInput): FileDiffScope {
  if (kind === 'untracked') {
    return 'untracked'
  }

  const { indexStatus, workTreeStatus } = parsePorcelainStatuses(codes)
  const hasStagedChange = isActiveStatus(indexStatus)
  const hasUnstagedChange = isActiveStatus(workTreeStatus)

  if (hasStagedChange && hasUnstagedChange) {
    return 'head'
  }

  if (hasStagedChange) {
    return 'staged'
  }

  if (hasUnstagedChange) {
    return 'unstaged'
  }

  if (codes.length === 1) {
    return staged ? 'staged' : 'unstaged'
  }

  return 'head'
}

function diffModifiers(path: string): string[] {
  const modifiers: string[] = ['--no-color']
  if (/\.lockb?$/i.test(path)) {
    modifiers.push('--text')
  }
  return modifiers
}

/**
 * Builds one `git diff` argv list for the given change entry.
 */
export function buildFileDiffArgs({ path, kind, codes, staged }: BuildFileDiffArgsInput): string[] {
  if (kind === 'untracked') {
    return ['diff', '--no-index', '--no-color', '--', '/dev/null', path]
  }

  const modifiers = diffModifiers(path)
  const scope = resolveFileDiffScope({ kind, codes, staged })

  switch (scope) {
    case 'staged':
      return ['diff', '--cached', ...modifiers, '--', path]
    case 'unstaged':
      return ['diff', ...modifiers, '--', path]
    case 'head':
      return ['diff', 'HEAD', ...modifiers, '--', path]
    default:
      return ['diff', 'HEAD', ...modifiers, '--', path]
  }
}

/**
 * Optional second attempt when the primary scope returns an empty patch.
 * Keeps expand-all fast while preserving edge-case coverage.
 */
export function buildFileDiffFallbackArgs({
  path,
  kind,
  codes,
  staged
}: BuildFileDiffArgsInput): string[] | null {
  if (kind === 'untracked') {
    return null
  }

  const primaryScope = resolveFileDiffScope({ kind, codes, staged })
  if (primaryScope === 'head') {
    return null
  }

  return ['diff', 'HEAD', ...diffModifiers(path), '--', path]
}
