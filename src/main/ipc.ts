import { ipcMain, dialog } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import db from './db'
import { getApiKey, saveApiKey } from './safe-storage'
import { conversationService, type ConversationRow } from './services/conversation-service'
import { chatSessionService } from './services/chat-session-service'
import { projectService } from './services/project-service'
import { modelService } from './services/model-service'
import { customModelService } from './services/custom-model-service'
import {
  MANUAL_COMPACT_MIN_USAGE_RATIO,
  OUTPUT_TOKEN_RESERVE,
  tokenManager
} from './services/token-manager'
import { registerFilesystemTools } from './tools/filesystem-tools'
import { registerGitTools } from './tools/git-tools'
import { registerWebTools } from './tools/web-tools'

// Manual trigger for verbose API logging (set MYAGENT_VERBOSE_API=1 to enable full payload logs)
const VERBOSE_API = process.env.MYAGENT_VERBOSE_API === '1'
import { registerTerminalTools } from './tools/terminal-tools'
import { toolRegistry } from './tools/tool-registry'
import { providerGateway } from './providers/provider-gateway'
import {
  AGENTROUTER_SUMMARIZE_INSTRUCTION,
  prepareSourceForAgentRouterSummarize,
  sanitizeForAgentRouter,
  trimToolResultForAgentRouter
} from './providers/agentrouter-sanitize'
import { buildCompactSummaryContent } from '../../packages/shared/src/compact-summary'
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
  logProviderAPICall,
  logProviderAPIResponse
} from './logger'
import { terminalManager } from './terminal/terminal-manager'
import { randomUUID } from 'crypto'
import { classifyCommand } from './terminal/terminal-safety'

const DEFAULT_MAX_AGENT_STEPS = 50
const MIN_MAX_AGENT_STEPS = 1
const MAX_MAX_AGENT_STEPS = 100
const WEB_RESEARCH_ROUND_LIMIT = 2
const WEB_TOOL_NAMES = new Set(['webResearch', 'webFetch'])

type AgentStoppedReason = 'completed' | 'max_steps' | 'web_limit'

interface WebExecutionBudget {
  rounds: number
  seenQueries: Set<string>
  seenUrls: Set<string>
}

interface WebSourceEvidence {
  title?: string
  finalUrl?: string
  url?: string
  excerpt?: string
  snippet?: string
  facts?: Record<string, string>
}

function resolveMaxAgentSteps(value: unknown): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_AGENT_STEPS
  return Math.min(MAX_MAX_AGENT_STEPS, Math.max(MIN_MAX_AGENT_STEPS, Math.floor(parsed)))
}

function buildMaxStepsWrapUpMessage(useEnglish: boolean, maxSteps: number): string {
  if (useEnglish) {
    return (
      `Maximum tool steps reached (${maxSteps}). ` +
      'Summarize what you found so far and answer the user. Do not request or use any more tools.'
    )
  }
  return (
    `Batas maksimum tool steps tercapai (${maxSteps}). ` +
    'Ringkas temuan sejauh ini dan jawab user. Jangan minta atau gunakan tool lagi.'
  )
}

function buildWebLimitWrapUpMessage(useEnglish: boolean): string {
  if (useEnglish) {
    return (
      'The web research budget has been exhausted for this turn. ' +
      'Answer the user with the evidence you already collected. Do not request any more web tools.'
    )
  }
  return (
    'Budget riset web untuk turn ini sudah habis. ' +
    'Jawab user memakai bukti yang sudah terkumpul. Jangan minta tool web lagi.'
  )
}

function buildWebSynthesisWrapUpMessage(useEnglish: boolean): string {
  if (useEnglish) {
    return (
      'Use the web evidence you already collected and answer the user directly. ' +
      'Do not request any more tools.'
    )
  }
  return (
    'Gunakan bukti web yang sudah terkumpul lalu jawab user secara langsung. ' +
    'Jangan minta tool lagi.'
  )
}

function buildWebResearchFallbackAnswer(
  toolResults: Array<{ name: string; result: Record<string, unknown> }>,
  useEnglish: boolean
): string | null {
  const evidence: WebSourceEvidence[] = []

  for (const toolResult of toolResults) {
    if (toolResult.name === 'webResearch') {
      const sources = Array.isArray(toolResult.result.sources)
        ? (toolResult.result.sources as WebSourceEvidence[])
        : []
      evidence.push(...sources)
    } else if (toolResult.name === 'webFetch') {
      evidence.push(toolResult.result as WebSourceEvidence)
    }
  }

  if (evidence.length === 0) return null

  const lines: string[] = []
  const header = useEnglish
    ? 'Based on the web sources gathered:'
    : 'Berdasarkan sumber web yang dikumpulkan:'
  lines.push(header)
  lines.push('')

  for (const item of evidence) {
    const title = item.title || (useEnglish ? 'Unknown source' : 'Sumber tidak dikenal')
    const url = item.finalUrl || item.url || ''
    const excerpt = item.excerpt || item.snippet || ''

    const factLines: string[] = []
    if (item.facts) {
      for (const [key, value] of Object.entries(item.facts)) {
        if (value) factLines.push(`- **${key}**: ${value}`)
      }
    }

    lines.push(`### ${title}`)
    if (url) lines.push(useEnglish ? `Source: ${url}` : `Sumber: ${url}`)
    if (factLines.length > 0) {
      lines.push('')
      lines.push(...factLines)
    }
    if (excerpt && factLines.length === 0) {
      lines.push('')
      lines.push(excerpt.slice(0, 600))
    }
    lines.push('')
  }

  return lines.join('\n')
}

function buildEmptyResponseFallback(
  stoppedReason: AgentStoppedReason,
  steps: number,
  maxSteps: number
): string {
  if (stoppedReason === 'max_steps') {
    return `Reached maximum tool steps (${steps}/${maxSteps}). The agent was interrupted before finishing.`
  }
  if (stoppedReason === 'web_limit') {
    return 'The web research budget was exhausted before the agent produced a final answer.'
  }
  return 'The agent finished without a text response.'
}

function isWebToolName(name: string): boolean {
  return WEB_TOOL_NAMES.has(name)
}

function normalizeWebBudgetQuery(value: unknown): string | null {
  const query = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  return query || null
}

function normalizeWebBudgetUrl(value: unknown): string | null {
  const rawUrl = String(value ?? '').trim()
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return null
  }
}

function buildWebBudgetResult(
  useEnglish: boolean,
  detail: 'duplicate_query' | 'duplicate_url' | 'round_limit'
) {
  if (useEnglish) {
    if (detail === 'duplicate_query') {
      return {
        error: 'Duplicate web research query skipped. Synthesize the answer from existing sources.'
      }
    }
    if (detail === 'duplicate_url') {
      return { error: 'Duplicate web source skipped. Synthesize the answer from existing sources.' }
    }
    return {
      error: 'Web research round limit reached. Synthesize the answer from existing sources.'
    }
  }

  if (detail === 'duplicate_query') {
    return { error: 'Query web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  if (detail === 'duplicate_url') {
    return { error: 'URL web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  return { error: 'Batas ronde riset web tercapai. Susun jawaban dari sumber yang sudah ada.' }
}

function dedupeToolCallsInResponse<T extends { name: string; args: Record<string, unknown> }>(
  toolCalls: T[]
): T[] {
  const accepted: T[] = []
  let handledWebResearch = false
  const seenWebFetchUrls = new Set<string>()

  for (const toolCall of toolCalls) {
    if (toolCall.name === 'webResearch') {
      if (handledWebResearch) continue
      handledWebResearch = true
      accepted.push(toolCall)
      continue
    }

    if (toolCall.name === 'webFetch') {
      const normalizedUrl = normalizeWebBudgetUrl(toolCall.args?.url)
      if (normalizedUrl && seenWebFetchUrls.has(normalizedUrl)) continue
      if (normalizedUrl) {
        seenWebFetchUrls.add(normalizedUrl)
      }
    }

    accepted.push(toolCall)
  }

  return accepted
}

// Initialize tools
registerFilesystemTools()
registerGitTools()
registerWebTools()
registerTerminalTools()

// Clean up any active sessions from previous runs/crashes
try {
  db.prepare(
    "UPDATE terminal_sessions SET status = 'ended', ended_at = ? WHERE status = 'active'"
  ).run(new Date().toISOString())
} catch (e) {
  console.error('Failed to clean up active terminal sessions on startup:', e)
}

// Track active executions
const activeExecutions = new Map<string, { cancelled: boolean }>()

// Track pending agent tool execution approvals
const pendingApprovals = new Map<
  string,
  (res: { approved: boolean; alwaysAllow?: boolean }) => void
>()

async function loadAvailableModels(): Promise<any[]> {
  try {
    const result = await modelService.listModels()
    return result.success && Array.isArray(result.models) ? result.models : []
  } catch (error) {
    console.warn('Failed to load models for token sizing:', error)
    return []
  }
}

function buildSystemPrompt(
  projectId?: string,
  providerId?: string
): {
  systemPrompt: string
  projectPath: string | null
} {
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

  const useEnglish = providerId === 'agentrouter'

  let systemPrompt = useEnglish
    ? 'You are MyAgent — an AI engineering assistant that helps developers work on coding projects.\n\n'
    : 'Kamu adalah MyAgent — AI engineering assistant yang membantu developer mengerjakan project coding.\n\n'

  if (projectPath && projectName) {
    if (useEnglish) {
      systemPrompt += `## Active Project\n- Name: ${projectName}\n- Path: ${projectPath}\n\n`
    } else {
      systemPrompt += `## Project Aktif\n- Nama: ${projectName}\n- Path: ${projectPath}\n\n`
    }

    // Suntikkan informasi sesi terminal aktif secara dinamis
    const activeSessions = terminalManager.list(projectId)
    if (activeSessions.length > 0) {
      if (useEnglish) {
        systemPrompt += `## Active Terminal Sessions\n`
        activeSessions.forEach((s) => {
          systemPrompt += `- Session ID: \`${s.id}\` (Title: "${s.title}", Shell: "${s.shell}", Cwd: "${s.cwd}")\n`
        })
        systemPrompt += `\n`
      } else {
        systemPrompt += `## Sesi Terminal Aktif\n`
        activeSessions.forEach((s) => {
          systemPrompt += `- Sesi ID: \`${s.id}\` (Judul: "${s.title}", Shell: "${s.shell}", Cwd: "${s.cwd}")\n`
        })
        systemPrompt += `\n`
      }
    }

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

    const toolGuidance = useEnglish
      ? [
          'Use available tools to read files and explore the project structure as needed.',
          'Prefer readFile and searchCode over shell commands such as cat or grep.',
          'Use terminal tools only when a shell is truly required; avoid interactive back-and-forth.',
          'Do NOT call terminal_read_output or terminal_send_input immediately after terminal_exec, because terminal_exec already returns the full command execution output and terminal prompt status.',
          'If the user asks for current/public information, official documentation, release notes, pricing, or version-specific facts, use webResearch first and use webFetch only when an exact URL is already known.',
          'Prefer official vendor domains when the user asks for official documentation, then cite source URLs in your final answer.',
          'Do not claim internet is unavailable unless web tools fail; if they fail, state the exact failure briefly.',
          'Respond in the same language the user uses.',
          'When asked which LLM you use, say only that you run the model configured for this session. Do not name vendors, routing hosts, or edition strings.',
          'When responding to queries seeking public/web information (such as through webResearch or general knowledge), do not mix, infer, or mention details from the local project context (such as the active project name, path, local folder names, or files) unless the user explicitly asks about the active project.',
          'If the active terminal session is inside an interactive database CLI (e.g. psql, mysql, sqlite3, indicated by isInteractivePrompt: true and currentPrompt ending in =>, =#, or sqlite>), you must send raw SQL queries or backslash commands directly to the terminal, and NEVER wrap them in shell commands (like psql -c ...), pipes, or subshells, nor append shell helpers (like echo or &&). To run shell commands again, you must first exit the interactive CLI (e.g. sending \\q for postgres or .quit for sqlite), read output to confirm you are back to the system shell (e.g. prompt ends in % or $), and then run your shell commands.',
          'To execute commands or queries in the terminal (even inside an interactive database CLI like psql), always use terminal_exec because it automatically submits the command and waits for the prompt. Never use terminal_send_input to run commands/queries (as it does not automatically press Enter); only use terminal_send_input for single raw character inputs like confirmations (y/n) or terminal signals (e.g. \\u0003 for Ctrl+C).',
          'If a terminal command requires immediate manual user interaction (such as typing a password or confirmation, e.g. mysql -u root -p or sudo), or if the user asks you to just run/start a command for them to complete manually, set the timeout parameter in terminal_exec to a very low value (e.g. 1000 to 2000 milliseconds) so that the tool returns control to the user immediately after sending the command.'
        ].join('\n')
      : [
          'Gunakan tools yang tersedia untuk membaca file dan menjelajahi struktur project sesuai kebutuhan.',
          'Utamakan readFile dan searchCode daripada perintah shell seperti cat atau grep.',
          'Gunakan terminal tools hanya jika shell benar-benar diperlukan; hindari interaksi bolak-balik.',
          'JANGAN memanggil terminal_read_output atau terminal_send_input segera setelah terminal_exec, karena terminal_exec sudah mengembalikan hasil output eksekusi perintah dan status prompt terminal secara lengkap.',
          'Jika user meminta informasi publik/terkini, dokumentasi resmi, release notes, pricing, atau fakta spesifik versi, gunakan webResearch terlebih dulu dan gunakan webFetch hanya jika URL-nya sudah pasti.',
          'Untuk permintaan dokumentasi resmi, prioritaskan domain vendor resmi lalu sertakan URL sumber di jawaban akhir.',
          'Jangan mengklaim internet tidak tersedia kecuali web tools gagal; jika gagal, jelaskan error singkatnya.',
          'Saat menjawab pertanyaan yang mencari informasi publik/riset web (seperti melalui webResearch atau pengetahuan umum), jangan mencampur, menyimpulkan, atau menyebutkan detail dari konteks project lokal (seperti nama project aktif, path/jalur direktori, nama folder lokal, atau file) kecuali jika user secara eksplisit menanyakan tentang project aktif tersebut.',
          'Jika sesi terminal berada di dalam database CLI interaktif (misalnya psql, mysql, sqlite3, ditandai dengan isInteractivePrompt: true dan currentPrompt berakhiran =>, =#, atau sqlite>), kirimkan query SQL mentah atau perintah backslash secara langsung ke terminal, dan JANGAN PERNAH membungkusnya dengan perintah shell (seperti psql -c ...), pipe, atau subshell, serta jangan menambahkan pembantu shell (seperti echo atau &&). Untuk menjalankan perintah shell kembali, Anda harus keluar dari CLI interaktif terlebih dahulu (misalnya mengirim \\q untuk postgres atau .quit untuk sqlite), baca output untuk memastikan Anda sudah kembali ke shell sistem (misalnya prompt berakhiran % atau $), lalu jalankan perintah shell Anda.',
          'Untuk mengeksekusi perintah atau query di terminal (bahkan di dalam database CLI interaktif seperti psql), selalu gunakan terminal_exec karena tool ini otomatis mengirimkan Enter dan menunggu prompt kembali. Jangan pernah menggunakan terminal_send_input untuk menjalankan perintah/query (karena tidak mengirimkan Enter otomatis); gunakan terminal_send_input hanya untuk masukan karakter tunggal mentah seperti konfirmasi (y/n) atau sinyal terminal (seperti \\u0003 untuk Ctrl+C).',
          'If a terminal command requires immediate manual user interaction (such as typing a password or confirmation, e.g. mysql -u root -p or sudo), or if the user asks you to just run/start a command for them to complete manually, set the timeout parameter in terminal_exec to a very low value (e.g. 1000 to 2000 milliseconds) so that the tool returns control to the user immediately after sending the command.'
        ].join('\n')

    systemPrompt += `${toolGuidance}\n`
  }

  return { systemPrompt, projectPath }
}

function parseToolArgs(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return {}
    }
  }
  return value as Record<string, unknown>
}

function parseToolResult(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return { result: value }
    }
  }
  return value as Record<string, unknown>
}

function loadToolCallsForConversation(conversationId: string): any[] {
  return db
    .prepare(
      `SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, created_at
       FROM tool_calls WHERE conversation_id = ? AND status != ? ORDER BY step ASC, created_at ASC`
    )
    .all(conversationId, 'archived') as any[]
}

function rehydrateHistory(history: ConversationRow[]): Message[] {
  const messages: Message[] = []

  for (const row of history) {
    if (row.role === 'assistant') {
      const toolCalls = loadToolCallsForConversation(row.id)
      const steps = new Map<number, any[]>()
      for (const toolCall of toolCalls) {
        const step = Number(toolCall.step || 0)
        steps.set(step, [...(steps.get(step) || []), toolCall])
      }

      for (const groupedCalls of steps.values()) {
        messages.push({
          role: 'assistant',
          content: '',
          toolCalls: groupedCalls.map((tc) => ({
            id: String(tc.id),
            name: String(tc.tool_name),
            args: parseToolArgs(tc.tool_args)
          }))
        })
        const toolResults = groupedCalls.map((tc) => ({
          callId: String(tc.id),
          name: String(tc.tool_name),
          result: parseToolResult(tc.tool_result)
        }))
        messages.push({
          role: 'tool',
          content: JSON.stringify(toolResults),
          toolResults
        })
      }
    }

    if (row.role === 'user' || row.role === 'assistant') {
      messages.push({
        role: row.role as 'user' | 'assistant',
        content: row.content
      })
    }
  }

  return messages
}

function trimMessagesToBudget(
  messages: Message[],
  systemPrompt: string,
  tools: any[],
  budget: number
): Message[] {
  const trimmed = [...messages]
  while (
    trimmed.length > 1 &&
    tokenManager.estimateRequestTokens({ system: systemPrompt, messages: trimmed, tools }) > budget
  ) {
    trimmed.shift()
  }
  return trimmed
}

async function summarizeRows(
  rows: ConversationRow[],
  selectedModel: string
): Promise<{ summary: string | null; lastError?: string }> {
  const provider = providerGateway.getProviderForModel(selectedModel)
  if (!provider) {
    return {
      summary: null,
      lastError: `No provider mapped for model "${selectedModel}". Select a model from the model dropdown.`
    }
  }
  if (!provider.isConfigured()) {
    return {
      summary: null,
      lastError: `API key for ${provider.name} is not configured. Open Settings and add the key for your active model.`
    }
  }

  const rawSource = rows
    .map((row) => `${row.role.toUpperCase()}:\n${row.content}`)
    .join('\n\n---\n\n')
    .slice(0, 60000)

  const isAgentRouter = provider.id === 'agentrouter'

  const summarizerSystem = isAgentRouter
    ? undefined
    : 'Summarize the following conversation history for an engineering assistant context. Retain technical decisions, important files, tool results, bugs, and next steps. Return only a concise summary.'

  const messages: Message[] = isAgentRouter
    ? [
        {
          role: 'user',
          content: `${sanitizeForAgentRouter(AGENTROUTER_SUMMARIZE_INSTRUCTION)}\n\n---\n\n${prepareSourceForAgentRouterSummarize(rawSource)}`
        }
      ]
    : [{ role: 'user', content: rawSource }]

  try {
    const response = await provider.generate({
      model: selectedModel,
      system: summarizerSystem,
      messages
    })
    if (response.text.trim()) {
      return { summary: response.text.trim() }
    }
    return {
      summary: null,
      lastError: `Empty summary from ${provider.name} (${selectedModel}).`
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn(`Summarizer failed for ${provider.id}/${selectedModel}:`, error)
    return { summary: null, lastError: message }
  }
}

async function prepareMessagesWithinBudget({
  event,
  messageId,
  projectId,
  agentId,
  sessionId,
  selectedModel,
  systemPrompt,
  history,
  prompt,
  tools,
  availableModels
}: {
  event: IpcMainInvokeEvent
  messageId: string
  projectId?: string
  agentId: string
  sessionId?: string
  selectedModel: string
  systemPrompt: string
  history: ConversationRow[]
  prompt: string
  tools: any[]
  availableModels: any[]
}): Promise<Message[]> {
  const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
  const budget = tokenManager.getTokenBudget(contextLimit)
  let messages = [...rehydrateHistory(history), { role: 'user' as const, content: prompt }]

  if (tokenManager.estimateRequestTokens({ system: systemPrompt, messages, tools }) <= budget) {
    return messages
  }

  event.sender.send('agent:compressing', {
    messageId,
    status: 'started',
    contextLimit,
    reserve: OUTPUT_TOKEN_RESERVE,
    sessionId
  })

  if (projectId && sessionId) {
    const candidates = history
      .filter((row) => row.is_summary !== 1 && row.role !== 'tool')
      .slice(0, Math.max(0, history.length - 8))

    if (candidates.length > 0) {
      const { summary } = await summarizeRows(candidates, selectedModel)
      if (summary) {
        const oldestCreatedAt = candidates[0].created_at
        const summaryId = conversationService.saveMessage(
          sessionId,
          projectId,
          agentId,
          'assistant',
          buildCompactSummaryContent(summary, candidates.length),
          undefined,
          undefined,
          true
        )
        db.prepare('UPDATE conversations SET created_at = ? WHERE id = ?').run(
          oldestCreatedAt,
          summaryId
        )
        conversationService.archiveMessages(candidates.map((row) => row.id))

        const refreshedHistory = conversationService.loadHistory(sessionId, 100)
        messages = [
          ...rehydrateHistory(refreshedHistory),
          { role: 'user' as const, content: prompt }
        ]
      }
    }
  }

  const finalMessages = trimMessagesToBudget(messages, systemPrompt, tools, budget)
  event.sender.send('agent:compressed', {
    messageId,
    status: 'completed',
    estimatedTokens: tokenManager.estimateRequestTokens({
      system: systemPrompt,
      messages: finalMessages,
      tools
    }),
    contextLimit,
    sessionId
  })

  return finalMessages
}

export function registerIpcHandlers(): void {
  // ── Settings ─────────────────────────────────────────────────
  ipcMain.handle('settings:get-api-key', async (_, keyName = 'gemini-api-key') =>
    getApiKey(keyName)
  )
  ipcMain.handle('settings:set-api-key', async (_, key, keyName = 'gemini-api-key') =>
    saveApiKey(key, keyName)
  )
  ipcMain.handle('settings:test-api-key', async (_, providerId: string, key: string) => {
    if (!key || !key.trim()) {
      return { success: false, message: 'API Key is required.' }
    }
    try {
      const providerUrls: Record<
        string,
        { url: string; model: string; headers?: Record<string, string> }
      > = {
        agentrouter: {
          url: 'https://agentrouter.org/v1/chat/completions',
          model: 'deepseek-v4-flash',
          headers: {
            Originator: 'codex_cli_rs',
            'User-Agent': 'codex_cli_rs/0.101.0 (Mac OS 26.0.1; arm64) Apple_Terminal/464',
            Version: '0.101.0'
          }
        },
        openrouter: {
          url: 'https://openrouter.ai/api/v1/chat/completions',
          model: '__from_db__'
        },
        openai: {
          url: 'https://api.openai.com/v1/chat/completions',
          model: 'gpt-4o-mini'
        },
        exa: {
          url: 'https://api.exa.ai/search',
          model: 'search'
        },
        opencode: {
          url: 'https://opencode.ai/zen/v1/chat/completions',
          model: '__from_db__'
        },
        gemini: {
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
          model: 'gemini-2.5-flash'
        }
      }

      const conf = providerUrls[providerId]
      if (!conf) {
        return {
          success: false,
          message: `Provider "${providerId}" does not support API key testing.`
        }
      }

      // Resolve model: for opencode/openrouter, use first saved custom model from SQLite
      let model = conf.model
      if (model === '__from_db__') {
        const customModels = customModelService
          .listCustomModels()
          .filter((m) => m.provider === providerId)
        if (customModels.length === 0) {
          const name = providerId === 'opencode' ? 'OpenCode' : 'OpenRouter'
          return {
            success: false,
            message: `Please add at least one model for ${name} in Custom Models before testing.`
          }
        }
        model = customModels[0].model_id
      }

      const extraHeaders: Record<string, string> = conf.headers || {}
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...extraHeaders
      }

      // Gemini uses query param, others use Bearer
      let url = conf.url
      const isGemini = providerId === 'gemini'
      const isExa = providerId === 'exa'
      if (isGemini) {
        url = `${conf.url}?key=${encodeURIComponent(key)}`
      } else {
        headers['Authorization'] = `Bearer ${key}`
        headers['x-api-key'] = key
      }

      // Build request body
      const body: Record<string, unknown> = isGemini
        ? { contents: [{ parts: [{ text: 'p' }] }] }
        : isExa
          ? { query: 'test connection', numResults: 1 }
          : {
              model,
              messages: [{ role: 'user', content: 'p' }],
              max_tokens: 1
            }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      })

      if (response.ok) {
        return { success: true, message: 'Connection successful! API key is valid.' }
      }

      const errorText = await response.text().catch(() => '')
      return {
        success: false,
        message:
          errorText.length > 200
            ? `HTTP ${response.status}: Invalid API key.`
            : `HTTP ${response.status}: ${errorText}`
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error'
      return { success: false, message: msg }
    }
  })
  ipcMain.handle('settings:get-setting', async (_, key) => {
    try {
      const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
        | { value: string }
        | undefined
      return row ? row.value : null
    } catch (error) {
      console.error(`Failed to get setting ${key}:`, error)
      return null
    }
  })
  ipcMain.handle('settings:set-setting', async (_, key, value) => {
    try {
      db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)
      return { success: true }
    } catch (error) {
      console.error(`Failed to set setting ${key}:`, error)
      throw error
    }
  })

  // ── Terminal ─────────────────────────────────────────────────
  ipcMain.handle('terminal:spawn', async (event, request) => {
    try {
      return terminalManager.spawn(request, event.sender)
    } catch (err: any) {
      console.error('Failed to spawn PTY session:', err)
      throw err
    }
  })

  ipcMain.handle('terminal:list', async (_, { projectId } = {}) => {
    return terminalManager.list(projectId)
  })

  ipcMain.handle('terminal:attach', async (event, { sessionId }) => {
    return terminalManager.attach(sessionId, event.sender)
  })

  ipcMain.on('terminal:write', (_, { sessionId, data }) => {
    try {
      terminalManager.write(sessionId, data)
    } catch (err) {
      console.error(`Failed to write to session ${sessionId}:`, err)
    }
  })

  ipcMain.on('terminal:resize', (_, { sessionId, cols, rows }) => {
    terminalManager.resize(sessionId, cols, rows)
  })

  ipcMain.handle('terminal:kill', async (_, { sessionId }) => {
    return terminalManager.kill(sessionId)
  })

  ipcMain.handle('terminal:rename', async (_, { sessionId, title }) => {
    try {
      terminalManager.rename(sessionId, title)
      return { success: true }
    } catch (err) {
      console.error(`Failed to rename terminal session ${sessionId}:`, err)
      throw err
    }
  })

  ipcMain.handle('terminal:read-output', async (_, { sessionId, lines }) => {
    return terminalManager.readOutput(sessionId, lines)
  })

  // ── Models ───────────────────────────────────────────────────
  ipcMain.handle('models:list', async () => {
    try {
      return await modelService.listModels()
    } catch (error: unknown) {
      console.error('[models:list] Error:', error)
      throw error
    }
  })

  ipcMain.handle('token:get-session-base-size', async (_, { sessionId, model }) => {
    const sessionRow = db
      .prepare('SELECT project_id FROM chat_sessions WHERE id = ?')
      .get(sessionId) as { project_id: string } | undefined
    const projectId = sessionRow?.project_id
    const providerId = providerGateway.getProviderIdForModel(model)
    const { systemPrompt } = buildSystemPrompt(projectId, providerId ?? undefined)
    const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
    const messages = rehydrateHistory(history)
    const tools = toolRegistry.list()
    const availableModels = await loadAvailableModels()
    const contextLimit = tokenManager.getModelContextLimit(model, availableModels)
    const baseTokens = tokenManager.estimateRequestTokens({ system: systemPrompt, messages, tools })

    return {
      success: true,
      baseTokens,
      contextLimit,
      budget: tokenManager.getTokenBudget(contextLimit),
      reserve: OUTPUT_TOKEN_RESERVE
    }
  })

  ipcMain.handle('token:estimate', async (_, text: string) => ({
    success: true,
    tokens: tokenManager.estimateTokens(text || '')
  }))

  // ── Agent Execution ──────────────────────────────────────────
  ipcMain.handle(
    'agent:execute',
    async (
      event,
      { agentId, prompt, model, projectId, messageId, sessionId, maxSteps: maxStepsInput }
    ) => {
      const executionStartTime = Date.now()
      console.log(
        `Executing agent ${agentId} with model: ${model || 'default'} for session: ${sessionId}`
      )

      // Track this execution
      activeExecutions.set(messageId, { cancelled: false })

      try {
        const selectedModel = model
        const provider = providerGateway.getProviderForModel(selectedModel)
        if (!provider) {
          throw new Error(`No provider found for model: ${selectedModel}`)
        }

        // ── 1. Build project-aware system prompt ─────────────────
        const { systemPrompt, projectPath } = buildSystemPrompt(projectId, provider.id)

        // ── 2. Load history before saving current prompt ─────────
        const tools = toolRegistry.list()
        const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
        const availableModels = await loadAvailableModels()
        let messages: Message[] = await prepareMessagesWithinBudget({
          event,
          messageId,
          projectId,
          agentId,
          sessionId,
          selectedModel,
          systemPrompt,
          history,
          prompt,
          tools,
          availableModels
        })

        // ── 3. Save user message after payload is built ──────────
        if (projectId && messageId && sessionId) {
          conversationService.saveMessage(
            sessionId,
            projectId,
            agentId,
            'user',
            prompt,
            undefined,
            undefined,
            false,
            undefined,
            messageId
          )
        }

        // ── 5. Agentic loop ──────────────────────────────────────
        const maxSteps = resolveMaxAgentSteps(maxStepsInput)
        const useEnglishPrompt = provider.id === 'agentrouter'
        let steps = 0
        let stoppedReason: AgentStoppedReason = 'completed'
        let fullResponse = ''
        const toolCallsToSave: any[] = []
        const webBudget: WebExecutionBudget = {
          rounds: 0,
          seenQueries: new Set<string>(),
          seenUrls: new Set<string>()
        }
        let lastToolResultsForFallback: Array<{ name: string; result: Record<string, unknown> }> =
          []

        logAgentRequest(agentId, selectedModel, prompt, systemPrompt, toolRegistry.list().length)
        if (activeExecutions.get(messageId)?.cancelled) {
          throw new Error('Agent execution cancelled by user')
        }
        const generateWithLogging = async (
          requestMessages: Message[],
          requestTools?: typeof tools
        ) => {
          const toolCount = requestTools?.length || 0
          const contentLength = JSON.stringify(requestMessages).length
          logProviderAPICall(provider.id, selectedModel, contentLength, toolCount, {
            verbose: VERBOSE_API
          })
          const providerStartedAt = Date.now()
          try {
            const providerResponse = await provider.generate({
              model: selectedModel,
              system: systemPrompt,
              messages: requestMessages,
              tools: requestTools && requestTools.length > 0 ? requestTools : undefined
            })
            logProviderAPIResponse(
              provider.id,
              selectedModel,
              Date.now() - providerStartedAt,
              providerResponse.finishReason,
              { verbose: VERBOSE_API }
            )
            return providerResponse
          } catch (error) {
            logProviderAPIResponse(
              provider.id,
              selectedModel,
              Date.now() - providerStartedAt,
              error instanceof Error ? error.message : 'provider_error',
              { verbose: VERBOSE_API, isError: true }
            )
            throw error
          }
        }

        let response = await generateWithLogging(messages, tools)
        let forcedFinalSynthesis = false
        if (activeExecutions.get(messageId)?.cancelled) {
          throw new Error('Agent execution cancelled by user')
        }
        const totalUsage = {
          inputTokens: response.usage?.inputTokens || 0,
          outputTokens: response.usage?.outputTokens || 0
        }

        while (response.toolCalls && response.toolCalls.length > 0) {
          // Check if execution was cancelled
          if (activeExecutions.get(messageId)?.cancelled) {
            console.log(`Agent execution cancelled at step ${steps}`)
            throw new Error('Agent execution cancelled by user')
          }

          if (steps >= maxSteps) {
            stoppedReason = 'max_steps'
            console.warn(`Agent reached maximum steps (${maxSteps})`)
            break
          }

          const responseToolCalls = response.toolCalls ?? []
          const executableToolCalls = dedupeToolCallsInResponse(responseToolCalls)
          if (executableToolCalls.length !== responseToolCalls.length) {
            response = {
              ...response,
              toolCalls: executableToolCalls
            }
          }

          // Add model response to history
          messages.push({
            role: 'assistant',
            content: response.text,
            toolCalls: response.toolCalls
          })

          const currentToolCalls = response.toolCalls ?? executableToolCalls
          const hasWebToolCall = currentToolCalls.some((tc) => isWebToolName(tc.name))
          if (hasWebToolCall) {
            if (webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
              stoppedReason = 'web_limit'
              break
            }
            webBudget.rounds += 1
          }

          // Execute tools
          const toolResults: any[] = []
          let forceWebSynthesis = false
          let forcedSynthesisByWebResearch = false
          let handledWebResearchInRound = false
          for (const tc of currentToolCalls) {
            if (activeExecutions.get(messageId)?.cancelled) {
              console.log(`Agent execution cancelled before tool call ${tc.name}`)
              throw new Error('Agent execution cancelled by user')
            }
            console.log(`Tool call [step ${steps + 1}]: ${tc.name}`)
            logToolCall(agentId, steps + 1, tc.name, tc.args)

            event.sender.send('agent:tool-call', {
              step: steps + 1,
              toolName: tc.name,
              toolArgs: tc.args,
              messageId,
              status: 'executing',
              sessionId
            })

            let result: any
            let isBlockedOrDenied = false
            const isTerminalTool = tc.name.startsWith('terminal_')
            const isWebTool = isWebToolName(tc.name)

            // 1. Get agent configuration
            const agentRow = db
              .prepare('SELECT safety_mode, permissions FROM agents WHERE id = ?')
              .get(agentId) as { safety_mode: string; permissions: string } | undefined

            let safetyMode = 'approval'
            let permissions = { terminal: false, write: false, delete: false }
            if (agentRow) {
              safetyMode = agentRow.safety_mode || 'approval'
              if (agentRow.permissions) {
                try {
                  permissions = JSON.parse(agentRow.permissions)
                } catch (e) {
                  console.error('Failed to parse agent permissions:', e)
                }
              }
            }

            // 2. Perform permission check
            if (isTerminalTool && !permissions.terminal) {
              console.warn(`Denied tool call ${tc.name}: Agent does not have terminal permission`)
              result = {
                error: 'Access Denied: Agent does not have permission to execute terminal commands.'
              }
              isBlockedOrDenied = true
            }

            // 3. Perform safety / approval checks for terminal_exec
            if (!isBlockedOrDenied && tc.name === 'terminal_exec') {
              const command = String(tc.args.command || '')
              const riskLevel = classifyCommand(command)

              if (safetyMode === 'safe') {
                console.warn(`Denied tool call ${tc.name}: Safety mode is safe`)
                result = {
                  error:
                    'Access Denied: Terminal command execution is blocked when Agent safety mode is Safe.'
                }
                isBlockedOrDenied = true
              } else {
                const requiresApproval =
                  safetyMode === 'approval' ||
                  (safetyMode === 'autonomous' && riskLevel === 'destructive')

                if (requiresApproval) {
                  try {
                    const approvalId = randomUUID()
                    const response = await new Promise<{
                      approved: boolean
                      alwaysAllow?: boolean
                    }>((resolvePromise, rejectPromise) => {
                      const checkInterval = setInterval(() => {
                        if (activeExecutions.get(messageId)?.cancelled) {
                          clearInterval(checkInterval)
                          pendingApprovals.delete(approvalId)
                          rejectPromise(new Error('Agent execution cancelled by user'))
                        }
                      }, 200)

                      pendingApprovals.set(approvalId, (val) => {
                        clearInterval(checkInterval)
                        resolvePromise(val)
                      })

                      event.sender.send('approval:requested', {
                        id: approvalId,
                        agentId,
                        command,
                        cwd: projectPath || '',
                        riskLevel
                      })
                    })

                    const approved = response.approved
                    const alwaysAllow = response.alwaysAllow

                    if (approved && alwaysAllow) {
                      db.prepare('UPDATE agents SET safety_mode = ? WHERE id = ?').run(
                        'autonomous',
                        agentId
                      )
                      console.log(
                        `Updated agent ${agentId} safety_mode to autonomous (Always Allow)`
                      )
                    }

                    if (!approved) {
                      console.log(`Command execution denied by user: ${command}`)
                      result = {
                        error: 'Execution Denied: User did not approve executing this command.'
                      }
                      isBlockedOrDenied = true
                    }
                  } catch (err) {
                    if (
                      err instanceof Error &&
                      err.message === 'Agent execution cancelled by user'
                    ) {
                      throw err
                    }
                    console.error('Approval flow error:', err)
                    result = {
                      error: `Internal error in approval flow: ${err instanceof Error ? err.message : String(err)}`
                    }
                    isBlockedOrDenied = true
                  }
                }
              }
            }

            if (!isBlockedOrDenied && isWebTool) {
              if (tc.name === 'webResearch' && handledWebResearchInRound) {
                result = buildWebBudgetResult(useEnglishPrompt, 'round_limit')
                isBlockedOrDenied = true
                forceWebSynthesis = true
              }

              if (tc.name === 'webResearch') {
                const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
                if (normalizedQuery && webBudget.seenQueries.has(normalizedQuery)) {
                  result = buildWebBudgetResult(useEnglishPrompt, 'duplicate_query')
                  isBlockedOrDenied = true
                  forceWebSynthesis = true
                } else if (normalizedQuery) {
                  webBudget.seenQueries.add(normalizedQuery)
                }
              }

              if (!isBlockedOrDenied && tc.name === 'webFetch') {
                const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
                if (normalizedUrl && webBudget.seenUrls.has(normalizedUrl)) {
                  result = buildWebBudgetResult(useEnglishPrompt, 'duplicate_url')
                  isBlockedOrDenied = true
                  forceWebSynthesis = true
                } else if (normalizedUrl) {
                  webBudget.seenUrls.add(normalizedUrl)
                }
              }
            }

            const toolStartTime = Date.now()
            if (!isBlockedOrDenied) {
              result = await toolRegistry.execute(tc.name, tc.args, {
                projectRoot: projectPath,
                projectId,
                agentId,
                conversationId: messageId,
                toolCallId: tc.id
              })
            }

            if (isWebTool && !isBlockedOrDenied) {
              if (tc.name === 'webResearch') {
                handledWebResearchInRound = true
              }

              if (tc.name === 'webFetch') {
                const fetchedUrl =
                  normalizeWebBudgetUrl(result?.url) || normalizeWebBudgetUrl(result?.finalUrl)
                if (fetchedUrl) {
                  webBudget.seenUrls.add(fetchedUrl)
                }
              }

              if (tc.name === 'webResearch' && Array.isArray(result?.sources)) {
                for (const source of result.sources) {
                  const sourceUrl =
                    normalizeWebBudgetUrl((source as Record<string, unknown>).url) ||
                    normalizeWebBudgetUrl((source as Record<string, unknown>).finalUrl)
                  if (sourceUrl) {
                    webBudget.seenUrls.add(sourceUrl)
                  }
                }
              }

              if (tc.name === 'webResearch') {
                forceWebSynthesis = true
                forcedSynthesisByWebResearch = true
              }
            }

            const resultForContext =
              provider.id === 'agentrouter'
                ? trimToolResultForAgentRouter(result)
                : tokenManager.trimToolResult(result)
            const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
            logToolResult(agentId, steps + 1, tc.name, result, toolDuration)

            event.sender.send('agent:tool-call-complete', {
              step: steps + 1,
              toolName: tc.name,
              toolArgs: tc.args,
              messageId,
              status: 'completed',
              result,
              sessionId
            })

            toolResults.push({
              callId: tc.id,
              name: tc.name,
              result: resultForContext
            })
            lastToolResultsForFallback.push({
              name: tc.name,
              result: result as Record<string, unknown>
            })

            if (projectId) {
              toolCallsToSave.push({
                id: tc.id,
                conversationId: messageId,
                projectId,
                agentId,
                step: steps + 1,
                toolName: tc.name,
                toolArgs: tc.args,
                toolResult: resultForContext,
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

          const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
          messages = trimMessagesToBudget(
            messages,
            systemPrompt,
            tools,
            tokenManager.getTokenBudget(contextLimit)
          )

          if (forceWebSynthesis) {
            steps++
            forcedFinalSynthesis = true
            if (!forcedSynthesisByWebResearch) {
              stoppedReason = 'web_limit'
            }
            break
          }

          // Continue conversation
          if (activeExecutions.get(messageId)?.cancelled) {
            console.log(`Agent execution cancelled before model generate`)
            throw new Error('Agent execution cancelled by user')
          }
          response = await generateWithLogging(messages, tools)
          if (activeExecutions.get(messageId)?.cancelled) {
            throw new Error('Agent execution cancelled by user')
          }
          totalUsage.inputTokens += response.usage?.inputTokens || 0
          totalUsage.outputTokens += response.usage?.outputTokens || 0

          const textLength = response.text.length
          const callCount = response.toolCalls?.length || 0
          logAIResponse(agentId, steps + 1, callCount > 0 ? 'mixed' : 'text', textLength, callCount)

          steps++
        }

        if (activeExecutions.get(messageId)?.cancelled) {
          throw new Error('Agent execution cancelled by user')
        }

        const needsFinalSynthesis =
          forcedFinalSynthesis ||
          stoppedReason === 'max_steps' ||
          stoppedReason === 'web_limit' ||
          (Boolean(response.toolCalls?.length) && !response.text?.trim())

        if (needsFinalSynthesis) {
          if (response.toolCalls?.length) {
            messages.push({
              role: 'assistant',
              content: response.text,
              toolCalls: response.toolCalls
            })
          }

          messages.push({
            role: 'user',
            content:
              stoppedReason === 'web_limit'
                ? buildWebLimitWrapUpMessage(useEnglishPrompt)
                : Boolean(lastToolResultsForFallback.find((entry) => entry.name === 'webResearch'))
                  ? buildWebSynthesisWrapUpMessage(useEnglishPrompt)
                  : buildMaxStepsWrapUpMessage(useEnglishPrompt, maxSteps)
          })

          const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
          messages = trimMessagesToBudget(
            messages,
            systemPrompt,
            tools,
            tokenManager.getTokenBudget(contextLimit)
          )

          if (activeExecutions.get(messageId)?.cancelled) {
            throw new Error('Agent execution cancelled by user')
          }
          const finalResponse = await generateWithLogging(messages, undefined)
          if (activeExecutions.get(messageId)?.cancelled) {
            throw new Error('Agent execution cancelled by user')
          }
          totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
          totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
          response = finalResponse
        }

        if (activeExecutions.get(messageId)?.cancelled) {
          throw new Error('Agent execution cancelled by user')
        }

        fullResponse =
          response.text?.trim() || buildEmptyResponseFallback(stoppedReason, steps, maxSteps)
        if (!response.text?.trim()) {
          const fallbackFromResearch = buildWebResearchFallbackAnswer(
            lastToolResultsForFallback,
            useEnglishPrompt
          )
          if (fallbackFromResearch) {
            fullResponse = fallbackFromResearch
          }
        }
        if (stoppedReason === 'max_steps') {
          fullResponse += `\n\n---\n*Reached maximum tool steps (${steps}/${maxSteps}).*`
        }
        const executionDuration = Date.now() - executionStartTime

        // ── 6. Stream response ───────────────────────────────────
        const parts = fullResponse.split(/(?<!\b\d+)(?<!\b[a-zA-Z])(?<=[.!?])(\s+)/)
        for (const part of parts) {
          if (activeExecutions.get(messageId)?.cancelled) {
            throw new Error('Agent execution cancelled by user')
          }
          if (part) {
            event.sender.send('agent:stream', { chunk: part, messageId, sessionId })
            await new Promise((resolve) => setTimeout(resolve, part.trim() ? 50 : 5))
          }
        }

        // ── 7. Save assistant response ───────────────────────────
        let assistantId = ''
        if (projectId && sessionId) {
          assistantId = conversationService.saveMessage(
            sessionId,
            projectId,
            agentId,
            'assistant',
            fullResponse,
            totalUsage.inputTokens,
            totalUsage.outputTokens,
            false,
            executionDuration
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
          usage: totalUsage,
          durationMs: executionDuration,
          stoppedReason,
          steps,
          maxSteps,
          sessionId
        })

        logAgentCompletion(agentId, steps, fullResponse.length, executionDuration)

        return { success: true, response: fullResponse, usage: totalUsage }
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

  ipcMain.handle('approval:resolve', async (_, { id, approved, alwaysAllow }) => {
    const resolver = pendingApprovals.get(id)
    if (resolver) {
      resolver({ approved, alwaysAllow })
      pendingApprovals.delete(id)
      return { success: true }
    }
    return { success: false, error: 'Approval request not found or already resolved' }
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
    for (const session of terminalManager.list(id)) {
      try {
        terminalManager.kill(session.id)
      } catch (err) {
        console.error(`Failed to end terminal session ${session.id} before project delete:`, err)
      }
    }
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
  ipcMain.handle('conversation:list', async (_, { sessionId, limit = 100 }) => {
    if (!sessionId) return []
    return conversationService.listConversations(sessionId, limit)
  })

  ipcMain.handle(
    'conversation:save',
    async (_, { id, sessionId, projectId, agentId, role, content }) => {
      conversationService.saveMessage(
        sessionId,
        projectId,
        agentId,
        role,
        content,
        undefined,
        undefined,
        false,
        undefined,
        id
      )
      return { success: true }
    }
  )

  ipcMain.handle('conversation:clear', async (_, { sessionId }) => {
    if (!sessionId) return { success: false }
    conversationService.clearHistory(sessionId)
    return { success: true }
  })

  ipcMain.handle('conversation:edit-and-truncate', async (_, { sessionId, messageId }) => {
    try {
      if (!sessionId || !messageId) {
        return { success: false, error: 'sessionId and messageId are required' }
      }
      const { archivedIds } = conversationService.editAndTruncate(sessionId, messageId)
      return { success: true, archivedIds }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to edit and truncate'
      console.error('conversation:edit-and-truncate error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle(
    'conversation:compact',
    async (_, { sessionId, projectId, agentId, selectedModel }) => {
      try {
        if (!sessionId || !projectId || !agentId || !selectedModel) {
          throw new Error('Parameter tidak lengkap untuk melakukan kompresi.')
        }

        // 1. Muat seluruh riwayat aktif sesi (limit 1000 baris agar mencakup semuanya)
        const history = conversationService.loadHistory(sessionId, 1000)

        const providerId = providerGateway.getProviderIdForModel(selectedModel)
        const { systemPrompt } = buildSystemPrompt(projectId, providerId ?? undefined)
        const tools = toolRegistry.list()
        const availableModels = await loadAvailableModels()
        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        const baseTokens = tokenManager.estimateRequestTokens({
          system: systemPrompt,
          messages: rehydrateHistory(history),
          tools
        })
        const usageRatio = contextLimit > 0 ? baseTokens / contextLimit : 0
        const minPct = Math.round(MANUAL_COMPACT_MIN_USAGE_RATIO * 100)

        if (usageRatio < MANUAL_COMPACT_MIN_USAGE_RATIO) {
          return {
            success: false,
            error: `Context usage is ${(usageRatio * 100).toFixed(1)}%. Manual compact requires at least ${minPct}% of the context window (~${Math.ceil(contextLimit * MANUAL_COMPACT_MIN_USAGE_RATIO).toLocaleString('en-US')} tokens for this model).`
          }
        }

        // 2. Pilih kandidat compact berdasarkan efektivitas penurunan token.
        const compressible = history.filter((row) => row.is_summary !== 1 && row.role !== 'tool')
        const keepRecentOptions = [6, 4, 2, 1]
        const MIN_EFFECTIVE_REDUCTION_RATIO = 0.1
        let candidates: ConversationRow[] = []
        let projectedTokens = baseTokens

        for (const keepRecent of keepRecentOptions) {
          const currentCandidates = compressible.slice(
            0,
            Math.max(0, compressible.length - keepRecent)
          )
          if (currentCandidates.length === 0) continue

          const archivedSet = new Set(currentCandidates.map((row) => row.id))
          const simulatedHistory = history.filter((row) => !archivedSet.has(row.id))
          const simulatedTokens = tokenManager.estimateRequestTokens({
            system: systemPrompt,
            messages: rehydrateHistory(simulatedHistory),
            tools
          })

          if (!candidates.length || simulatedTokens < projectedTokens) {
            candidates = currentCandidates
            projectedTokens = simulatedTokens
          }
        }

        if (candidates.length === 0) {
          return {
            success: false,
            error: `Not enough older messages to compress. Add more conversation history or wait until context usage exceeds ${minPct}%.`
          }
        }

        const projectedReduction = Math.max(0, baseTokens - projectedTokens)
        const projectedReductionRatio = baseTokens > 0 ? projectedReduction / baseTokens : 0
        if (projectedReduction <= 0 || projectedReductionRatio < MIN_EFFECTIVE_REDUCTION_RATIO) {
          return {
            success: false,
            error: `Compact is not effective yet. Estimated reduction is ${(projectedReductionRatio * 100).toFixed(1)}% of current context; minimum effective reduction is ${(MIN_EFFECTIVE_REDUCTION_RATIO * 100).toFixed(0)}%.`
          }
        }

        // 3. Panggil summarizeRows untuk membuat ringkasan
        const { summary, lastError } = await summarizeRows(candidates, selectedModel)
        if (!summary) {
          return {
            success: false,
            error: lastError
              ? `Failed to generate conversation summary: ${lastError}`
              : 'Failed to generate conversation summary.'
          }
        }

        // 4. Simpan summary baru ke DB sebagai assistant summary
        conversationService.saveMessage(
          sessionId,
          projectId,
          agentId,
          'assistant',
          buildCompactSummaryContent(summary, candidates.length),
          undefined,
          undefined,
          true // isSummary = true
        )
        // Keep summary timestamp at compact execution time so it appears
        // exactly where user runs /compact in chat chronology.

        // 5. Arsipkan semua kandidat yang telah dirangkum
        conversationService.archiveMessages(candidates.map((row) => row.id))
        const refreshedHistory = conversationService.loadHistory(sessionId, 1000)
        const postCompactTokens = tokenManager.estimateRequestTokens({
          system: systemPrompt,
          messages: rehydrateHistory(refreshedHistory),
          tools
        })
        const reductionTokens = Math.max(0, baseTokens - postCompactTokens)
        const reductionPercent = baseTokens > 0 ? (reductionTokens / baseTokens) * 100 : 0

        return {
          success: true,
          summary,
          preCompactTokens: baseTokens,
          postCompactTokens,
          reductionTokens,
          reductionPercent,
          archivedCount: candidates.length
        }
      } catch (error: any) {
        console.error('Compact error:', error)
        return { success: false, error: error.message || 'Terjadi kesalahan saat kompresi.' }
      }
    }
  )

  // ── Chat Sessions ────────────────────────────────────────────
  ipcMain.handle('chat-session:list', async (_, { projectId }) => {
    if (!projectId) return []
    return chatSessionService.listSessions(projectId)
  })

  ipcMain.handle('chat-session:create', async (_, { projectId, title }) => {
    if (!projectId) throw new Error('projectId is required')
    return chatSessionService.createSession(projectId, title)
  })

  ipcMain.handle('chat-session:delete', async (_, { id }) => {
    if (!id) throw new Error('sessionId is required')
    chatSessionService.archiveSession(id)
    return { success: true }
  })

  ipcMain.handle('chat-session:rename', async (_, { id, title }) => {
    if (!id) throw new Error('sessionId is required')
    chatSessionService.renameSession(id, title)
    return { success: true }
  })

  // ── Custom Models ────────────────────────────────────────────
  ipcMain.handle(
    'custom-model:add',
    async (_, { modelId, displayName, provider = 'provider-not-set' }) => {
      try {
        const model = customModelService.addCustomModel(modelId, displayName, provider)
        providerGateway.setModelProviderMapping(modelId, provider)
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
