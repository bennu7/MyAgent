import { readFileSync, readdirSync, existsSync, statSync } from 'fs'
import { join, resolve, normalize } from 'path'
import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'

const FILESYSTEM_TOOLS: ToolDefinition[] = [
  {
    name: 'readFile',
    description:
      'Baca isi file dari project. Gunakan ini untuk melihat kode, konfigurasi, atau file teks apapun.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path ke file. Bisa absolut atau relatif terhadap root project.'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'listFiles',
    description:
      'Tampilkan daftar file dan folder dalam sebuah direktori. Gunakan untuk menjelajahi struktur project.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Path ke direktori. Bisa absolut atau relatif terhadap root project.'
        }
      },
      required: ['directory']
    }
  },
  {
    name: 'searchCode',
    description:
      'Cari teks atau pattern di seluruh file dalam project (semua file type didukung). Berguna untuk menemukan nama fungsi, variabel, atau pola tertentu di code, config, docs, atau file apapun.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Teks atau regex pattern yang dicari.'
        },
        directory: {
          type: 'string',
          description: 'Opsional: direktori tempat pencarian. Default: root project.'
        }
      },
      required: ['pattern']
    }
  }
]

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)
  const normalizedProject = normalize(projectRoot)

  if (resolved !== normalizedProject && !resolved.startsWith(normalizedProject + '/')) {
    throw new Error(`Akses ditolak: '${inputPath}' berada di luar folder project`)
  }

  return resolved
}

function handleReadFile(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const filePath = String(args.path ?? '')
  if (!filePath) return { error: 'Parameter "path" wajib diisi' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  const safePath = resolveSafePath(filePath, projectRoot)
  if (!existsSync(safePath)) return { error: `File tidak ditemukan: ${safePath}` }

  const stat = statSync(safePath)
  if (stat.isDirectory()) {
    return { error: `'${safePath}' adalah direktori, bukan file. Gunakan listFiles.` }
  }

  const MAX_SIZE = 100 * 1024
  if (stat.size > MAX_SIZE) {
    return {
      error: `File terlalu besar (${Math.round(stat.size / 1024)} KB). Batas maksimal 100 KB.`
    }
  }

  return { content: readFileSync(safePath, 'utf-8'), path: safePath }
}

function handleListFiles(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  if (!existsSync(safePath)) return { error: `Direktori tidak ditemukan: ${safePath}` }

  const stat = statSync(safePath)
  if (!stat.isDirectory()) {
    return { error: `'${safePath}' adalah file, bukan direktori. Gunakan readFile.` }
  }

  const entries = readdirSync(safePath, { withFileTypes: true })
    .filter((e) => !e.name.startsWith('.') || e.name === '.workspace')
    .map((e) => ({
      name: e.name,
      type: e.isDirectory() ? 'directory' : 'file',
      path: join(safePath, e.name)
    }))

  return { entries, directory: safePath, count: entries.length }
}

function handleSearchCode(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const { execSync } = require('child_process')

  const pattern = String(args.pattern ?? '')
  if (!pattern) return { error: 'Parameter "pattern" wajib diisi' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  const dir = String(args.directory ?? projectRoot)
  const safePath = resolveSafePath(dir, projectRoot)

  const escapedPattern = pattern.replace(/'/g, "'\\''")

  const cmd = [
    'grep -r',
    '--exclude-dir=node_modules',
    '--exclude-dir=.git',
    '--exclude-dir=.workspace',
    '--exclude-dir=dist',
    '--exclude-dir=out',
    '--exclude-dir=build',
    '--exclude-dir=.next',
    '--exclude-dir=.nuxt',
    '--exclude-dir=coverage',
    '--exclude-dir=.pytest_cache',
    '--exclude-dir=__pycache__',
    '--exclude-dir=.venv',
    '--exclude-dir=venv',
    '--exclude-dir=.vscode',
    '--exclude-dir=.idea',
    `-l '${escapedPattern}'`,
    `"${safePath}"`,
    '2>/dev/null || true'
  ].join(' ')

  try {
    const output = execSync(cmd, {
      maxBuffer: 1024 * 1024,
      timeout: 5000
    })
      .toString()
      .trim()

    const files = output ? output.split('\n').filter(Boolean) : []
    return { files, pattern, count: files.length }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerFilesystemTools(): void {
  FILESYSTEM_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'readFile':
        toolRegistry.register(tool, handleReadFile)
        break
      case 'listFiles':
        toolRegistry.register(tool, handleListFiles)
        break
      case 'searchCode':
        toolRegistry.register(tool, handleSearchCode)
        break
    }
  })
}
