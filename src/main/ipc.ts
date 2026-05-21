import { ipcMain, dialog } from 'electron'
import db from './db'
import { getApiKey, saveApiKey } from './safe-storage'
import { conversationService } from './services/conversation-service'
import { projectService } from './services/project-service'
import { modelService } from './services/model-service'
import { customModelService } from './services/custom-model-service'
import { registerFilesystemTools } from './tools/filesystem-tools'
import { registerGitTools } from './tools/git-tools'
import { toolRegistry } from './tools/tool-registry'
import { providerGateway } from './providers/provider-gateway'
import type { Message } from './providers/types'
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  logAgentRequest,
  logToolCall,
  logToolResult,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logGeminiAPICall,
  logGeminiAPIResponse
} from './logger'

// Initialize tools
registerFilesystemTools()
registerGitTools()

// Track active executions
const activeExecutions = new Map<string, { cancelled: boolean }>()

export function registerIpcHandlers(): void {
  // ── Settings ─────────────────────────────────────────────────
  ipcMain.handle('settings:get-api-key', async (_, keyName = 'gemini-api-key') =>
    getApiKey(keyName)
  )
  ipcMain.handle('settings:set-api-key', async (_, key, keyName = 'gemini-api-key') =>
    saveApiKey(key, keyName)
  )

  // ── Terminal (placeholder) ───────────────────────────────────
  ipcMain.handle('terminal:spawn', async () => 'session-1')
  ipcMain.handle('terminal:list', async () => [])

  // ── Models ───────────────────────────────────────────────────
  ipcMain.handle('models:list', async () => {
    console.log('Fetching available models...')
    try {
      return await modelService.listModels()
    } catch (error: unknown) {
      console.error('Models list error:', error)
      throw error
    }
  })

  // ── Agent Execution ──────────────────────────────────────────
  ipcMain.handle(
    'agent:execute',
    async (event, { agentId, prompt, model, projectId, messageId }) => {
      const executionStartTime = Date.now()
      console.log(`Executing agent ${agentId} with model: ${model || 'default'}`)

      // Track this execution
      activeExecutions.set(messageId, { cancelled: false })

      try {
        const selectedModel = model
        const provider = providerGateway.getProviderForModel(selectedModel)
        if (!provider) {
          throw new Error(`No provider found for model: ${selectedModel}`)
        }

        // ── 1. Get project context ───────────────────────────────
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

        // ── 2. Build system prompt ───────────────────────────────
        let systemPrompt =
          'Kamu adalah MyAgent — AI engineering assistant yang membantu developer mengerjakan project coding.\n\n'

        if (projectPath && projectName) {
          systemPrompt += `## Project Aktif\n- Nama: ${projectName}\n- Path: ${projectPath}\n\n`

          const memoryPath = join(projectPath, '.workspace', 'memory.md')
          if (existsSync(memoryPath)) {
            const memory = readFileSync(memoryPath, 'utf-8')
            systemPrompt += `## Workspace Memory\n${memory}\n\n`
          }

          const archPath = join(projectPath, '.workspace', 'architecture.md')
          if (existsSync(archPath)) {
            const arch = readFileSync(archPath, 'utf-8')
            systemPrompt += `## Architecture\n${arch}\n\n`
          }

          systemPrompt +=
            'Gunakan tools yang tersedia untuk membaca file dan menjelajahi struktur project sesuai kebutuhan.\n'
        }

        // ── 3. Save user message ─────────────────────────────────
        if (projectId && messageId) {
          conversationService.saveMessage(projectId, agentId, 'user', prompt)
        }

        // ── 4. Load conversation history ─────────────────────────
        const messages: Message[] = []
        if (projectId && agentId) {
          const history = conversationService.loadHistory(projectId, agentId, 20)
          messages.push(
            ...history.map((h) => ({
              role: h.role as 'user' | 'assistant',
              content: h.content
            }))
          )
        }
        messages.push({ role: 'user', content: prompt })

        // ── 5. Agentic loop ──────────────────────────────────────
        const MAX_STEPS = 20
        let steps = 0
        let fullResponse = ''
        const toolCallsToSave: any[] = []

        logAgentRequest(agentId, selectedModel, prompt, systemPrompt, toolRegistry.list().length)

        const tools = toolRegistry.list()
        logGeminiAPICall(selectedModel, JSON.stringify(messages).length, tools.length)

        let response = await provider.generate({
          model: selectedModel,
          system: systemPrompt,
          messages,
          tools: tools.length > 0 ? tools : undefined
        })

        logGeminiAPIResponse(selectedModel, 0, 1, response.finishReason)

        while (steps < MAX_STEPS && response.toolCalls && response.toolCalls.length > 0) {
          // Check if execution was cancelled
          if (activeExecutions.get(messageId)?.cancelled) {
            console.log(`Agent execution cancelled at step ${steps}`)
            throw new Error('Agent execution cancelled by user')
          }

          if (steps >= MAX_STEPS - 1) {
            console.warn(`Agent reached maximum steps (${MAX_STEPS})`)
            break
          }

          // Add model response to history
          messages.push({
            role: 'assistant',
            content: response.text,
            toolCalls: response.toolCalls
          })

          // Execute tools
          const toolResults: any[] = []
          for (const tc of response.toolCalls) {
            console.log(`Tool call [step ${steps + 1}]: ${tc.name}`)
            logToolCall(agentId, steps + 1, tc.name, tc.args)

            event.sender.send('agent:tool-call', {
              step: steps + 1,
              toolName: tc.name,
              toolArgs: tc.args,
              messageId,
              status: 'executing'
            })

            const toolStartTime = Date.now()
            const result = toolRegistry.execute(tc.name, tc.args, { projectRoot: projectPath })
            const toolDuration = Date.now() - toolStartTime
            logToolResult(agentId, steps + 1, tc.name, result, toolDuration)

            event.sender.send('agent:tool-call-complete', {
              step: steps + 1,
              toolName: tc.name,
              toolArgs: tc.args,
              messageId,
              status: 'completed',
              result
            })

            toolResults.push({
              callId: tc.id,
              name: tc.name,
              result
            })

            if (projectId) {
              toolCallsToSave.push({
                id: `tool-${messageId}-${steps + 1}`,
                conversationId: messageId,
                projectId,
                agentId,
                step: steps + 1,
                toolName: tc.name,
                toolArgs: tc.args,
                toolResult: result,
                status: 'completed'
              })
            }
          }

          // Add tool results to history
          messages.push({
            role: 'tool',
            content: JSON.stringify(toolResults),
            toolResults
          })

          // Continue conversation
          logGeminiAPICall(selectedModel, JSON.stringify(messages).length, tools.length)
          response = await provider.generate({
            model: selectedModel,
            system: systemPrompt,
            messages,
            tools: tools.length > 0 ? tools : undefined
          })
          logGeminiAPIResponse(selectedModel, 0, 1, response.finishReason)

          const textLength = response.text.length
          const callCount = response.toolCalls?.length || 0
          logAIResponse(agentId, steps + 1, callCount > 0 ? 'mixed' : 'text', textLength, callCount)

          steps++
        }

        fullResponse = response.text || 'Agent completed execution'

        // ── 6. Stream response ───────────────────────────────────
        const parts = fullResponse.split(/(?<!\b\d+)(?<!\b[a-zA-Z])(?<=[.!?])(\s+)/)
        for (const part of parts) {
          if (part) {
            event.sender.send('agent:stream', { chunk: part, messageId })
            await new Promise((resolve) => setTimeout(resolve, part.trim() ? 50 : 5))
          }
        }

        // ── 7. Save assistant response ───────────────────────────
        let assistantId = ''
        if (projectId) {
          assistantId = conversationService.saveMessage(
            projectId,
            agentId,
            'assistant',
            fullResponse,
            response.usage?.inputTokens,
            response.usage?.outputTokens
          )
        }

        // ── 8. Save tool calls ───────────────────────────────────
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

        // ── 9. Send completion signal ────────────────────────────
        event.sender.send('agent:stream-end', {
          messageId,
          assistantId,
          usage: response.usage
        })

        const executionDuration = Date.now() - executionStartTime
        logAgentCompletion(agentId, steps, fullResponse.length, executionDuration)

        return { success: true, response: fullResponse, usage: response.usage }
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
      } finally {
        // Clean up execution tracking
        activeExecutions.delete(messageId)
      }
    }
  )

  ipcMain.handle('agent:stop', async (_, messageId) => {
    const execution = activeExecutions.get(messageId)
    if (execution) {
      execution.cancelled = true
      console.log(`Marked execution ${messageId} for cancellation`)
      return { success: true }
    }
    return { success: false, error: 'Execution not found' }
  })

  // ── Tool Calls ───────────────────────────────────────────────
  ipcMain.handle('tool-call:save', async (_, data) => {
    try {
      db.prepare(
        `INSERT INTO tool_calls (id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
  })

  ipcMain.handle('tool-call:list', async (_, { conversationId }) => {
    try {
      const toolCalls = db
        .prepare(
          `SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, created_at
           FROM tool_calls WHERE conversation_id = ? ORDER BY step ASC`
        )
        .all(conversationId) as any[]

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

  // ── Projects ─────────────────────────────────────────────────
  ipcMain.handle('project:list', async () => projectService.list())

  ipcMain.handle('project:create', async (_, { id, name, path }) =>
    projectService.create(id, name, path)
  )

  ipcMain.handle('project:delete', async (_, id) => {
    projectService.delete(id)
    return { success: true }
  })

  ipcMain.handle('dialog:open-directory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Pilih folder project'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // ── Conversations ────────────────────────────────────────────
  ipcMain.handle('conversation:list', async (_, { projectId, agentId, limit = 100 }) => {
    if (!projectId) return []
    return conversationService.listConversations(projectId, agentId, limit)
  })

  ipcMain.handle('conversation:save', async (_, { projectId, agentId, role, content }) => {
    conversationService.saveMessage(projectId, agentId, role, content)
    return { success: true }
  })

  ipcMain.handle('conversation:clear', async (_, { projectId, agentId }) => {
    if (!projectId) return { success: false }
    conversationService.clearHistory(projectId, agentId)
    return { success: true }
  })

  // ── Custom Models ────────────────────────────────────────────
  ipcMain.handle(
    'custom-model:add',
    async (_, { modelId, displayName, provider = 'provider-not-set' }) => {
      try {
        const model = customModelService.addCustomModel(modelId, displayName, provider)
        return { success: true, model }
      } catch (error: unknown) {
        console.error('Add custom model error:', error)
        throw error
      }
    }
  )

  ipcMain.handle('custom-model:remove', async (_, { modelId }) => {
    try {
      const success = customModelService.removeCustomModel(modelId)
      return { success }
    } catch (error: unknown) {
      console.error('Remove custom model error:', error)
      throw error
    }
  })

  ipcMain.handle('custom-model:list', async () => {
    try {
      const models = customModelService.listCustomModels()
      return { success: true, models }
    } catch (error: unknown) {
      console.error('List custom models error:', error)
      throw error
    }
  })

  // ── Database (debug) ─────────────────────────────────────────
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
}
