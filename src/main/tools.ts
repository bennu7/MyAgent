import { readFileSync, readdirSync, existsSync, statSync } from 'fs'
import { join, resolve, normalize } from 'path'
import { execSync } from 'child_process'
import { Type } from '@google/genai'
import type { FunctionDeclaration, Tool } from '@google/genai'

export const FILESYSTEM_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'readFile',
    description:
      'Baca isi file dari project. Gunakan ini untuk melihat kode, konfigurasi, atau file teks apapun.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: {
          type: Type.STRING,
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
      type: Type.OBJECT,
      properties: {
        directory: {
          type: Type.STRING,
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
      type: Type.OBJECT,
      properties: {
        pattern: {
          type: Type.STRING,
          description: 'Teks atau regex pattern yang dicari.'
        },
        directory: {
          type: Type.STRING,
          description: 'Opsional: direktori tempat pencarian. Default: root project.'
        }
      },
      required: ['pattern']
    }
  },
  {
    name: 'gitStatus',
    description:
      'Lihat status repository git. Menampilkan file yang berubah, staged, dan untracked.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'gitLog',
    description:
      'Lihat commit history dari repository. Menampilkan commit terbaru dengan pesan dan author.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: {
          type: Type.NUMBER,
          description: 'Jumlah commit yang ditampilkan. Default: 10'
        }
      }
    }
  },
  {
    name: 'gitDiff',
    description: 'Lihat perubahan yang belum di-commit. Menampilkan diff dari working directory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        file: {
          type: Type.STRING,
          description: 'Opsional: lihat diff untuk file tertentu saja.'
        }
      }
    }
  },
  {
    name: 'gitBranch',
    description: 'Lihat daftar branch dan branch yang sedang aktif di repository.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'gitRemote',
    description: 'Lihat informasi remote repository (origin, upstream, dll).',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  }
]

export function getFilesystemTools(): Tool[] {
  return [{ functionDeclarations: FILESYSTEM_TOOL_DECLARATIONS }]
}

function resolveSafePath(inputPath: string, projectRoot: string): string {
  const absolutePath = inputPath.startsWith('/') ? inputPath : join(projectRoot, inputPath)
  const resolved = resolve(absolutePath)
  const normalizedProject = normalize(projectRoot)

  // Security: path harus berada dalam project root
  if (resolved !== normalizedProject && !resolved.startsWith(normalizedProject + '/')) {
    throw new Error(`Akses ditolak: '${inputPath}' berada di luar folder project`)
  }

  return resolved
}

export function executeFilesystemTool(
  name: string,
  args: Record<string, unknown>,
  projectRoot: string
): Record<string, unknown> {
  try {
    switch (name) {
      case 'readFile': {
        const filePath = String(args.path ?? '')
        if (!filePath) return { error: 'Parameter "path" wajib diisi' }

        const safePath = resolveSafePath(filePath, projectRoot)
        if (!existsSync(safePath)) return { error: `File tidak ditemukan: ${safePath}` }

        const stat = statSync(safePath)
        if (stat.isDirectory()) {
          return { error: `'${safePath}' adalah direktori, bukan file. Gunakan listFiles.` }
        }

        const MAX_SIZE = 100 * 1024 // 100 KB
        if (stat.size > MAX_SIZE) {
          return {
            error: `File terlalu besar (${Math.round(stat.size / 1024)} KB). Batas maksimal 100 KB.`
          }
        }

        return { content: readFileSync(safePath, 'utf-8'), path: safePath }
      }

      case 'listFiles': {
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

      case 'searchCode': {
        const pattern = String(args.pattern ?? '')
        if (!pattern) return { error: 'Parameter "pattern" wajib diisi' }

        const dir = String(args.directory ?? projectRoot)
        const safePath = resolveSafePath(dir, projectRoot)

        const escapedPattern = pattern.replace(/'/g, "'\\''")

        // Support semua file type tanpa filter
        // Exclude common non-code directories untuk performance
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

        const output = execSync(cmd, {
          maxBuffer: 1024 * 1024,
          timeout: 5000
        })
          .toString()
          .trim()

        const files = output ? output.split('\n').filter(Boolean) : []
        return { files, pattern, count: files.length }
      }

      case 'gitStatus': {
        try {
          const output = execSync('git status --porcelain', {
            cwd: projectRoot,
            encoding: 'utf-8',
            maxBuffer: 1024 * 1024
          })
          const lines = output.trim().split('\n').filter(Boolean)
          return { status: lines, count: lines.length }
        } catch (err) {
          return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
        }
      }

      case 'gitLog': {
        try {
          const limit = Number(args.limit ?? 10)
          const output = execSync(`git log --oneline -${limit} --format="%h | %an | %ar | %s"`, {
            cwd: projectRoot,
            encoding: 'utf-8',
            maxBuffer: 1024 * 1024
          })
          const commits = output.trim().split('\n').filter(Boolean)
          return { commits, count: commits.length }
        } catch (err) {
          return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
        }
      }

      case 'gitDiff': {
        try {
          const file = args.file ? String(args.file) : undefined
          const cmd = file ? `git diff -- "${file}"` : 'git diff'
          const output = execSync(cmd, {
            cwd: projectRoot,
            encoding: 'utf-8',
            maxBuffer: 5 * 1024 * 1024
          })
          return { diff: output || 'Tidak ada perubahan' }
        } catch (err) {
          return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
        }
      }

      case 'gitBranch': {
        try {
          const output = execSync('git branch -a', {
            cwd: projectRoot,
            encoding: 'utf-8',
            maxBuffer: 1024 * 1024
          })
          const branches = output.trim().split('\n').filter(Boolean)
          return { branches, count: branches.length }
        } catch (err) {
          return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
        }
      }

      case 'gitRemote': {
        try {
          const output = execSync('git remote -v', {
            cwd: projectRoot,
            encoding: 'utf-8',
            maxBuffer: 1024 * 1024
          })
          const remotes = output.trim().split('\n').filter(Boolean)
          return { remotes, count: remotes.length }
        } catch (err) {
          return { error: 'Git repository tidak ditemukan atau git tidak terinstall' }
        }
      }

      default:
        return { error: `Tool tidak dikenal: '${name}'` }
    }
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
