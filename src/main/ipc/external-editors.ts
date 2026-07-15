import { shell } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { realpath } from 'fs/promises'
import { resolveEffectivePath } from '../env/effective-path'

const execFileAsync = promisify(execFile)

export interface ExternalEditorDefinition {
  id: string
  label: string
  cliAliases: string[]
  openStyle: 'vscode-goto' | 'zed-goto' | 'sublime-goto' | 'jetbrains-goto'
  /** Used for macOS `jetbrains://` URL fallback. */
  jetbrainsProduct?: string
  /** Optional guard so similarly named PATH binaries are not misclassified. */
  validateResolvedPath?: (resolvedPath: string) => boolean
}

export interface DetectedExternalEditor {
  id: string
  label: string
  cli: string
}

export const EXTERNAL_EDITOR_REGISTRY: ExternalEditorDefinition[] = [
  { id: 'code', label: 'VS Code', cliAliases: ['code'], openStyle: 'vscode-goto' },
  { id: 'cursor', label: 'Cursor', cliAliases: ['cursor'], openStyle: 'vscode-goto' },
  {
    id: 'zed',
    label: 'Zed',
    cliAliases: ['zed'],
    openStyle: 'zed-goto',
    validateResolvedPath: (resolvedPath) => /zed/i.test(resolvedPath)
  },
  {
    id: 'agy',
    label: 'Antigravity IDE',
    cliAliases: ['agy-ide', 'antigravity-ide'],
    openStyle: 'vscode-goto',
    validateResolvedPath: (resolvedPath) => /antigravity-ide|agy-ide/i.test(resolvedPath)
  },
  { id: 'subl', label: 'Sublime Text', cliAliases: ['subl'], openStyle: 'sublime-goto' },
  {
    id: 'fleet',
    label: 'Fleet',
    cliAliases: ['fleet'],
    openStyle: 'jetbrains-goto',
    jetbrainsProduct: 'fleet'
  },
  {
    id: 'idea',
    label: 'IntelliJ IDEA',
    cliAliases: ['idea'],
    openStyle: 'jetbrains-goto',
    jetbrainsProduct: 'idea'
  },
  {
    id: 'webstorm',
    label: 'WebStorm',
    cliAliases: ['webstorm'],
    openStyle: 'jetbrains-goto',
    jetbrainsProduct: 'webstorm'
  },
  {
    id: 'pycharm',
    label: 'PyCharm',
    cliAliases: ['pycharm'],
    openStyle: 'jetbrains-goto',
    jetbrainsProduct: 'pycharm'
  },
  {
    id: 'goland',
    label: 'GoLand',
    cliAliases: ['goland'],
    openStyle: 'jetbrains-goto',
    jetbrainsProduct: 'goland'
  }
]

const DETECT_CACHE_MS = 5 * 60 * 1000
let detectCache: { expiresAt: number; editors: DetectedExternalEditor[] } | null = null

/**
 * Resolves the first CLI alias that exists on PATH (`which` / `where`).
 */
async function resolveCliOnPath({
  aliases,
  validateResolvedPath,
  pathEnv
}: {
  aliases: string[]
  validateResolvedPath?: (resolvedPath: string) => boolean
  pathEnv: string
}): Promise<string | null> {
  const command = process.platform === 'win32' ? 'where' : 'which'
  const env = { ...process.env, PATH: pathEnv }

  for (const alias of aliases) {
    try {
      const { stdout } = await execFileAsync(command, [alias], { timeout: 3_000, env })
      const resolved = stdout.trim().split(/\r?\n/)[0]?.trim()
      if (!resolved) continue
      if (validateResolvedPath && !validateResolvedPath(resolved)) continue
      return alias
    } catch {
      // Try the next alias.
    }
  }

  return null
}

/**
 * Lists external editors whose CLIs are available on PATH.
 *
 * Results are cached briefly so repeated gutter clicks do not spawn many
 * `which` processes.
 */
export async function listDetectedExternalEditors(): Promise<DetectedExternalEditor[]> {
  const now = Date.now()
  if (detectCache && detectCache.expiresAt > now) {
    return detectCache.editors
  }

  const pathEnv = await resolveEffectivePath()
  const editors: DetectedExternalEditor[] = []

  for (const definition of EXTERNAL_EDITOR_REGISTRY) {
    const cli = await resolveCliOnPath({
      aliases: definition.cliAliases,
      validateResolvedPath: definition.validateResolvedPath,
      pathEnv
    })
    if (!cli) continue

    editors.push({
      id: definition.id,
      label: definition.label,
      cli
    })
  }

  detectCache = {
    editors,
    expiresAt: now + DETECT_CACHE_MS
  }

  return editors
}

/**
 * VS Code is the preferred default when installed; otherwise the first detected editor.
 */
export function resolveDefaultExternalEditorId(editors: DetectedExternalEditor[]): string | null {
  if (editors.length === 0) return null
  return editors.find((editor) => editor.id === 'code')?.id ?? editors[0].id
}

/**
 * Picks an editor for open-file, silently falling back when the requested id
 * is missing from the current detection list.
 */
export function resolveExternalEditorForOpen({
  editors,
  editorId
}: {
  editors: DetectedExternalEditor[]
  editorId?: string
}): DetectedExternalEditor | null {
  if (editors.length === 0) return null

  const requested = editorId ? editors.find((editor) => editor.id === editorId) : undefined
  if (requested) return requested

  const defaultId = resolveDefaultExternalEditorId(editors)
  return editors.find((editor) => editor.id === defaultId) ?? editors[0]
}

interface OpenWithExternalEditorInput {
  editor: DetectedExternalEditor
  projectPath: string
  absolutePath: string
  line?: number
}

interface OpenWithExternalEditorResult {
  success: boolean
  method?: string
  error?: string
}

async function openWithVscodeStyleGoto({
  editor,
  projectPath,
  absolutePath,
  line
}: OpenWithExternalEditorInput): Promise<OpenWithExternalEditorResult> {
  const lineNumber = typeof line === 'number' && line > 0 ? Math.floor(line) : undefined
  const gotoTarget = lineNumber ? `${absolutePath}:${lineNumber}` : absolutePath
  const safeProjectRoot = await realpath(projectPath)
  const pathEnv = await resolveEffectivePath()
  const env = { ...process.env, PATH: pathEnv }

  try {
    await execFileAsync(editor.cli, ['-r', '-g', gotoTarget, safeProjectRoot], {
      timeout: 8_000,
      env
    })
    return { success: true, method: editor.cli }
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

async function openWithZedGoto({
  editor,
  projectPath,
  absolutePath,
  line
}: OpenWithExternalEditorInput): Promise<OpenWithExternalEditorResult> {
  const lineNumber = typeof line === 'number' && line > 0 ? Math.floor(line) : undefined
  const safeProjectRoot = await realpath(projectPath)
  const fileArg = lineNumber ? `${absolutePath}:${lineNumber}:1` : absolutePath
  const pathEnv = await resolveEffectivePath()
  const env = { ...process.env, PATH: pathEnv }
  const attempts: string[][] = [
    ['-e', safeProjectRoot, fileArg],
    ['-n', safeProjectRoot, fileArg],
    [fileArg]
  ]

  for (const args of attempts) {
    try {
      await execFileAsync(editor.cli, args, { timeout: 8_000, env })
      return { success: true, method: editor.cli }
    } catch {
      // Try the next Zed invocation shape.
    }
  }

  return { success: false, error: `Failed to open file with ${editor.cli}` }
}

/**
 * JetBrains CLIs expect: `<launcher> <project> --line <n> <file>`.
 * Passing only the file opens LightEdit (no project context, line ignored).
 */
async function openWithJetbrainsGoto({
  editor,
  projectPath,
  absolutePath,
  line
}: OpenWithExternalEditorInput): Promise<OpenWithExternalEditorResult> {
  const lineNumber = typeof line === 'number' && line > 0 ? Math.floor(line) : undefined
  const safeProjectRoot = await realpath(projectPath)
  const pathEnv = await resolveEffectivePath()
  const env = { ...process.env, PATH: pathEnv }

  const attempts: string[][] =
    lineNumber !== undefined
      ? [
          ['nosplash', safeProjectRoot, '--line', String(lineNumber), absolutePath],
          ['nosplash', safeProjectRoot, '--line', String(lineNumber), '--column', '1', absolutePath]
        ]
      : [
          ['nosplash', safeProjectRoot, absolutePath],
          ['nosplash', safeProjectRoot]
        ]

  for (const args of attempts) {
    try {
      await execFileAsync(editor.cli, args, { timeout: 8_000, env })
      return { success: true, method: editor.cli }
    } catch {
      // Try the next JetBrains invocation shape.
    }
  }

  if (process.platform === 'darwin') {
    const product = EXTERNAL_EDITOR_REGISTRY.find(
      (entry) => entry.id === editor.id
    )?.jetbrainsProduct
    if (product) {
      try {
        const query = new URLSearchParams({
          filePath: absolutePath,
          line: String(lineNumber ?? 1),
          column: '1'
        })
        await execFileAsync('open', [`jetbrains://${product}/navigate/file?${query.toString()}`], {
          timeout: 8_000
        })
        return { success: true, method: `${product}-url` }
      } catch {
        // Fall through to the error below.
      }
    }
  }

  return { success: false, error: `Failed to open file with ${editor.cli}` }
}

async function openWithSublimeGoto({
  editor,
  absolutePath,
  line
}: OpenWithExternalEditorInput): Promise<OpenWithExternalEditorResult> {
  const lineNumber = typeof line === 'number' && line > 0 ? Math.floor(line) : undefined
  const args = lineNumber !== undefined ? [`${absolutePath}:${lineNumber}`] : [absolutePath]
  const pathEnv = await resolveEffectivePath()
  const env = { ...process.env, PATH: pathEnv }

  try {
    await execFileAsync(editor.cli, args, { timeout: 8_000, env })
    return { success: true, method: editor.cli }
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

/**
 * Opens a file in the selected external editor, reusing the project workspace when supported.
 */
export async function openFileWithExternalEditor(
  input: OpenWithExternalEditorInput
): Promise<OpenWithExternalEditorResult> {
  const definition = EXTERNAL_EDITOR_REGISTRY.find((entry) => entry.id === input.editor.id)
  if (!definition) {
    return { success: false, error: `Unknown editor: ${input.editor.id}` }
  }

  if (definition.openStyle === 'sublime-goto') {
    return openWithSublimeGoto(input)
  }

  if (definition.openStyle === 'zed-goto') {
    return openWithZedGoto(input)
  }

  if (definition.openStyle === 'jetbrains-goto') {
    return openWithJetbrainsGoto(input)
  }

  return openWithVscodeStyleGoto(input)
}

/**
 * Last-resort open when no editor CLI is available on PATH.
 */
export async function openFileWithSystemDefault(
  absolutePath: string
): Promise<OpenWithExternalEditorResult> {
  const openError = await shell.openPath(absolutePath)
  if (openError) {
    return { success: false, error: openError }
  }

  return { success: true, method: 'shell.openPath' }
}

export function clearExternalEditorDetectCache(): void {
  detectCache = null
}
