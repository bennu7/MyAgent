import { ipcMain, dialog } from 'electron'
import db from './db'
import { getApiKey, saveApiKey } from './safe-storage'
import { GoogleGenAI } from '@google/genai'
import type { Content } from '@google/genai'
import https from 'https'
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import { getFilesystemTools, executeFilesystemTool } from './tools'

function createGeminiClient(): GoogleGenAI {
  const apiKey = getApiKey()
  if (!apiKey) {
    throw new Error('API key not configured')
  }
  return new GoogleGenAI({ apiKey })
}

export interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
}

const CURATED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.0-flash-preview',
  'gemini-3.1-flash-preview',
  'gemini-3.1-pro-preview',
  'gemini-2.0-pro-vision'
]

const EXCLUDE_PATTERNS = ['tts', 'veo', 'imagen', 'embedding', 'audio', 'mistral', 'llama']

function shouldExcludeModel(modelName: string): boolean {
  const lower = modelName.toLowerCase()
  return EXCLUDE_PATTERNS.some((pattern) => lower.includes(pattern))
}

function isVisionModel(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.includes('vision') || lower.includes('pro-vision')
}

function categorizeModel(name: string, supportedMethods: string[]): 'text' | 'vision' | 'unknown' {
  if (isVisionModel(name)) return 'vision'
  if (supportedMethods.includes('generateContent')) return 'text'
  return 'unknown'
}

function fetchModelsViaRest(apiKey: string): Promise<GeminiModel[]> {
  return new Promise((resolve, reject) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
    https
      .get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data)
            if (parsed.models) {
              const filteredModels: GeminiModel[] = parsed.models
                .filter((m: { name?: string; supportedGenerationMethods?: string[] }) => {
                  const modelName = m.name?.replace('models/', '') || ''
                  if (shouldExcludeModel(modelName)) return false
                  const isCurated = CURATED_MODELS.some(
                    (curated) => modelName.includes(curated) || curated.includes(modelName)
                  )
                  return isCurated && m.supportedGenerationMethods?.includes('generateContent')
                })
                .map(
                  (m: {
                    name?: string
                    description?: string
                    supportedGenerationMethods?: string[]
                  }) => {
                    const modelName = m.name || ''
                    return {
                      name: modelName,
                      displayName: modelName.replace('models/', ''),
                      description: m.description || '',
                      supportedMethods: m.supportedGenerationMethods || [],
                      type: categorizeModel(modelName, m.supportedGenerationMethods || [])
                    }
                  }
                )
                .filter((m: GeminiModel) => m.type !== 'unknown')
                .sort((a: GeminiModel, b: GeminiModel) => {
                  const aIdx = CURATED_MODELS.findIndex(
                    (c) => a.name.includes(c) || c.includes(a.name)
                  )
                  const bIdx = CURATED_MODELS.findIndex(
                    (c) => b.name.includes(c) || c.includes(b.name)
                  )
                  return aIdx - bIdx
                })
              resolve(filteredModels)
            } else {
              reject(new Error('Invalid response from API'))
            }
          } catch (e) {
            reject(e)
          }
        })
      })
      .on('error', reject)
  })
}

function initWorkspaceFolder(projectPath: string, projectName: string): void {
  const workspaceDir = join(projectPath, '.workspace')
  if (!existsSync(workspaceDir)) {
    mkdirSync(workspaceDir, { recursive: true })
  }

  const memoryFile = join(workspaceDir, 'memory.md')
  if (!existsSync(memoryFile)) {
    writeFileSync(
      memoryFile,
      `# ${projectName} — Workspace Memory\n\n> File ini digunakan agent untuk menyimpan context project.\n\n## Architecture\n\n(belum ada)\n\n## Conventions\n\n(belum ada)\n\n## Active Tasks\n\n(belum ada)\n`
    )
  }

  const archFile = join(workspaceDir, 'architecture.md')
  if (!existsSync(archFile)) {
    writeFileSync(
      archFile,
      `# ${projectName} — Architecture\n\n> Dokumen ini diisi oleh Planner agent.\n\n## Overview\n\n(belum ada)\n`
    )
  }
}

export function registerIpcHandlers(): void {
  ipcMain.handle('db:query', async (_, { sql, params }) => {
    try {
      if (sql.trim().toUpperCase().startsWith('SELECT')) {
        return db.prepare(sql).all(params || [])
      } else {
        return db.prepare(sql).run(params || [])
      }
    } catch (error: unknown) {
      console.error('DB Error:', error)
      throw error
    }
  })

  ipcMain.handle('settings:get-api-key', async () => getApiKey())
  ipcMain.handle('settings:set-api-key', async (_, key) => saveApiKey(key))
  ipcMain.handle('terminal:spawn', async () => 'session-1')
  ipcMain.handle('terminal:list', async () => [])

  ipcMain.handle('models:list', async () => {
    console.log('Fetching available models...')
    try {
      const apiKey = getApiKey()
      if (!apiKey) throw new Error('API key not configured')
      const models = await fetchModelsViaRest(apiKey)
      console.log(`Found ${models.length} models`)
      return { success: true, models }
    } catch (error: unknown) {
      console.error('Models list error:', error)
      throw error
    }
  })

  ipcMain.handle('agent:execute', async (_, { agentId, prompt, model, projectId, messageId }) => {
    console.log(`Executing agent ${agentId} with prompt: ${prompt}, model: ${model || 'default'}`)
    try {
      const ai = createGeminiClient()
      const selectedModel = model || 'gemini-2.5-flash'

      // ── 1. Ambil data project dari DB ──────────────────────────
      let projectPath: string | null = null
      let projectName: string | null = null
      if (projectId) {
        const project = db
          .prepare('SELECT * FROM projects WHERE id = ?')
          .get(projectId) as { id: string; name: string; path: string } | undefined
        if (project) {
          projectPath = project.path
          projectName = project.name
        }
      }

      // ── 2. Bangun system prompt dengan konteks project ─────────
      let systemPrompt =
        'Kamu adalah MyAgent — AI engineering assistant yang membantu developer mengerjakan project coding.\n\n'

      if (projectPath && projectName) {
        systemPrompt += `## Project Aktif\n- Nama: ${projectName}\n- Path: ${projectPath}\n\n`

        // Baca workspace memory
        const memoryPath = join(projectPath, '.workspace', 'memory.md')
        if (existsSync(memoryPath)) {
          const memory = readFileSync(memoryPath, 'utf-8')
          systemPrompt += `## Workspace Memory\n${memory}\n\n`
        }

        // Baca architecture notes
        const archPath = join(projectPath, '.workspace', 'architecture.md')
        if (existsSync(archPath)) {
          const arch = readFileSync(archPath, 'utf-8')
          systemPrompt += `## Architecture\n${arch}\n\n`
        }

        systemPrompt +=
          'Gunakan tools yang tersedia untuk membaca file dan menjelajahi struktur project sesuai kebutuhan.\n'
      }

      // ── 3. Setup tools (hanya jika ada project path) ──────────
      const tools = projectPath ? getFilesystemTools() : []

      // ── 4. Agentic loop ────────────────────────────────────────
      const contents: Content[] = [{ role: 'user', parts: [{ text: prompt }] }]
      const MAX_STEPS = 10
      let steps = 0

      let response = await ai.models.generateContent({
        model: selectedModel,
        contents,
        config: {
          systemInstruction: systemPrompt,
          tools: tools.length > 0 ? tools : undefined
        }
      })

      while (steps < MAX_STEPS) {
        const functionCalls = response.functionCalls
        if (!functionCalls || functionCalls.length === 0) break

        // Tambahkan respons model (termasuk function call) ke history
        const modelContent = response.candidates?.[0]?.content
        if (modelContent) contents.push(modelContent)

        // Eksekusi semua function call, kumpulkan hasilnya
        const functionResponseParts = functionCalls.map((fc) => {
          const toolName = fc.name ?? ''
          const toolArgs = fc.args ?? {}
          console.log(`Tool call [step ${steps + 1}]: ${toolName}(${JSON.stringify(toolArgs)})`)

          const result = executeFilesystemTool(toolName, toolArgs, projectPath!)
          return {
            functionResponse: {
              id: fc.id,
              name: toolName,
              response: result
            }
          }
        })

        // Tambahkan hasil tool sebagai giliran 'user'
        contents.push({ role: 'user', parts: functionResponseParts })

        // Lanjutkan percakapan
        response = await ai.models.generateContent({
          model: selectedModel,
          contents,
          config: {
            systemInstruction: systemPrompt,
            tools: tools.length > 0 ? tools : undefined
          }
        })

        steps++
      }

      const responseText = response.text || 'No response'

      // ── 5. Simpan pesan ke conversations ──────────────────────
      if (projectId && messageId) {
        db.prepare(
          'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
        ).run(messageId, projectId, agentId, 'user', prompt)
      }

      if (projectId) {
        const assistantId = randomUUID()
        db.prepare(
          'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
        ).run(assistantId, projectId, agentId, 'assistant', responseText)
      }

      return { success: true, response: responseText }
    } catch (error: unknown) {
      console.error('Agent execution error:', error)
      throw error
    }
  })

  ipcMain.handle('agent:stop', async (_, agentId) => {
    console.log(`Stopping agent ${agentId}`)
  })

  // ── Project handlers ─────────────────────────────────────────
  ipcMain.handle('project:list', async () => {
    return db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all()
  })

  ipcMain.handle('project:create', async (_, { id, name, path: projectPath }) => {
    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
    ).run(id, name, projectPath)
    // Buat .workspace/ folder dan template files
    initWorkspaceFolder(projectPath, name)
    return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
  })

  ipcMain.handle('project:delete', async (_, id: string) => {
    try {
      // Cascade delete: hapus semua data yang mereferensi project ini
      // 1. Hapus conversations
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(id)

      // 2. Hapus artifacts
      db.prepare('DELETE FROM artifacts WHERE project_id = ?').run(id)

      // 3. Hapus project itu sendiri
      db.prepare('DELETE FROM projects WHERE id = ?').run(id)

      return { success: true }
    } catch (error: unknown) {
      console.error('Project delete error:', error)
      throw error
    }
  })

  ipcMain.handle('dialog:open-directory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Pilih folder project'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // ── Conversation handlers ────────────────────────────────────
  ipcMain.handle('conversation:list', async (_, { projectId, agentId, limit = 100 }) => {
    if (!projectId) return []
    if (agentId) {
      return db
        .prepare(
          'SELECT * FROM conversations WHERE project_id = ? AND agent_id = ? ORDER BY created_at ASC LIMIT ?'
        )
        .all(projectId, agentId, limit)
    }
    return db
      .prepare('SELECT * FROM conversations WHERE project_id = ? ORDER BY created_at ASC LIMIT ?')
      .all(projectId, limit)
  })

  ipcMain.handle('conversation:save', async (_, { id, projectId, agentId, role, content }) => {
    db.prepare(
      'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
    ).run(id, projectId, agentId, role, content)
    return { success: true }
  })

  ipcMain.handle('conversation:clear', async (_, { projectId, agentId }) => {
    if (!projectId) return { success: false }
    if (agentId) {
      db.prepare('DELETE FROM conversations WHERE project_id = ? AND agent_id = ?').run(
        projectId,
        agentId
      )
    } else {
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(projectId)
    }
    return { success: true }
  })
}
