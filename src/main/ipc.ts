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
import {
  logAgentRequest,
  logConversationHistory,
  logToolCall,
  logToolResult,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logGeminiAPICall,
  logGeminiAPIResponse,
  logConversationSave
} from './logger'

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

  ipcMain.handle(
    'agent:execute',
    async (event, { agentId, prompt, model, projectId, messageId }) => {
      const executionStartTime = Date.now()
      console.log(`Executing agent ${agentId} with prompt: ${prompt}, model: ${model || 'default'}`)
      try {
        const ai = createGeminiClient()
        const selectedModel = model || 'gemini-2.5-flash'

        // ── 1. Ambil data project dari DB ──────────────────────────
        let projectPath: string | null = null
        let projectName: string | null = null
        if (projectId) {
          const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as
            | { id: string; name: string; path: string }
            | undefined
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

        // ── 3b. Simpan user message ke database SEBELUM load history ──
        // Ini penting agar conversation history include pesan user terbaru
        if (projectId && messageId) {
          db.prepare(
            'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
          ).run(messageId, projectId, agentId, 'user', prompt)
          logConversationSave(projectId, agentId, messageId, 'user', prompt.length)
        }

        // ── 4. Load conversation history dari database ──────────────
        const contents: Content[] = []
        const MAX_HISTORY_MESSAGES = 20

        if (projectId && agentId) {
          const conversationHistory = db
            .prepare(
              `SELECT role, content FROM conversations 
               WHERE project_id = ? AND agent_id = ? 
               ORDER BY created_at ASC
               LIMIT ?`
            )
            .all(projectId, agentId, MAX_HISTORY_MESSAGES) as Array<{
            role: string
            content: string
          }>

          logConversationHistory(agentId, conversationHistory.length, conversationHistory.length)

          // Tambahkan setiap pesan ke contents
          // Convert role: 'assistant' → 'model' (Gemini API requirement)
          for (const msg of conversationHistory) {
            const role = msg.role === 'assistant' ? 'model' : msg.role
            contents.push({
              role: role as 'user' | 'model',
              parts: [{ text: msg.content }]
            })
          }
        }

        // Tambahkan pesan user terbaru (jika belum ada di history)
        // Ini untuk memastikan pesan user terbaru selalu ada di contents
        contents.push({ role: 'user', parts: [{ text: prompt }] })

        // Log agent request
        logAgentRequest(agentId, selectedModel, prompt, systemPrompt, tools.length)

        // ── 5. Agentic loop dengan streaming ────────────────────────
        const MAX_STEPS = 20
        let steps = 0
        let fullResponse = ''
        const toolCallsToSave: Array<{
          id: string
          conversationId: string
          projectId: string
          agentId: string
          step: number
          toolName: string
          toolArgs: Record<string, unknown>
          toolResult?: unknown
          status: 'executing' | 'completed'
        }> = []

        logGeminiAPICall(selectedModel, JSON.stringify(contents).length, tools.length)
        const apiStartTime = Date.now()
        let response = await ai.models.generateContent({
          model: selectedModel,
          contents,
          config: {
            systemInstruction: systemPrompt,
            tools: tools.length > 0 ? tools : undefined
          }
        })
        const apiResponseTime = Date.now() - apiStartTime
        logGeminiAPIResponse(
          selectedModel,
          apiResponseTime,
          response.candidates?.length || 0,
          response.candidates?.[0]?.finishReason || 'unknown'
        )

        while (steps < MAX_STEPS) {
          const functionCalls = response.functionCalls
          if (!functionCalls || functionCalls.length === 0) break

          if (steps >= MAX_STEPS - 1) {
            console.warn(`Agent reached maximum steps (${MAX_STEPS}), stopping execution`)
            break
          }

          // Tambahkan respons model (termasuk function call) ke history
          const modelContent = response.candidates?.[0]?.content
          if (modelContent) contents.push(modelContent)

          // Eksekusi semua function call, kumpulkan hasilnya
          const functionResponseParts = functionCalls.map((fc, index) => {
            const toolName = fc.name ?? ''
            const toolArgs = fc.args ?? {}
            console.log(`Tool call [step ${steps + 1}]: ${toolName}(${JSON.stringify(toolArgs)})`)
            logToolCall(agentId, steps + 1, toolName, toolArgs)

            // ── Kirim tool call event ke renderer ──────────────────
            event.sender.send('agent:tool-call', {
              step: steps + 1,
              toolName,
              toolArgs,
              messageId,
              status: 'executing'
            })

            const toolStartTime = Date.now()
            const result = executeFilesystemTool(toolName, toolArgs, projectPath!)
            const toolDuration = Date.now() - toolStartTime
            logToolResult(agentId, steps + 1, toolName, result, toolDuration)

            // ── Kirim tool call completed event ───────────────────
            event.sender.send('agent:tool-call-complete', {
              step: steps + 1,
              toolName,
              toolArgs,
              messageId,
              status: 'completed',
              result
            })

            // ── Track tool call untuk di-save ke database ──────────
            if (projectId) {
              toolCallsToSave.push({
                id: `tool-${messageId}-${steps + 1}-${index}`,
                conversationId: messageId,
                projectId,
                agentId,
                step: steps + 1,
                toolName,
                toolArgs,
                toolResult: result,
                status: 'completed'
              })
            }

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
          logGeminiAPICall(selectedModel, JSON.stringify(contents).length, tools.length)
          const nextApiStartTime = Date.now()
          response = await ai.models.generateContent({
            model: selectedModel,
            contents,
            config: {
              systemInstruction: systemPrompt,
              tools: tools.length > 0 ? tools : undefined
            }
          })
          const nextApiResponseTime = Date.now() - nextApiStartTime
          logGeminiAPIResponse(
            selectedModel,
            nextApiResponseTime,
            response.candidates?.length || 0,
            response.candidates?.[0]?.finishReason || 'unknown'
          )

          // Log AI response
          const textParts =
            response.candidates?.[0]?.content?.parts?.filter((p: any) => p.text) || []
          const functionCallParts =
            response.candidates?.[0]?.content?.parts?.filter((p: any) => p.functionCall) || []
          const responseType =
            textParts.length > 0 && functionCallParts.length > 0
              ? 'mixed'
              : functionCallParts.length > 0
                ? 'function_call'
                : 'text'
          const textLength = textParts.reduce(
            (sum: number, p: any) => sum + (p.text?.length || 0),
            0
          )
          logAIResponse(agentId, steps + 1, responseType, textLength, functionCallParts.length)

          steps++
        }

        // ── 5b. Jika response terakhir tidak ada text, minta final response ──
        // Ini terjadi ketika response terakhir hanya berisi function calls
        let lastContent = response.candidates?.[0]?.content
        if (lastContent) {
          const hasTextPart = lastContent.parts?.some((part: any) => part.text)
          if (!hasTextPart && lastContent.parts?.some((part: any) => part.functionCall)) {
            // Response terakhir hanya function calls, minta final response
            console.log('Last response hanya function calls, requesting final response...')
            contents.push(lastContent)

            // Kirim request tanpa tools untuk mendapatkan final text response
            logGeminiAPICall(selectedModel, JSON.stringify(contents).length, 0)
            const finalApiStartTime = Date.now()
            response = await ai.models.generateContent({
              model: selectedModel,
              contents,
              config: {
                systemInstruction: systemPrompt
                // Jangan kirim tools agar AI hanya bisa memberikan text response
              }
            })
            const finalApiResponseTime = Date.now() - finalApiStartTime
            logGeminiAPIResponse(
              selectedModel,
              finalApiResponseTime,
              response.candidates?.length || 0,
              response.candidates?.[0]?.finishReason || 'unknown'
            )
          }
        }

        // ── 6. Extract text response dari candidates ────────────────
        let responseText = ''
        const candidate = response.candidates?.[0]
        if (candidate?.content?.parts) {
          // Ambil semua text parts dari response
          const textParts = candidate.content.parts
            .filter((part: any) => part.text)
            .map((part: any) => part.text)
          responseText = textParts.join(' ')
        }

        // Fallback ke response.text jika tidak ada parts
        if (!responseText) {
          try {
            responseText = response.text || ''
          } catch (e) {
            // response.text might throw if there are non-text parts
            console.warn('Could not extract text from response:', e)
            responseText = ''
          }
        }

        fullResponse = responseText || 'Agent completed execution'

        // ── 7. Kirim response via streaming (chunk by sentence) ──────
        // Split response by sentences untuk streaming effect
        const sentences = fullResponse.split(/(?<=[.!?])\s+/)
        for (const sentence of sentences) {
          if (sentence.trim()) {
            event.sender.send('agent:stream', { chunk: sentence + ' ', messageId })
            // Simulate streaming delay untuk better UX
            await new Promise((resolve) => setTimeout(resolve, 50))
          }
        }

        // ── 8. Simpan assistant response ke conversations ──────────────
        // User message sudah disimpan di section 3b sebelum agent execute
        let assistantId = ''
        if (projectId) {
          assistantId = randomUUID()
          db.prepare(
            'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
          ).run(assistantId, projectId, agentId, 'assistant', fullResponse)
          logConversationSave(projectId, agentId, assistantId, 'assistant', fullResponse.length)
        }

        // ── 9. Simpan tool calls ke database (setelah conversations) ─
        if (projectId && assistantId && toolCallsToSave.length > 0) {
          const insertToolCall = db.prepare(`
            INSERT INTO tool_calls (id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const tc of toolCallsToSave) {
            insertToolCall.run(
              tc.id,
              assistantId,
              tc.projectId,
              tc.agentId,
              tc.step,
              tc.toolName,
              JSON.stringify(tc.toolArgs),
              tc.toolResult ? JSON.stringify(tc.toolResult) : null,
              tc.status
            )
          }
        }

        // ── 10. Send completion signal ───────────────────────────────
        event.sender.send('agent:stream-end', { messageId, assistantId })

        // Log completion
        const executionDuration = Date.now() - executionStartTime
        logAgentCompletion(agentId, steps, fullResponse.length, executionDuration)

        return { success: true, response: fullResponse }
      } catch (error: unknown) {
        console.error('Agent execution error:', error)
        const executionDuration = Date.now() - executionStartTime
        logAgentError(agentId, error as Error, {
          prompt: prompt.substring(0, 100),
          model,
          projectId,
          durationMs: executionDuration
        })
        throw error
      }
    }
  )

  ipcMain.handle('agent:stop', async (_, agentId) => {
    console.log(`Stopping agent ${agentId}`)
  })

  // ── Tool Call handlers ───────────────────────────────────────
  ipcMain.handle(
    'tool-call:save',
    async (
      _,
      data: {
        id: string
        conversationId: string
        projectId: string
        agentId: string
        step: number
        toolName: string
        toolArgs: Record<string, unknown>
        toolResult?: unknown
        status: 'executing' | 'completed'
      }
    ) => {
      try {
        db.prepare(
          `
        INSERT INTO tool_calls (id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
        ).run(
          data.id,
          data.conversationId,
          data.projectId,
          data.agentId,
          data.step,
          data.toolName,
          JSON.stringify(data.toolArgs),
          data.toolResult ? JSON.stringify(data.toolResult) : null,
          data.status
        )
        return { success: true }
      } catch (error: unknown) {
        console.error('Tool call save error:', error)
        throw error
      }
    }
  )

  ipcMain.handle('tool-call:list', async (_, { conversationId }: { conversationId: string }) => {
    try {
      const toolCalls = db
        .prepare(
          `
        SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, created_at
        FROM tool_calls
        WHERE conversation_id = ?
        ORDER BY step ASC
      `
        )
        .all(conversationId) as Array<{
        id: string
        conversation_id: string
        project_id: string
        agent_id: string
        step: number
        tool_name: string
        tool_args: string
        tool_result: string | null
        status: string
        created_at: string
      }>

      // Parse JSON fields
      return toolCalls.map((tc) => ({
        ...tc,
        tool_args: JSON.parse(tc.tool_args),
        tool_result: tc.tool_result ? JSON.parse(tc.tool_result) : null
      }))
    } catch (error: unknown) {
      console.error('Tool call list error:', error)
      throw error
    }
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
      // 1. Hapus tool_calls
      db.prepare('DELETE FROM tool_calls WHERE project_id = ?').run(id)

      // 2. Hapus conversations
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(id)

      // 3. Hapus artifacts
      db.prepare('DELETE FROM artifacts WHERE project_id = ?').run(id)

      // 4. Hapus project itu sendiri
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

    // Delete tool calls first (they reference conversations)
    if (agentId) {
      db.prepare(
        `
        DELETE FROM tool_calls 
        WHERE project_id = ? AND agent_id = ?
      `
      ).run(projectId, agentId)

      db.prepare('DELETE FROM conversations WHERE project_id = ? AND agent_id = ?').run(
        projectId,
        agentId
      )
    } else {
      db.prepare('DELETE FROM tool_calls WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(projectId)
    }
    return { success: true }
  })
}
