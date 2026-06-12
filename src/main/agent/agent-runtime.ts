import { randomUUID } from 'crypto'
import db from '../db'
import { conversationService } from '../services/conversation-service'
import { tokenManager } from '../services/token-manager'
import { toolRegistry } from '../tools/tool-registry'
import { providerGateway } from '../providers/provider-gateway'
import { trimToolResultForAgentRouter } from '../providers/agentrouter-sanitize'
import type { Message } from '../providers/types'
import {
  logAgentRequest,
  logToolCall,
  logToolResult,
  logAIResponse,
  logAgentCompletion,
  logAgentError,
  logProviderAPICall,
  logProviderAPIResponse
} from '../logger'
import { classifyCommand } from '../terminal/terminal-safety'
import { approvalManager } from './approval-manager'
import { buildSystemPrompt } from '../services/system-prompt-service'
import { resolveSearchReadQuota, stableStringify } from './search-read-quota'
import {
  capReasoningText,
  MAX_REASONING_TOTAL_CHARS,
  type ReasoningDisplayPart
} from '../providers/reasoning-utils'
import type { ReasoningKind } from '../providers/types'
import { trimMessagesToBudget } from './message-budget'

// Import new modular helpers
import {
  type WebExecutionBudget,
  isWebToolName,
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl,
  buildWebBudgetResult,
  dedupeToolCallsInResponse
} from './web-budget'

import {
  type AgentStoppedReason,
  resolveMaxAgentSteps,
  buildMaxStepsWrapUpMessage,
  buildWebLimitWrapUpMessage,
  buildWebSynthesisWrapUpMessage,
  buildEmptyResponseFallback
} from './agent-helpers'

import { loadAvailableModels, prepareMessagesWithinBudget } from './message-helpers'

import { buildWebResearchFallbackAnswer } from './summarizer'

const WEB_RESEARCH_ROUND_LIMIT = 2

class AgentRuntime {
  private activeExecutions = new Map<
    string,
    { cancelled: boolean; abortController: AbortController }
  >()

  /**
   * Main orchestrator loop to execute the agent run.
   */
  async execute(
    event: any,
    {
      agentId,
      prompt,
      model,
      projectId,
      messageId,
      sessionId,
      maxSteps: maxStepsInput
    }: {
      agentId: string
      prompt: string
      model: string
      projectId?: string
      messageId: string
      sessionId?: string
      maxSteps?: number
    }
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const executionStartTime = Date.now()
    console.log(
      `Executing agent ${agentId} with model: ${model || 'default'} for session: ${sessionId}`
    )

    const abortController = new AbortController()
    this.activeExecutions.set(messageId, { cancelled: false, abortController })

    try {
      const selectedModel = model
      const provider = providerGateway.getProviderForModel(selectedModel)
      if (!provider) {
        throw new Error(`No provider found for model: ${selectedModel}`)
      }

      // ── 1. Build project-aware system prompt ─────────────────
      const { systemPrompt, projectPath } = buildSystemPrompt(projectId, provider.id)

      // ── 2. Load history before saving current prompt ─────────
      let tools = toolRegistry.list()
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
        conversationService.saveMessage({
          sessionId,
          projectId,
          agentId,
          role: 'user',
          content: prompt,
          messageId
        })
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
      let lastToolResultsForFallback: Array<{ name: string; result: Record<string, unknown> }> = []

      // Track duplicate tool calls across steps & search limits
      const executedToolCalls: Array<{ name: string; args: string }> = []
      let searchToolCount = 0
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps,
        model: selectedModel
      })
      const MAX_SEARCH_QUOTA = quotaResolution.quota
      console.log(
        `[AgentRuntime] Quota Resolved: taskType=${quotaResolution.taskType}, quota=${quotaResolution.quota}, hardCap=${quotaResolution.hardCap}, maxSteps=${maxSteps}, reason="${quotaResolution.reason}"`
      )

      logAgentRequest(agentId, selectedModel, prompt, systemPrompt, toolRegistry.list().length)
      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      const generateWithLogging = async (
        requestMessages: Message[],
        requestTools?: typeof tools
      ) => {
        const toolCount = requestTools?.length || 0
        const contentLength = JSON.stringify(requestMessages).length
        logProviderAPICall(provider.id, selectedModel, contentLength, toolCount, {
          verbose: process.env.MYAGENT_VERBOSE_API === '1'
        })
        const providerStartedAt = Date.now()
        try {
          const providerResponse = await provider.generate({
            model: selectedModel,
            system: systemPrompt,
            messages: requestMessages,
            tools: requestTools && requestTools.length > 0 ? requestTools : undefined,
            signal: abortController.signal
          })
          logProviderAPIResponse(
            provider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            providerResponse.finishReason,
            { verbose: process.env.MYAGENT_VERBOSE_API === '1' }
          )
          return providerResponse
        } catch (error) {
          logProviderAPIResponse(
            provider.id,
            selectedModel,
            Date.now() - providerStartedAt,
            error instanceof Error ? error.message : 'provider_error',
            { verbose: process.env.MYAGENT_VERBOSE_API === '1', isError: true }
          )
          throw error
        }
      }

      const reasoningParts: ReasoningDisplayPart[] = []
      let reasoningSequence = 0
      let reasoningChars = 0
      /**
       * Emits one capped reasoning block per model stage.
       *
       * Provider reasoning and user-facing narration remain distinct so the UI
       * does not present assistant narration as private model reasoning.
       */
      const emitReasoningPart = ({
        text,
        kind,
        step
      }: {
        text?: string
        kind: ReasoningKind
        step: number
      }): void => {
        if (this.isCancelled(messageId) || !text?.trim()) return
        const remaining = MAX_REASONING_TOTAL_CHARS - reasoningChars
        if (remaining <= 0) return
        const capped = capReasoningText(text, remaining)
        const part: ReasoningDisplayPart = {
          id: `reasoning-${step}-${reasoningSequence++}`,
          step,
          kind,
          content: capped.content,
          truncated: capped.truncated || undefined
        }
        reasoningParts.push(part)
        reasoningChars += part.content.length
        event.sender.send('agent:stream', {
          chunk: part.content,
          isReasoning: true,
          reasoningPart: part,
          messageId,
          sessionId
        })
      }

      let response = await generateWithLogging(messages, tools)
      let responseAddedToMessages = false
      let forcedFinalSynthesis = false
      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }
      const totalUsage = {
        inputTokens: response.usage?.inputTokens || 0,
        outputTokens: response.usage?.outputTokens || 0
      }

      while (response.toolCalls && response.toolCalls.length > 0) {
        // Check if execution was cancelled
        if (this.isCancelled(messageId)) {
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

        const currentToolCalls = response.toolCalls ?? executableToolCalls
        const hasWebToolCall = currentToolCalls.some((tc) => isWebToolName(tc.name))
        if (hasWebToolCall) {
          if (webBudget.rounds >= WEB_RESEARCH_ROUND_LIMIT) {
            stoppedReason = 'web_limit'
            break
          }
          webBudget.rounds += 1
        }

        // Preserve provider continuation metadata only when the corresponding
        // tool calls will actually execute and receive tool results.
        messages.push({
          role: 'assistant',
          content: response.text,
          toolCalls: response.toolCalls,
          providerReasoning: response.providerReasoning
        })
        responseAddedToMessages = true

        emitReasoningPart({
          text: response.reasoning,
          kind: response.reasoningKind ?? 'provider_reasoning',
          step: steps + 1
        })
        emitReasoningPart({
          text: response.text,
          kind: 'assistant_narration',
          step: steps + 1
        })

        // Execute tools
        const toolResults: any[] = []
        let forceWebSynthesis = false
        let forcedSynthesisByWebResearch = false
        let handledWebResearchInRound = false
        for (const tc of currentToolCalls) {
          if (this.isCancelled(messageId)) {
            console.log(`Agent execution cancelled before tool call ${tc.name}`)
            throw new Error('Agent execution cancelled by user')
          }
          console.log(`Tool call [step ${steps + 1}]: ${tc.name}`)
          logToolCall(agentId, steps + 1, tc.name, tc.args)

          event.sender.send('agent:tool-call', {
            toolCallId: tc.id,
            step: steps + 1,
            toolName: tc.name,
            toolArgs: tc.args,
            messageId,
            status: 'executing',
            sessionId
          })

          let result: any
          let isBlockedOrDenied = false

          // A. Deteksi Duplikat Lintas Langkah (Cross-step Loop Detector)
          const argsString = stableStringify(tc.args)
          const isDuplicate = executedToolCalls.some(
            (past) => past.name === tc.name && past.args === argsString
          )

          if (isDuplicate) {
            console.warn(`Duplicate tool call skipped for ${tc.name}`)
            result = {
              error: `Duplicate tool call skipped. You have already executed the tool "${tc.name}" with the exact same arguments in a previous step. Do not repeat the same query. Proceed to synthesize your answer from existing findings.`
            }
            isBlockedOrDenied = true
          } else {
            executedToolCalls.push({ name: tc.name, args: argsString })
          }

          // B. Deteksi Batas Kuota Pencarian/Pembacaan Berkas
          if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
            searchToolCount++
            if (searchToolCount > MAX_SEARCH_QUOTA) {
              console.warn(`Search quota exceeded for tool ${tc.name}`)
              result = {
                error: `Search/read quota exceeded (maximum ${MAX_SEARCH_QUOTA} operations allowed per request). Do not call any more search/read tools. Summarize your current findings and answer the user directly.`
              }
              isBlockedOrDenied = true
            }
          }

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
                      if (this.isCancelled(messageId)) {
                        clearInterval(checkInterval)
                        approvalManager.remove(approvalId)
                        rejectPromise(new Error('Agent execution cancelled by user'))
                      }
                    }, 200)

                    approvalManager.register(approvalId, (val) => {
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
                    console.log(`Updated agent ${agentId} safety_mode to autonomous (Always Allow)`)
                  }

                  if (!approved) {
                    console.log(`Command execution denied by user: ${command}`)
                    result = {
                      error: 'Execution Denied: User did not approve executing this command.'
                    }
                    isBlockedOrDenied = true
                  }
                } catch (err) {
                  if (err instanceof Error && err.message === 'Agent execution cancelled by user') {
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
              result = buildWebBudgetResult({ useEnglish: useEnglishPrompt, detail: 'round_limit' })
              isBlockedOrDenied = true
              forceWebSynthesis = true
            }

            if (tc.name === 'webResearch') {
              const normalizedQuery = normalizeWebBudgetQuery(tc.args.query)
              if (normalizedQuery && webBudget.seenQueries.has(normalizedQuery)) {
                result = buildWebBudgetResult({
                  useEnglish: useEnglishPrompt,
                  detail: 'duplicate_query'
                })
                isBlockedOrDenied = true
                forceWebSynthesis = true
              } else if (normalizedQuery) {
                webBudget.seenQueries.add(normalizedQuery)
              }
            }

            if (!isBlockedOrDenied && tc.name === 'webFetch') {
              const normalizedUrl = normalizeWebBudgetUrl(tc.args.url)
              if (normalizedUrl && webBudget.seenUrls.has(normalizedUrl)) {
                result = buildWebBudgetResult({
                  useEnglish: useEnglishPrompt,
                  detail: 'duplicate_url'
                })
                isBlockedOrDenied = true
                forceWebSynthesis = true
              } else if (normalizedUrl) {
                webBudget.seenUrls.add(normalizedUrl)
              }
            }
          }

          const toolStartTime = Date.now()
          // Guard: re-check MCP enabled state at execution time (real-time enforcement)
          if (!isBlockedOrDenied && tc.name.startsWith('context7_')) {
            try {
              const row = db
                .prepare("SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'")
                .get() as { value: string } | undefined
              const isEnabled = !row || row.value === 'true'
              if (!isEnabled) {
                isBlockedOrDenied = true
                result = {
                  error: 'Context7 MCP tool is disabled. Enable it in Settings > MCP Tools.'
                }
              }
            } catch {
              /* allow execution if DB read fails */
            }
          }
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

          let finalResultForContext = resultForContext
          if (!isBlockedOrDenied && ['searchCode', 'readFile'].includes(tc.name)) {
            const remaining = MAX_SEARCH_QUOTA - searchToolCount
            if (remaining >= 0 && remaining <= 2) {
              const warningMsg = useEnglishPrompt
                ? `[System Budget Warning: You have only ${remaining} search/read operations remaining in your allocated quota of ${MAX_SEARCH_QUOTA}. Optimize your search/read strategy or proceed to synthesize your response from existing findings immediately.]`
                : `[Peringatan Sistem: Anda hanya memiliki sisa ${remaining} operasi pencarian/pembacaan berkas dari kuota ${MAX_SEARCH_QUOTA} yang dialokasikan. Optimalkan strategi Anda atau segera susun jawaban akhir dari temuan yang sudah ada.]`

              if (typeof finalResultForContext === 'object' && finalResultForContext !== null) {
                finalResultForContext = {
                  ...finalResultForContext,
                  _quotaWarning: warningMsg
                }
              } else if (typeof finalResultForContext === 'string') {
                finalResultForContext = `${finalResultForContext}\n\n${warningMsg}`
              } else {
                finalResultForContext = {
                  result: finalResultForContext,
                  _quotaWarning: warningMsg
                }
              }
            }
          }

          const toolDuration = isBlockedOrDenied ? 0 : Date.now() - toolStartTime
          const toolStatus =
            result &&
            typeof result === 'object' &&
            'error' in result &&
            Boolean((result as Record<string, unknown>).error)
              ? 'failed'
              : 'completed'
          const resultSizeBytes = Buffer.byteLength(JSON.stringify(result ?? null), 'utf8')
          logToolResult(agentId, steps + 1, tc.name, result, toolDuration)

          event.sender.send('agent:tool-call-complete', {
            toolCallId: tc.id,
            step: steps + 1,
            toolName: tc.name,
            toolArgs: tc.args,
            messageId,
            status: toolStatus,
            result,
            durationMs: toolDuration,
            resultSizeBytes,
            sessionId
          })

          toolResults.push({
            callId: tc.id,
            name: tc.name,
            result: finalResultForContext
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
              status: toolStatus,
              durationMs: toolDuration,
              resultSizeBytes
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
        if (this.isCancelled(messageId)) {
          console.log(`Agent execution cancelled before model generate`)
          throw new Error('Agent execution cancelled by user')
        }
        response = await generateWithLogging(messages, tools)
        responseAddedToMessages = false
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        totalUsage.inputTokens += response.usage?.inputTokens || 0
        totalUsage.outputTokens += response.usage?.outputTokens || 0

        const textLength = response.text.length
        const callCount = response.toolCalls?.length || 0
        logAIResponse(agentId, steps + 1, callCount > 0 ? 'mixed' : 'text', textLength, callCount)

        steps++
      }

      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const needsFinalSynthesis =
        forcedFinalSynthesis ||
        stoppedReason === 'max_steps' ||
        stoppedReason === 'web_limit' ||
        (Boolean(response.toolCalls?.length) && !response.text?.trim())

      if (needsFinalSynthesis) {
        if (response.toolCalls?.length && !responseAddedToMessages) {
          messages.push({
            role: 'assistant',
            content: response.text
          })
        }

        messages.push({
          role: 'user',
          content:
            stoppedReason === 'web_limit'
              ? buildWebLimitWrapUpMessage({ useEnglish: useEnglishPrompt })
              : Boolean(lastToolResultsForFallback.find((entry) => entry.name === 'webResearch'))
                ? buildWebSynthesisWrapUpMessage({ useEnglish: useEnglishPrompt })
                : buildMaxStepsWrapUpMessage({ useEnglish: useEnglishPrompt, maxSteps })
        })

        const contextLimit = tokenManager.getModelContextLimit(selectedModel, availableModels)
        messages = trimMessagesToBudget(
          messages,
          systemPrompt,
          tools,
          tokenManager.getTokenBudget(contextLimit)
        )

        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        const finalResponse = await generateWithLogging(messages, undefined)
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        totalUsage.inputTokens += finalResponse.usage?.inputTokens || 0
        totalUsage.outputTokens += finalResponse.usage?.outputTokens || 0
        response = finalResponse
        responseAddedToMessages = false
      }

      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      fullResponse =
        response.text?.trim() || buildEmptyResponseFallback({ stoppedReason, steps, maxSteps })
      if (!response.text?.trim()) {
        const fallbackFromResearch = buildWebResearchFallbackAnswer({
          toolResults: lastToolResultsForFallback,
          useEnglish: useEnglishPrompt
        })
        if (fallbackFromResearch) {
          fullResponse = fallbackFromResearch
        }
      }
      if (stoppedReason === 'max_steps') {
        fullResponse += `\n\n---\n*Reached maximum tool steps (${steps}/${maxSteps}).*`
      }

      emitReasoningPart({
        text: response.reasoning,
        kind: response.reasoningKind ?? 'provider_reasoning',
        step: steps + 1
      })
      const fullReasoning = reasoningParts.map((part) => part.content).join('\n\n')
      const executionDuration = Date.now() - executionStartTime

      // ── 6. Stream response ───────────────────────────────────
      const parts = fullResponse.split(/(?<!\b\d+)(?<!\b[a-zA-Z])(?<=[.!?])(\s+)/)
      for (const part of parts) {
        if (this.isCancelled(messageId)) {
          throw new Error('Agent execution cancelled by user')
        }
        if (part) {
          event.sender.send('agent:stream', { chunk: part, messageId, sessionId })
          await new Promise((resolve) => setTimeout(resolve, part.trim() ? 50 : 5))
        }
      }

      if (this.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      // ── 7. Atomically save assistant response and tool calls ──
      let assistantId = ''
      if (projectId && sessionId) {
        assistantId = conversationService.saveAssistantRun({
          sessionId,
          projectId,
          agentId,
          content: fullResponse,
          inputTokens: totalUsage.inputTokens,
          outputTokens: totalUsage.outputTokens,
          durationMs: executionDuration,
          reasoning: fullReasoning || undefined,
          reasoningParts,
          toolCalls: toolCallsToSave
        })
      }

      // No asynchronous boundary is allowed between the final cancel check,
      // persistence, and completion event.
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
      if (this.isCancelled(messageId)) {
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
      throw error
    } finally {
      this.activeExecutions.delete(messageId)
    }
  }

  /**
   * Stop/cancel an active execution by messageId.
   */
  stop(messageId: string): boolean {
    const execution = this.activeExecutions.get(messageId)
    if (execution) {
      execution.cancelled = true
      execution.abortController.abort()
      console.log(`Marked execution ${messageId} for cancellation`)
      return true
    }
    return false
  }

  private isCancelled(messageId: string): boolean {
    return this.activeExecutions.get(messageId)?.cancelled === true
  }
}

export const agentRuntime = new AgentRuntime()
export default agentRuntime
