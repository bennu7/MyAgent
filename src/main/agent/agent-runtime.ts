import { createHash } from 'crypto'
import * as fs from 'fs'
import { join } from 'path'
import * as os from 'os'
import db from '../db'
import { hostHealthTracker } from './host-health-tracker'
import { conversationService } from '../services/conversation-service'
import { tokenManager } from '../services/token-manager'
import { toolRegistry } from '../tools/tool-registry'
import { providerGateway } from '../providers/provider-gateway'
import type { Message } from '../providers/types'
import {
  logAgentRequest,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logProviderAPICall,
  logProviderAPIResponse
} from '../logger'
import { buildSystemPrompt } from '../services/system-prompt-service'
import { resolveSearchReadQuota } from './search-read-quota'
import { trimMessagesToBudget } from './message-budget'

// Import modular web budget helpers
import { isWebToolName, dedupeToolCallsInResponse } from './web-budget'

// Import agent helpers
import {
  resolveMaxAgentSteps,
  buildMaxStepsWrapUpMessage,
  buildWebLimitWrapUpMessage,
  buildWebSynthesisWrapUpMessage,
  buildDuplicateLoopWrapUpMessage,
  buildEmptyResponseFallback
} from './agent-helpers'

// Import history and message helpers
import { loadAvailableModels, prepareMessagesWithinBudget } from './message-helpers'

// Import summarizer helpers
import { buildWebResearchFallbackAnswer } from './summarizer'

// Import model capabilities helper
import { isModelVisionCapable } from './model-capabilities'

import { capReasoningText, MAX_REASONING_TOTAL_CHARS } from '../providers/reasoning-utils'

// Refactored sub-modules
import { agentSessionManager } from './agent-session'
import {
  ElectronAgentEventEmitter,
  type AgentExecutionContext,
  type AgentEventEmitter
} from './agent-executor-context'
import { dispatchToolCalls } from './agent-tool-dispatch'
import {
  emitReasoningPart,
  streamFinalResponse,
  saveAssistantRunAndEmitEnd,
  createStreamChunkHandler
} from './agent-response-handler'

const WEB_RESEARCH_ROUND_LIMIT = 2

/**
 * Resolves the execution model based on auto-routing settings in SQLite database.
 * If auto-routing is enabled, it maps the prompt complexity to a recommended tier
 * and returns the user-configured model for that tier.
 */
export function resolveExecutionModel({
  model,
  prompt,
  maxStepsInput,
  dbInstance,
  isWorker = false
}: {
  model: string
  prompt: string
  maxStepsInput?: number
  dbInstance: any
  isWorker?: boolean
}): string {
  if (isWorker) {
    return model
  }
  try {
    const routeEnabledRow = dbInstance
      .prepare("SELECT value FROM app_settings WHERE key = 'auto-route-enabled'")
      .get() as { value: string } | undefined
    const autoRouteEnabled = routeEnabledRow?.value === 'true'

    if (autoRouteEnabled) {
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps: maxStepsInput || 50
      })
      const tier = quotaResolution.recommendedTier
      const targetKey = `auto-route-${tier}-model`
      const modelRow = dbInstance
        .prepare('SELECT value FROM app_settings WHERE key = ?')
        .get(targetKey) as { value: string } | undefined

      if (modelRow?.value) {
        console.log(
          `[AgentRuntime] Auto-routing active. Intent tier "${tier}" overrides model "${model}" with "${modelRow.value}"`
        )
        return modelRow.value
      }
    }
  } catch (err) {
    console.error('Failed to resolve auto-routing model:', err)
  }
  return model
}

/**
 * Helper to determine if a prompt is generic (e.g. asking to describe the image generally)
 * or specific (e.g. asking for specific details, text, values, uptime, errors).
 */
export function isQueryGeneric(prompt: string): boolean {
  if (!prompt) return true
  const p = prompt.toLowerCase().trim().replace(/[?.!]/g, '')
  const genericPhrases = [
    'itu apa',
    'ini apa',
    'apa ini',
    'apa itu',
    'jelaskan',
    'jelaskan gambar',
    'jelaskan gambar ini',
    'describe',
    'describe this',
    'describe this image',
    'describe image',
    'what is this',
    'what is in this picture',
    'what is this image',
    'what is in this image',
    'show me what is this',
    'read this',
    'baca ini'
  ]
  return genericPhrases.includes(p) || p.length < 5
}

/**
 * Triggers a desktop notification when an execution completes or fails.
 * Only triggers if notifications are enabled and the app is not focused.
 */
export async function triggerCompletionNotification(
  sessionId: string | undefined,
  success: boolean,
  isWorker: boolean
): Promise<void> {
  if (isWorker) return

  try {
    // Check if notifications are enabled in settings
    let notificationsEnabled = true
    try {
      const row = db
        .prepare("SELECT value FROM app_settings WHERE key = 'notifications-enabled'")
        .get() as { value: string } | undefined
      if (row?.value !== undefined) {
        notificationsEnabled = row.value === 'true'
      }
    } catch (dbErr) {
      console.error('Failed to query notifications-enabled setting:', dbErr)
    }

    if (!notificationsEnabled) return

    // Get BrowserWindow and Notification dynamically to avoid test load issues
    const { BrowserWindow, Notification } = await import('electron')

    if (!BrowserWindow || !Notification) {
      return
    }

    // Only notify if no application window is currently focused
    const windows = BrowserWindow.getAllWindows()
    const hasFocus = windows.some((win: any) => win.isFocused())
    if (hasFocus) return

    // Retrieve the session title
    let sessionTitle = 'Active Chat'
    if (sessionId) {
      try {
        const row = db.prepare('SELECT title FROM chat_sessions WHERE id = ?').get(sessionId) as
          | { title: string }
          | undefined
        if (row?.title) {
          sessionTitle = row.title
        }
      } catch (dbErr) {
        console.error('Failed to query session title for notification:', dbErr)
      }
    }

    // Format body text: "[Session Title] - Selesai/Gagal"
    // Truncate to maximum 55 characters to fit on 1 line
    const statusText = success ? 'Selesai' : 'Gagal'
    let bodyText = `${sessionTitle} - ${statusText}`
    if (bodyText.length > 55) {
      bodyText = bodyText.substring(0, 52) + '...'
    }

    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'MyAgent',
        body: bodyText,
        silent: false
      })
      notification.show()
    }
  } catch (err) {
    console.error('Error triggering completion notification:', err)
  }
}

/**
 * Orchestrator class managing the agentic loop execution run.
 * Delegates session tracking, tool execution dispatching, and streaming responses
 * to smaller, specialized sub-modules.
 */
class AgentRuntime {
  /**
   * Main orchestrator loop to execute the agent run.
   *
   * @param event Electron IPC event to communicate with the frontend.
   * @param params Execution parameters.
   * @returns Success status, final text response, and token usage summary.
   */
  async execute(
    event: AgentEventEmitter | any,
    {
      agentId,
      prompt,
      model,
      projectId,
      messageId,
      sessionId,
      maxSteps: maxStepsInput,
      parentRunId,
      agentTier,
      isWorker = false,
      images
    }: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      messageId: string
      sessionId?: string
      maxSteps?: number
      parentRunId?: string
      agentTier?: string
      isWorker?: boolean
      images?: Array<{ mimeType: string; data: string; fileName?: string }>
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const executionStartTime = Date.now()
    console.log(
      `Executing agent ${agentId} with model: ${model || 'default'} for session: ${sessionId}`
    )

    const eventEmitter =
      event && typeof event.emit === 'function' ? event : new ElectronAgentEventEmitter(event)

    const abortController = new AbortController()
    agentSessionManager.register(messageId, abortController, parentRunId)

    const runId = messageId

    try {
      let selectedModel = resolveExecutionModel({
        model,
        prompt,
        maxStepsInput,
        dbInstance: db,
        isWorker
      })

      let provider = providerGateway.getProviderForModel(selectedModel)
      if (!provider) {
        throw new Error(`No provider found for model: ${selectedModel}`)
      }

      // ── 0. Load models and determine vision capability ─────────
      const availableModels = await loadAvailableModels()
      const isVisionCapable = isModelVisionCapable(selectedModel, availableModels)

      // ── 0.0 Phase 2A Orchestrator-Worker Sequential Pipeline ──
      if (!isWorker) {
        const multiAgentEnabledRow = db
          .prepare("SELECT value FROM app_settings WHERE key = 'multi-agent-enabled'")
          .get() as { value: string } | undefined
        const isMultiAgentEnabled = multiAgentEnabledRow
          ? multiAgentEnabledRow.value === 'true'
          : false

        if (isMultiAgentEnabled) {
          const { isTaskComplex, orchestratorCoordinator } =
            await import('./orchestrator-coordinator')
          if (isTaskComplex(prompt)) {
            if (projectId && sessionId) {
              const dbAttachments = images?.map((img) => ({
                id: Math.random().toString(36).substring(2, 9),
                name: img.fileName || 'Image',
                mimeType: img.mimeType,
                size: 0,
                dataUrl: `data:${img.mimeType};base64,${img.data}`
              }))

              conversationService.saveMessage({
                sessionId,
                projectId,
                agentId,
                role: 'user',
                content: prompt,
                messageId,
                attachments: dbAttachments
              })
            }

            const coordinatorContext: any = {
              event: eventEmitter,
              agentId,
              prompt,
              selectedModel,
              projectId,
              messageId,
              sessionId,
              maxSteps: maxStepsInput || 30,
              systemPrompt: '',
              projectPath: '',
              useEnglishPrompt: provider.id === 'agentrouter',
              providerId: provider.id,
              parentRunId,
              agentTier,
              isWorker: false,
              steps: 0,
              stoppedReason: 'completed',
              fullResponse: '',
              webBudget: { searchCount: 0, fetchCount: 0, maxSearch: 8, maxFetch: 4 },
              executedToolCalls: [],
              duplicateToolCallCount: 0,
              lastToolResultsForFallback: [],
              searchToolCount: 0,
              maxSearchQuota: 10,
              reasoningParts: [],
              reasoningChars: 0,
              reasoningSequence: 1,
              totalUsage: { inputTokens: 0, outputTokens: 0 },
              messages: []
            }
            const result = await orchestratorCoordinator.runPipeline(
              coordinatorContext,
              availableModels
            )
            triggerCompletionNotification(sessionId, result.success, isWorker)
            return result
          }
        }
      }

      // Decode any attachment urls from renderer back to base64
      if (images && images.length > 0) {
        images = images.map((img) => {
          if (img.data && img.data.startsWith('myagent-attachment://')) {
            try {
              const hash = img.data.replace('myagent-attachment://', '')
              const filePath = join(os.homedir(), '.myagent', 'attachments', `${hash}.webp`)
              if (fs.existsSync(filePath)) {
                const buffer = fs.readFileSync(filePath)
                return {
                  ...img,
                  data: buffer.toString('base64')
                }
              } else {
                console.warn(`Attachment file not found during agent execute: ${filePath}`)
              }
            } catch (err) {
              console.error('Error loading attachment from disk in agent execute:', err)
            }
          }
          return img
        })
      }

      let currentPrompt = prompt
      let currentImages = images || []

      // ── 0.1 Vision Fallback Chain for Text-only Models ──────────
      if (currentImages.length > 0 && !isVisionCapable) {
        const fallbackEnabledRow = db
          .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-enabled'")
          .get() as { value: string } | undefined
        const isFallbackEnabled = fallbackEnabledRow?.value === 'true'

        if (isFallbackEnabled) {
          const model1 =
            (
              db
                .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-1'")
                .get() as { value: string } | undefined
            )?.value || ''
          const model2 =
            (
              db
                .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-2'")
                .get() as { value: string } | undefined
            )?.value || ''
          const model3 =
            (
              db
                .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-3'")
                .get() as { value: string } | undefined
            )?.value || ''
          const timeoutRow = db
            .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-timeout-ms'")
            .get() as { value: string } | undefined
          const timeoutMs = timeoutRow ? parseInt(timeoutRow.value, 10) : 30000

          const fallbackChain = [model1, model2, model3].filter(Boolean)
          if (fallbackChain.length === 0) {
            throw new Error(
              'Vision fallback is enabled but no fallback models are configured in Settings.'
            )
          }

          const imageDescriptions: string[] = []
          const imageHashes: string[] = []
          let allImagesSuccess = true
          let lastError: Error | null = null

          for (let idx = 0; idx < currentImages.length; idx++) {
            const img = currentImages[idx]
            const buffer = Buffer.from(img.data, 'base64')
            const sha256Hash = createHash('sha256').update(buffer).digest('hex')
            imageHashes.push(sha256Hash)

            let imgDescription = ''
            let imgSuccess = false

            // Try to find cached description in order of fallback chain models only if the prompt is generic
            let cacheHitModel = ''
            const isGeneric = isQueryGeneric(prompt)
            if (isGeneric) {
              for (const fallbackModel of fallbackChain) {
                const cached = db
                  .prepare(
                    'SELECT description FROM image_description_cache WHERE image_hash = ? AND model_id = ?'
                  )
                  .get(sha256Hash, fallbackModel) as { description: string } | undefined
                if (cached && cached.description) {
                  imgDescription = cached.description
                  imgSuccess = true
                  cacheHitModel = fallbackModel
                  break
                }
              }
            }

            if (imgSuccess) {
              console.log(
                `[MULTIMODAL_FLOW] Vision fallback: Cache hit for image #${idx + 1} (${img.fileName || 'Image'}) using model "${cacheHitModel}".`
              )
              imageDescriptions.push(imgDescription)
              continue
            }

            // Cache miss - query the fallback models
            for (let chainIdx = 0; chainIdx < fallbackChain.length; chainIdx++) {
              const fallbackModel = fallbackChain[chainIdx]
              if (abortController.signal.aborted) {
                throw new Error('Agent execution was aborted')
              }

              // Use user-configured fallback timeout for all models in the chain
              const currentModelTimeoutMs = timeoutMs

              console.log(
                `[MULTIMODAL_FLOW] Vision fallback: Cache miss for image #${idx + 1}. Attempting to describe using model "${fallbackModel}" with timeout ${currentModelTimeoutMs}ms...`
              )

              let timeoutId: NodeJS.Timeout | undefined
              const fallbackAbortController = new AbortController()

              const onParentAbort = () => {
                fallbackAbortController.abort()
              }
              abortController.signal.addEventListener('abort', onParentAbort)

              try {
                const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
                if (!fallbackProvider) {
                  throw new Error(`No provider found for fallback model: ${fallbackModel}`)
                }

                const promptDetail = prompt
                  ? ` Focus especially on answering or capturing any details related to the user's query: "${prompt}".`
                  : ''
                const fallbackPrompt = `Describe the key visible elements, text, code, or structure in the image concisely. Keep the description direct and brief so a text-only AI model can understand it, without introductory or concluding remarks.${promptDetail}`

                const fallbackMessages: Message[] = [
                  {
                    role: 'user',
                    content: fallbackPrompt,
                    contentParts: [
                      { type: 'text', text: fallbackPrompt },
                      {
                        type: 'image' as const,
                        mimeType: img.mimeType,
                        data: img.data
                      }
                    ]
                  }
                ]

                const generatePromise = fallbackProvider.generate({
                  model: fallbackModel,
                  messages: fallbackMessages,
                  signal: fallbackAbortController.signal
                })

                const timeoutPromise = new Promise<never>((_, reject) => {
                  timeoutId = setTimeout(() => {
                    fallbackAbortController.abort()
                    reject(
                      new Error(
                        `Vision fallback request to model "${fallbackModel}" timed out after ${currentModelTimeoutMs}ms`
                      )
                    )
                  }, currentModelTimeoutMs)
                })

                const result = await Promise.race([generatePromise, timeoutPromise])

                if (result && result.text) {
                  imgDescription = result.text.trim()
                  imgSuccess = true
                  console.log(
                    `[MULTIMODAL_FLOW] Vision fallback: Successfully described image #${idx + 1} using model "${fallbackModel}". Description length: ${imgDescription.length} chars.`
                  )

                  // Save to cache only if the prompt is generic
                  if (isGeneric) {
                    db.prepare(
                      'INSERT OR REPLACE INTO image_description_cache (image_hash, model_id, description) VALUES (?, ?, ?)'
                    ).run(sha256Hash, fallbackModel, imgDescription)
                  }

                  break
                } else {
                  throw new Error('Fallback model returned empty response')
                }
              } catch (err: any) {
                console.warn(
                  `[MULTIMODAL_FLOW] Vision fallback model "${fallbackModel}" failed for image #${idx + 1}:`,
                  err.message || err
                )
                lastError = err instanceof Error ? err : new Error(String(err))
              } finally {
                if (timeoutId) {
                  clearTimeout(timeoutId)
                }
                abortController.signal.removeEventListener('abort', onParentAbort)
              }
            }

            if (imgSuccess) {
              imageDescriptions.push(imgDescription)
            } else {
              allImagesSuccess = false
              break
            }
          }

          if (!allImagesSuccess) {
            throw new Error(
              `Vision fallback failed for all configured models. Last error: ${lastError?.message || 'Unknown error'}`
            )
          }

          // Prepend descriptions to prompt and clear active image payload so main request is text-only
          const descriptionsHeader = `[Image Analysis Context]\n${currentImages
            .map((img, idx) => {
              let desc = imageDescriptions[idx] || ''
              const hash = imageHashes[idx] || ''

              // Apply adaptive token (character) pruning
              // Batas ukuran deskripsi adaptif: 1500 * Math.min(images.length, 3) karakter
              const maxDescLength = 1500 * Math.min(currentImages.length, 3)
              if (desc.length > maxDescLength) {
                desc =
                  desc.substring(0, maxDescLength) +
                  '\n[... description truncated to save context window ...]'
              }

              return `Image #${idx + 1} (Name: ${img.fileName || 'Image'}, Hash: ${hash}):\n${desc}`
            })
            .join('\n\n')}\n\n`
          currentPrompt = `${descriptionsHeader}${currentPrompt}`
          currentImages = []
        }
      }

      // ── 0. Register execution run in DB ──────────────────────
      const maxSteps = resolveMaxAgentSteps(maxStepsInput)
      const quotaResolution = resolveSearchReadQuota({
        prompt: currentPrompt,
        maxSteps,
        model: selectedModel
      })
      const resolvedTier = agentTier || quotaResolution.recommendedTier

      if (projectId && sessionId) {
        try {
          db.prepare(
            'INSERT OR REPLACE INTO execution_runs (id, parent_run_id, session_id, project_id, agent_id, agent_tier, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(runId, parentRunId || null, sessionId, projectId, agentId, resolvedTier, 'running')
        } catch (e) {
          console.error('Failed to log execution run in DB:', e)
        }
      }

      // ── 1. Fetch Agent Configuration from DB ──────────────────
      const agentRow = db
        .prepare('SELECT system_prompt, tools FROM agents WHERE id = ?')
        .get(agentId) as { system_prompt: string | null; tools: string | null } | undefined

      // ── 1. Build project-aware system prompt ─────────────────
      let { systemPrompt, projectPath } = buildSystemPrompt(
        projectId,
        provider.id,
        sessionId,
        isWorker
          ? 'You are a focused Worker agent performing a single specific subtask. Execute the task efficiently and output the results clearly. Focus only on the requested task. Do not plan, summarize, or decompose further.'
          : agentRow?.system_prompt || undefined
      )

      // ── 2. Load history before saving current prompt ─────────
      let tools = toolRegistry.list()
      if (agentRow?.tools) {
        try {
          const allowedNames = JSON.parse(agentRow.tools) as string[]
          if (Array.isArray(allowedNames)) {
            tools = tools.filter((t) => allowedNames.includes(t.name))
          }
        } catch (err) {
          console.error('Failed to parse agent tools from DB:', err)
        }
      }

      // Read MCP enabled state fresh from DB on every agent run (real-time)
      const mcpDisabledPrefixes: string[] = []
      try {
        const mcpKeys = ['context7', 'exa'] as const
        for (const mcpId of mcpKeys) {
          const row = db
            .prepare(`SELECT value FROM app_settings WHERE key = 'mcp-enabled-${mcpId}'`)
            .get() as { value: string } | undefined
          // Default enabled=true when no row exists
          const isEnabled = !row || row.value === 'true'
          if (!isEnabled) {
            mcpDisabledPrefixes.push(`${mcpId}_`)
            // Exa tools use names like webSearch, webFetch, webResearch — tag differently
            if (mcpId === 'exa') mcpDisabledPrefixes.push('__exa_disabled__')
          }
        }
        if (mcpDisabledPrefixes.length > 0) {
          tools = tools.filter(
            (t) => !mcpDisabledPrefixes.some((prefix) => t.name.startsWith(prefix))
          )
        }
      } catch (e) {
        console.error('Failed to read MCP enabled settings from DB:', e)
      }
      const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
      const messages: Message[] = isWorker
        ? [{ role: 'user' as const, content: currentPrompt }]
        : await prepareMessagesWithinBudget({
            event: eventEmitter,
            messageId,
            projectId,
            agentId,
            sessionId,
            selectedModel,
            systemPrompt,
            history,
            prompt: currentPrompt,
            tools,
            availableModels,
            images: currentImages
          })

      // Strip image parts from all messages if the model doesn't support vision
      if (!isVisionCapable) {
        messages.forEach((msg) => {
          if (msg.contentParts) {
            msg.contentParts = msg.contentParts.filter((part) => part.type === 'text')
            if (msg.contentParts.length === 1 && msg.contentParts[0].type === 'text') {
              msg.content = msg.contentParts[0].text
              delete msg.contentParts
            } else if (msg.contentParts.length === 0) {
              delete msg.contentParts
            }
          }
        })
      }

      if (images && images.length > 0) {
        console.log(
          `[MULTIMODAL_FLOW] AgentRuntime preparing ${images.length} image(s) for LLM payload (Selected Model: "${selectedModel}")`
        )
      }

      // ── 3. Save user message after payload is built ──────────
      if (!isWorker && projectId && messageId && sessionId) {
        const dbAttachments = images?.map((img) => ({
          id: Math.random().toString(36).substring(2, 9),
          name: img.fileName || 'Image',
          mimeType: img.mimeType,
          size: 0,
          dataUrl: `data:${img.mimeType};base64,${img.data}`
        }))

        conversationService.saveMessage({
          sessionId,
          projectId,
          agentId,
          role: 'user',
          content: currentPrompt,
          messageId,
          attachments: dbAttachments
        })
      }

      // ── 5. Agentic loop ──────────────────────────────────────
      let useEnglishPrompt = provider.id === 'agentrouter'

      // Construct shared execution context (Parameter Object Pattern)
      const context: AgentExecutionContext = {
        event: eventEmitter,
        agentId,
        prompt: currentPrompt,
        selectedModel,
        projectId,
        messageId,
        sessionId,
        maxSteps,
        systemPrompt,
        projectPath: projectPath || '',
        useEnglishPrompt,
        providerId: provider.id,
        parentRunId,
        agentTier: resolvedTier,
        isWorker,
        steps: 0,
        stoppedReason: 'completed',
        fullResponse: '',
        webBudget: {
          rounds: 0,
          seenQueries: new Set<string>(),
          seenUrls: new Set<string>()
        },
        executedToolCalls: [],
        duplicateToolCallCount: 0,
        lastToolResultsForFallback: [],
        searchToolCount: 0,
        maxSearchQuota: quotaResolution.quota,
        reasoningParts: [],
        reasoningChars: 0,
        reasoningSequence: 0,
        totalUsage: { inputTokens: 0, outputTokens: 0 },
        messages
      }

      console.log(
        `[AgentRuntime] Quota Resolved: taskType=${quotaResolution.taskType}, quota=${quotaResolution.quota}, hardCap=${quotaResolution.hardCap}, maxSteps=${maxSteps}, reason="${quotaResolution.reason}"`
      )

      logAgentRequest(
        agentId,
        selectedModel,
        currentPrompt,
        systemPrompt,
        toolRegistry.list().length
      )
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const generateWithLogging = async (
        requestMessages: Message[],
        requestTools?: typeof tools
      ) => {
        const activeProvider = provider!
        const toolCount = requestTools?.length || 0
        const contentLength = JSON.stringify(requestMessages).length
        logProviderAPICall(activeProvider.id, selectedModel, contentLength, toolCount, {
          verbose: process.env.MYAGENT_VERBOSE_API === '1'
        })
        const providerStartedAt = Date.now()
        try {
          const stepIndex = context.steps + 1
          const streamHandler = createStreamChunkHandler(context, messageId, stepIndex)

          const providerResponse = await activeProvider.generate({
            model: selectedModel,
            system: systemPrompt,
            messages: requestMessages,
            tools: requestTools && requestTools.length > 0 ? requestTools : undefined,
            signal: abortController.signal,
            onChunk: streamHandler.onChunk
          })

          const hasStreamed = streamHandler.getHasStreamed()
          const finalReasoning = streamHandler.getAccumulatedReasoning()

          if (finalReasoning && hasStreamed) {
            const remaining = MAX_REASONING_TOTAL_CHARS - context.reasoningChars
            const capped = capReasoningText(finalReasoning, remaining)
            context.reasoningParts.push({
              id: streamHandler.getReasoningPartId(),
              step: stepIndex,
              kind: 'provider_reasoning',
              content: capped.content,
              truncated: capped.truncated || undefined
            })
            context.reasoningChars += capped.content.length
          }

          logProviderAPIResponse(
            activeProvider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            providerResponse.finishReason,
            { verbose: process.env.MYAGENT_VERBOSE_API === '1' }
          )

          if (hasStreamed) {
            ;(providerResponse as any).wasStreamed = true
          }

          hostHealthTracker.recordCall(activeProvider.id, Date.now() - providerStartedAt, true)

          return providerResponse
        } catch (error) {
          logProviderAPIResponse(
            activeProvider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            error instanceof Error ? error.message : 'provider_error',
            { verbose: process.env.MYAGENT_VERBOSE_API === '1', isError: true }
          )
          hostHealthTracker.recordCall(activeProvider.id, Date.now() - providerStartedAt, false)
          throw error
        }
      }

      const generateWithFallback = async (
        requestMessages: Message[],
        requestTools?: typeof tools
      ) => {
        try {
          return await generateWithLogging(requestMessages, requestTools)
        } catch (error: any) {
          console.warn(
            `[AgentRuntime] Provider "${provider!.id}" call failed:`,
            error.message || error
          )

          const isHealthy = hostHealthTracker.isHostHealthy(provider!.id)
          if (!isHealthy) {
            const fallbackRow = db
              .prepare("SELECT value FROM app_settings WHERE key = 'general-fallback-model'")
              .get() as { value: string } | undefined

            const fallbackModel = fallbackRow?.value || ''
            if (fallbackModel && fallbackModel !== selectedModel) {
              const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
              if (fallbackProvider && fallbackProvider.id !== provider!.id) {
                console.log(
                  `[AgentRuntime] Provider "${provider!.id}" is unhealthy. Triggering fallback to model "${fallbackModel}"...`
                )

                selectedModel = fallbackModel
                provider = fallbackProvider
                context.selectedModel = selectedModel
                context.providerId = provider!.id
                useEnglishPrompt = provider!.id === 'agentrouter'
                context.useEnglishPrompt = useEnglishPrompt

                const rebuilt = buildSystemPrompt(
                  projectId,
                  provider!.id,
                  sessionId,
                  agentRow?.system_prompt || undefined
                )
                systemPrompt = rebuilt.systemPrompt
                context.systemPrompt = systemPrompt

                const isFallbackVisionCapable = isModelVisionCapable(fallbackModel, availableModels)
                if (!isFallbackVisionCapable) {
                  requestMessages.forEach((msg) => {
                    if (msg.contentParts) {
                      msg.contentParts = msg.contentParts.filter((part) => part.type === 'text')
                      if (msg.contentParts.length === 1 && msg.contentParts[0].type === 'text') {
                        msg.content = msg.contentParts[0].text
                        delete msg.contentParts
                      } else if (msg.contentParts.length === 0) {
                        delete msg.contentParts
                      }
                    }
                  })
                }

                eventEmitter.emit('agent:stream', {
                  chunk: `\n\n*[System: Connection degraded. Switching to fallback model "${fallbackModel}"...]*\n\n`,
                  messageId,
                  sessionId
                })

                return await generateWithLogging(requestMessages, requestTools)
              }
            }
          }
          throw error
        }
      }

      let response = await generateWithFallback(context.messages, tools)
      let responseAddedToMessages = false
      let forcedFinalSynthesis = false
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      context.totalUsage.inputTokens = response.usage?.inputTokens || 0
      context.totalUsage.outputTokens = response.usage?.outputTokens || 0

      const toolCallsToSave: any[] = []

      while (response.toolCalls && response.toolCalls.length > 0) {
        // Check if execution was cancelled
        if (agentSessionManager.isCancelled(messageId)) {
          console.log(`Agent execution cancelled at step ${context.steps}`)
          throw new Error('Agent execution cancelled by user')
        }

        if (context.steps >= maxSteps) {
          context.stoppedReason = 'max_steps'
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

        const currentToolCalls = response.toolCalls ?? executableToolCalls
        const hasWebToolCall = currentToolCalls.some((tc) => isWebToolName(tc.name))
        if (hasWebToolCall) {
          if (context.webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
            context.stoppedReason = 'web_limit'
            break
          }
          context.webBudget.rounds += 1
        }

        // Preserve provider continuation metadata only when the corresponding
        // tool calls will actually execute and receive tool results.
        context.messages.push({
          role: 'assistant',
          content: response.text,
          toolCalls: response.toolCalls,
          providerReasoning: response.providerReasoning
        })
        responseAddedToMessages = true

        if ((response as any).wasStreamed) {
          context.event.emit('agent:stream', {
            chunk: '',
            isReplace: true,
            messageId: context.messageId,
            sessionId: context.sessionId
          })
        } else {
          emitReasoningPart(
            context,
            response.reasoning,
            response.reasoningKind ?? 'provider_reasoning',
            context.steps + 1
          )
        }
        emitReasoningPart(context, response.text, 'assistant_narration', context.steps + 1)

        // Execute tools via delegated dispatch module
        const {
          toolResults,
          toolCallsToSave: stepToolCalls,
          forceWebSynthesis,
          forcedSynthesisByWebResearch,
          forceFinalSynthesis
        } = await dispatchToolCalls(context, currentToolCalls)

        toolCallsToSave.push(...stepToolCalls)

        // Add tool results to history
        context.messages.push({
          role: 'tool',
          content: JSON.stringify(toolResults),
          toolResults
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        context.messages = trimMessagesToBudget(
          context.messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (forceFinalSynthesis) {
          context.steps++
          forcedFinalSynthesis = true
          context.stoppedReason = 'duplicate_loop'
          break
        }

        if (forceWebSynthesis) {
          context.steps++
          forcedFinalSynthesis = true
          if (!forcedSynthesisByWebResearch) {
            context.stoppedReason = 'web_limit'
          }
          break
        }

        // Continue conversation
        if (agentSessionManager.isCancelled(messageId)) {
          console.log(`Agent execution cancelled before model generate`)
          throw new Error('Agent execution cancelled by user')
        }
        response = await generateWithFallback(context.messages, tools)
        responseAddedToMessages = false
        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        context.totalUsage.inputTokens += response.usage?.inputTokens || 0
        context.totalUsage.outputTokens += response.usage?.outputTokens || 0

        const textLength = response.text.length
        const callCount = response.toolCalls?.length || 0
        logAIResponse(
          agentId,
          context.steps + 1,
          callCount > 0 ? 'mixed' : 'text',
          textLength,
          callCount
        )

        context.steps++
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const needsFinalSynthesis =
        forcedFinalSynthesis ||
        context.stoppedReason === 'max_steps' ||
        context.stoppedReason === 'web_limit' ||
        context.stoppedReason === 'duplicate_loop' ||
        (Boolean(response.toolCalls?.length) && !response.text?.trim())

      if (needsFinalSynthesis) {
        if (response.toolCalls?.length && !responseAddedToMessages) {
          context.messages.push({
            role: 'assistant',
            content: response.text
          })
        }

        context.messages.push({
          role: 'user',
          content:
            context.stoppedReason === 'duplicate_loop'
              ? buildDuplicateLoopWrapUpMessage({ useEnglish: useEnglishPrompt })
              : context.stoppedReason === 'web_limit'
                ? buildWebLimitWrapUpMessage({ useEnglish: useEnglishPrompt })
                : Boolean(
                      context.lastToolResultsForFallback.find(
                        (entry) => entry.name === 'webResearch'
                      )
                    )
                  ? buildWebSynthesisWrapUpMessage({ useEnglish: useEnglishPrompt })
                  : buildMaxStepsWrapUpMessage({ useEnglish: useEnglishPrompt, maxSteps })
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        context.messages = trimMessagesToBudget(
          context.messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        const finalResponse = await generateWithFallback(context.messages, undefined)
        if (agentSessionManager.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        context.totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
        context.totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
        response = finalResponse
        responseAddedToMessages = false
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      context.fullResponse =
        response.text?.trim() ||
        buildEmptyResponseFallback({
          stoppedReason: context.stoppedReason,
          steps: context.steps,
          maxSteps
        })
      if (!response.text?.trim()) {
        const fallbackFromResearch = buildWebResearchFallbackAnswer({
          toolResults: context.lastToolResultsForFallback,
          useEnglish: useEnglishPrompt
        })
        if (fallbackFromResearch) {
          context.fullResponse = fallbackFromResearch
        }
      }
      if (context.stoppedReason === 'max_steps') {
        context.fullResponse += `\n\n---\n*Reached maximum tool steps (${context.steps}/${maxSteps}).*`
      }

      if (!(response as any).wasStreamed) {
        emitReasoningPart(
          context,
          response.reasoning,
          response.reasoningKind ?? 'provider_reasoning',
          context.steps + 1
        )
      }
      const executionDuration = Date.now() - executionStartTime

      // ── 6. Stream response via delegated helper ──────────────
      if (!(response as any).wasStreamed) {
        await streamFinalResponse(context)
      }

      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      // ── 7. Atomically save assistant response and tool calls ──
      saveAssistantRunAndEmitEnd(context, executionDuration, toolCallsToSave)

      if (projectId && sessionId) {
        try {
          db.prepare('UPDATE execution_runs SET status = ? WHERE id = ?').run('completed', runId)
        } catch (e) {
          console.error('Failed to update execution run status to completed:', e)
        }
      }

      logAgentCompletion(agentId, context.steps, context.fullResponse.length, executionDuration)

      triggerCompletionNotification(sessionId, true, isWorker)

      return { success: true, response: context.fullResponse, usage: context.totalUsage }
    } catch (error: unknown) {
      if (projectId && sessionId) {
        try {
          db.prepare('UPDATE execution_runs SET status = ? WHERE id = ?').run('failed', runId)
        } catch (e) {
          console.error('Failed to update execution run status to failed:', e)
        }
      }
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      console.error('Agent execution error:', error)
      const executionDuration = Date.now() - executionStartTime
      logAgentError(agentId, error as Error, {
        prompt: prompt.substring(0, 100),
        model,
        projectId,
        durationMs: executionDuration
      })
      triggerCompletionNotification(sessionId, false, isWorker)
      throw error
    } finally {
      agentSessionManager.remove(messageId)
    }
  }

  /**
   * Spawns an isolated background worker execution run.
   */
  async executeWorker(
    event: AgentEventEmitter,
    params: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      sessionId?: string
      parentRunId?: string
      maxSteps?: number
      agentTier?: string
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const { randomUUID } = await import('crypto')
    return this.execute(event, {
      ...params,
      messageId: randomUUID(),
      isWorker: true
    })
  }

  /**
   * Stop/cancel an active execution by messageId.
   */
  stop(messageId: string): boolean {
    return agentSessionManager.cancel(messageId)
  }
}

export const agentRuntime = new AgentRuntime()
export default agentRuntime
