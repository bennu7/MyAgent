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
      'Cari teks atau pattern di seluruh file dalam project. Berguna untuk menemukan nama fungsi, variabel, atau pola tertentu.',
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
        const cmd = [
          'grep -r',
          '--include="*.ts"',
          '--include="*.tsx"',
          '--include="*.js"',
          '--include="*.jsx"',
          '--include="*.json"',
          '--include="*.md"',
          '--include="*.html"',
          '--include="*.css"',
          '--include="*.scss"',
          '--include="*.sass"',
          '--include="*.dart"',
          '--include="*.yaml"',
          '--include="*.yml"',
          '--include="*.toml"',
          '--include="*.env"',
          '--include="*.env.*"',
          '--include="*.py"',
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

      default:
        return { error: `Tool tidak dikenal: '${name}'` }
    }
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
