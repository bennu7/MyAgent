import { AgentEventEmitter, AgentExecutionContext } from '../runtime'
import db from '../../db'
import { providerGateway } from '../../providers/provider-gateway'
import { buildSystemPrompt } from '../../services/system-prompt-service'
import { agentSessionManager } from '../runtime'

function getGeneralFallbackModelAndProvider(
  selectedModel: string
): { model: string; provider: any } | null {
  try {
    const fallbackRow = db
      .prepare("SELECT value FROM app_settings WHERE key = 'general-fallback-model'")
      .get() as { value: string } | undefined
    const fallbackModel = fallbackRow?.value || ''
    if (fallbackModel && fallbackModel !== selectedModel) {
      const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
      if (fallbackProvider) {
        return { model: fallbackModel, provider: fallbackProvider }
      }
    }
  } catch (err) {
    console.warn('Failed to resolve general fallback model:', err)
  }
  return null
}

export interface Subtask {
  id: string
  title: string
  description: string
  workerType: 'coder' | 'research'
  prompt: string
  status: 'pending' | 'executing' | 'completed' | 'failed'
  result?: string
}

const PLANNER_DECOMPOSE_PROMPT = `
You are the Planner (Orchestrator) of a multi-agent system.
Your job is to analyze the user's request and decompose it into a sequence of small, independent subtasks.
Each subtask must be assigned to one of the following worker types:
- 'coder': For filesystem write/edit operations (creating files, applying code changes, modifying code files).
- 'research': For read-only workspace exploration, code searching, or web research (e.g. reading files, grep search, exa search).

You must respond with a JSON array of subtasks. Each subtask object must follow this schema:
{
  "id": "string (unique task identifier, e.g. task-1, task-2)",
  "title": "string (short title of the subtask)",
  "description": "string (detailed description of what needs to be done)",
  "workerType": "string (either 'coder' or 'research')",
  "prompt": "string (the specific prompt instruction for the worker agent)"
}

Example output:
\`\`\`json
[
  {
    "id": "task-1",
    "title": "Research math logic",
    "description": "Search the codebase for existing math helpers or utility files.",
    "workerType": "research",
    "prompt": "Search the codebase for math helpers or files with 'math' in the name. Read their contents."
  },
  {
    "id": "task-2",
    "title": "Create helper file",
    "description": "Create a new math helper file containing addition and multiplication functions.",
    "workerType": "coder",
    "prompt": "Create a new file 'src/utils/math.ts' with type-safe add(a, b) and multiply(a, b) functions in TypeScript."
  }
]
\`\`\`

IMPORTANT: Respond ONLY with the raw JSON array inside a markdown code block (fenced with \`\`\`json). Do not write any conversational text before or after the JSON.
`

export function isTaskComplex(prompt: string): boolean {
  const lowercase = prompt.toLowerCase()

  // Explicit multi-agent keywords
  if (
    lowercase.includes('multi-agent') ||
    lowercase.includes('orchestrator') ||
    lowercase.includes('worker') ||
    lowercase.includes('subtask') ||
    lowercase.includes('subtasks') ||
    lowercase.includes('planner')
  ) {
    return true
  }

  // Action verbs + step indicators (e.g. "and then", "after that", "first", "second")
  const actionVerbs = [
    'create',
    'build',
    'make',
    'buat',
    'tulis',
    'edit',
    'modify',
    'ubah',
    'refactor',
    'migrate',
    'test',
    'uji',
    'search',
    'cari',
    'find',
    'temukan'
  ]
  const sequentialIndicators = [
    'then',
    'kemudian',
    'after',
    'setelah',
    'first',
    'pertama',
    'second',
    'kedua',
    'lalu',
    'dan juga'
  ]

  let verbCount = 0
  let indicatorCount = 0

  for (const verb of actionVerbs) {
    if (lowercase.includes(verb)) verbCount++
  }
  for (const ind of sequentialIndicators) {
    if (lowercase.includes(ind)) indicatorCount++
  }

  // If prompt has multiple actions or sequence indicators and is decently long
  if ((verbCount >= 2 || indicatorCount >= 1) && prompt.length > 50) {
    return true
  }

  return false
}

export function parseSubtasks(text: string): Subtask[] {
  // Layer 1: Strict JSON parsing in code fence
  const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/)
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1].trim())
      if (Array.isArray(parsed)) {
        return parsed.map((item: any) => ({
          id: String(item.id || `task-${Math.random().toString(36).substring(2, 7)}`),
          title: String(item.title || 'Untitled Subtask'),
          description: String(item.description || ''),
          workerType: item.workerType === 'coder' ? 'coder' : 'research',
          prompt: String(item.prompt || ''),
          status: 'pending'
        }))
      }
    } catch {
      console.warn('[OrchestratorCoordinator] Strict JSON parsing failed, trying Layer 2 regex...')
    }
  }

  // Layer 2: Loose markdown bullet/regex parsing
  const subtasks: Subtask[] = []
  const bulletRegex =
    /(?:^|\n)[-*+]\s+\[\s*\]\s*([^:]+):\s*([^\n]+)(?:\n\s*([\s\S]*?)(?=(?:\n[-*+]\s+\[\s*\])|$))/g
  let match
  while ((match = bulletRegex.exec(text)) !== null) {
    const rawWorkerType = match[1].trim().toLowerCase()
    const description = match[2].trim()
    const prompt = match[3] ? match[3].trim() : description

    subtasks.push({
      id: `task-${subtasks.length + 1}`,
      title: `${rawWorkerType}: ${description.substring(0, 30)}...`,
      description,
      workerType: rawWorkerType.includes('coder') ? 'coder' : 'research',
      prompt,
      status: 'pending'
    })
  }

  if (subtasks.length > 0) {
    return subtasks
  }

  // Layer 3: Fallback (returns empty array, causing caller to fall back to single-agent mode)
  return []
}

export class OrchestratorCoordinator {
  async runPipeline(
    context: AgentExecutionContext,
    availableModels: any[]
  ): Promise<{ success: boolean; response: string; usage: any }> {
    const { event, prompt, selectedModel, messageId, sessionId, projectId } = context
    const executionStartTime = Date.now()

    // Log the parent orchestrator run to execution_runs table so worker runs can reference it as parent_run_id
    try {
      const { resolveSearchReadQuota } = await import('../runtime')
      const { resolveMaxAgentSteps } = await import('../runtime')
      const maxSteps = resolveMaxAgentSteps(context.maxSteps)
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps,
        model: selectedModel
      })
      const resolvedTier = context.agentTier || quotaResolution.recommendedTier

      if (projectId && sessionId) {
        db.prepare(
          'INSERT OR REPLACE INTO execution_runs (id, parent_run_id, session_id, project_id, agent_id, agent_tier, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
        ).run(
          messageId,
          null,
          sessionId,
          projectId,
          context.agentId || 'executor-agent',
          resolvedTier,
          'running'
        )
      }
    } catch (error) {
      console.error('Failed to log parent orchestrator run:', error)
    }

    // 1. Decompose Task
    event.emit('agent:stream', {
      chunk: `*[System: Complex task detected. Planner is formulating subtasks...]*\n\n`,
      messageId,
      sessionId
    })

    const provider = providerGateway.getProviderForModel(selectedModel)
    if (!provider) {
      throw new Error(`No provider found for model: ${selectedModel}`)
    }

    const { systemPrompt } = buildSystemPrompt(
      projectId,
      provider.id,
      sessionId,
      PLANNER_DECOMPOSE_PROMPT
    )

    let decomposeResponse
    let subtasks: Subtask[] = []

    try {
      decomposeResponse = await provider.generate({
        model: selectedModel,
        system: systemPrompt,
        messages: [{ role: 'user', content: prompt }]
      })
      subtasks = parseSubtasks(decomposeResponse.text || '')
    } catch (err) {
      console.warn(
        '[OrchestratorCoordinator] Decomposition failed on primary model, attempting fallback:',
        err
      )
      const fallback = getGeneralFallbackModelAndProvider(selectedModel)
      if (fallback) {
        try {
          console.log(
            `[OrchestratorCoordinator] Retrying decomposition with fallback model "${fallback.model}"...`
          )
          const fallbackSystem = buildSystemPrompt(
            projectId,
            fallback.provider.id,
            sessionId,
            PLANNER_DECOMPOSE_PROMPT
          ).systemPrompt
          decomposeResponse = await fallback.provider.generate({
            model: fallback.model,
            system: fallbackSystem,
            messages: [{ role: 'user', content: prompt }]
          })
          subtasks = parseSubtasks(decomposeResponse.text || '')
        } catch (fallbackErr) {
          console.error(
            '[OrchestratorCoordinator] Decomposition fallback also failed:',
            fallbackErr
          )
        }
      }
    }

    // Layer 3 Fallback check: if no subtasks decomposed, fail gracefully back to single agent
    if (subtasks.length === 0) {
      console.log(
        '[OrchestratorCoordinator] Fallback to single-agent runtime: Decomposer failed or returned empty subtasks.'
      )
      event.emit('agent:stream', {
        chunk: `*[System: Subtask decomposition failed. Falling back to single-agent mode...]*\n\n`,
        messageId,
        sessionId
      })
      const { agentRuntime } = await import('../agent-runtime')
      return agentRuntime.execute(event, {
        agentId: context.agentId,
        prompt,
        model: selectedModel,
        projectId,
        messageId,
        sessionId,
        maxSteps: context.maxSteps
      })
    }

    // Emit initial subtask list to the UI
    event.emit('agent:subtasks-decomposed', {
      messageId,
      sessionId,
      subtasks: subtasks.map((st) => ({
        id: st.id,
        title: st.title,
        description: st.description,
        workerType: st.workerType,
        status: st.status
      }))
    })

    // Log orchestration start
    try {
      const orchestrateRunId = messageId
      db.prepare(
        `INSERT INTO orchestration_logs (id, session_id, event_type, model_id, task_summary)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        orchestrateRunId,
        sessionId || 'unknown',
        'orchestration_started',
        selectedModel,
        `Decomposed task into ${subtasks.length} subtasks.`
      )
    } catch (dbErr) {
      console.warn('[OrchestratorCoordinator] Failed to insert orchestration start log:', dbErr)
    }

    // 2. Select Worker Model (use auto-routing fast model if enabled, otherwise fast model from same provider, fallback to primary)
    let workerModel = selectedModel
    const isModelFree = (mId: string) => {
      const lower = mId.toLowerCase()
      return lower.includes('-free') || lower.includes(':free') || lower === 'free'
    }

    try {
      if (isModelFree(selectedModel)) {
        // Find a fast free model from the same provider
        const fastFreeModel = availableModels.find(
          (m) =>
            m.provider === provider.id &&
            /(?:^|[-_./])(flash|mini|haiku)(?:$|[-_./])/i.test(m.name) &&
            isModelFree(m.id)
        )
        if (fastFreeModel) {
          workerModel = fastFreeModel.id
          console.log(
            `[OrchestratorCoordinator] Primary model is free. Selected fast free model "${workerModel}" for Worker.`
          )
        } else {
          // Find any free model from the same provider
          const anyFreeModel = availableModels.find(
            (m) => m.provider === provider.id && isModelFree(m.id)
          )
          if (anyFreeModel) {
            workerModel = anyFreeModel.id
            console.log(
              `[OrchestratorCoordinator] Primary model is free. Selected fallback free model "${workerModel}" for Worker.`
            )
          } else {
            workerModel = selectedModel
            console.log(
              `[OrchestratorCoordinator] Primary model is free. No other free models found in provider, using primary model "${workerModel}" for Worker.`
            )
          }
        }
      } else {
        const routeEnabledRow = db
          .prepare("SELECT value FROM app_settings WHERE key = 'auto-route-enabled'")
          .get() as { value: string } | undefined
        const autoRouteEnabled = routeEnabledRow?.value === 'true'

        if (autoRouteEnabled) {
          const modelRow = db
            .prepare("SELECT value FROM app_settings WHERE key = 'auto-route-fast-model'")
            .get() as { value: string } | undefined
          if (modelRow?.value) {
            workerModel = modelRow.value
            console.log(
              `[OrchestratorCoordinator] Auto-routing active. Using Fast Tier model "${workerModel}" for Worker.`
            )
          }
        } else {
          // Find a fast model from the same provider
          const fastModel = availableModels.find(
            (m) =>
              m.provider === provider.id &&
              /(?:^|[-_./])(flash|mini|haiku)(?:$|[-_./])/i.test(m.name)
          )
          if (fastModel) {
            workerModel = fastModel.name
            console.log(
              `[OrchestratorCoordinator] Auto-routing inactive. Using fallback fast model "${workerModel}" from provider "${provider.id}".`
            )
          } else {
            console.log(
              `[OrchestratorCoordinator] Auto-routing inactive & no fast model found in provider. Using primary model "${workerModel}".`
            )
          }
        }
      }
    } catch (err) {
      console.warn('[OrchestratorCoordinator] Failed to select worker model:', err)
      const fastModel = availableModels.find(
        (m) =>
          m.provider === provider.id && /(?:^|[-_./])(flash|mini|haiku)(?:$|[-_./])/i.test(m.name)
      )
      if (fastModel) {
        workerModel = fastModel.name
      }
    }

    const { agentRuntime } = await import('../agent-runtime')
    const results: string[] = []
    let totalInputTokens = decomposeResponse.usage?.inputTokens || 0
    let totalOutputTokens = decomposeResponse.usage?.outputTokens || 0

    // 3. Execute Subtasks Sequentially
    for (let i = 0; i < subtasks.length; i++) {
      if (agentSessionManager.isCancelled(messageId)) {
        throw new Error('Agent execution cancelled by user')
      }

      const subtask = subtasks[i]
      subtask.status = 'executing'

      event.emit('agent:subtask-status', {
        messageId,
        sessionId,
        subtaskId: subtask.id,
        status: 'executing'
      })

      // We intercept worker streaming chunks and emit them specifically for the subtask accordion in UI
      const workerEventEmitter: AgentEventEmitter = {
        emit: (channel: string, payload: any) => {
          if (channel === 'agent:stream' && payload.chunk) {
            event.emit('agent:subtask-stream', {
              subtaskId: subtask.id,
              chunk: payload.chunk,
              messageId,
              sessionId
            })
          }
        }
      }

      console.log(
        `[OrchestratorCoordinator] Running subtask "${subtask.title}" (Worker: ${subtask.workerType}, Model: ${workerModel})`
      )

      try {
        const workerPrompt = `You are a specialized worker agent of type "${subtask.workerType}".
          Task: ${subtask.prompt}
          Prior worker execution results:
          ${results.map((r, idx) => `[Worker ${idx + 1} Result]:\n${r}`).join('\n\n')}
          Perform the task now.`

        const workerResult = await agentRuntime.executeWorker(workerEventEmitter, {
          agentId: `${subtask.workerType}-worker`,
          prompt: workerPrompt,
          model: workerModel,
          projectId,
          sessionId,
          parentRunId: messageId,
          maxSteps: 30
        })

        if (workerResult.success) {
          subtask.status = 'completed'
          subtask.result = workerResult.response
          results.push(workerResult.response)
          if (workerResult.usage) {
            totalInputTokens += workerResult.usage.inputTokens || 0
            totalOutputTokens += workerResult.usage.outputTokens || 0
          }

          event.emit('agent:subtask-status', {
            messageId,
            sessionId,
            subtaskId: subtask.id,
            status: 'completed',
            result: workerResult.response.slice(0, 500) // send short preview
          })
        } else {
          throw new Error(workerResult.response || 'Worker execution failed')
        }
      } catch (err: any) {
        console.error(`[OrchestratorCoordinator] Subtask "${subtask.title}" failed:`, err)
        subtask.status = 'failed'
        subtask.result = err.message || String(err)

        event.emit('agent:subtask-status', {
          messageId,
          sessionId,
          subtaskId: subtask.id,
          status: 'failed',
          result: subtask.result
        })

        if (agentSessionManager.isCancelled(messageId)) {
          throw err
        }

        // Stop the pipeline on worker failure and synthesize failure response
        break
      }
    }

    const overallSuccess = subtasks.every((st) => st.status === 'completed')

    // 4. Synthesize Final Answer
    event.emit('agent:stream', {
      chunk: `\n\n*[System: Worker tasks completed. Planner is synthesizing final response...]*\n\n`,
      messageId,
      sessionId
    })

    const finalSynthesisPrompt = `Synthesis Prompt:
      The user requested: "${prompt}"

      We decomposed the task and executed workers sequentially. Here are the worker execution results:
      ${subtasks
        .map((st) => `- Subtask "${st.title}" (${st.status}): ${st.result || 'No output'}`)
        .join('\n\n')}

      Synthesize these results into a unified, clean, and comprehensive final response for the user. Highlight any issues encountered.`

    if (agentSessionManager.isCancelled(messageId)) {
      throw new Error('Agent execution cancelled by user')
    }

    let synthesisResponse
    try {
      synthesisResponse = await provider.generate({
        model: selectedModel,
        system: buildSystemPrompt(projectId, provider.id, sessionId).systemPrompt,
        messages: [{ role: 'user', content: finalSynthesisPrompt }]
      })
    } catch (err) {
      console.warn(
        '[OrchestratorCoordinator] Synthesis failed on primary model, attempting fallback:',
        err
      )
      const fallback = getGeneralFallbackModelAndProvider(selectedModel)
      if (fallback) {
        try {
          console.log(
            `[OrchestratorCoordinator] Retrying synthesis with fallback model "${fallback.model}"...`
          )
          synthesisResponse = await fallback.provider.generate({
            model: fallback.model,
            system: buildSystemPrompt(projectId, fallback.provider.id, sessionId).systemPrompt,
            messages: [{ role: 'user', content: finalSynthesisPrompt }]
          })
        } catch (fallbackErr) {
          console.error('[OrchestratorCoordinator] Synthesis fallback also failed:', fallbackErr)
        }
      }

      if (!synthesisResponse) {
        console.warn(
          '[OrchestratorCoordinator] Synthesis failed completely. Generating structured text fallback.'
        )
        const fallbackText = [
          overallSuccess
            ? 'Here is the summary of the completed tasks:'
            : 'Some tasks failed during execution. Here is the partial progress:',
          '',
          ...subtasks.map((st) => `### ${st.title} (${st.status})\n${st.result || 'No output'}`)
        ].join('\n')
        synthesisResponse = {
          text: fallbackText,
          usage: { inputTokens: 0, outputTokens: 0 }
        }
      }
    }

    if (synthesisResponse.usage) {
      totalInputTokens += synthesisResponse.usage.inputTokens || 0
      totalOutputTokens += synthesisResponse.usage.outputTokens || 0
    }

    // Log orchestration end
    try {
      db.prepare(
        `INSERT INTO orchestration_logs (id, session_id, event_type, model_id, task_summary, result_summary, token_used)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `end-${messageId}`,
        sessionId || 'unknown',
        'orchestration_ended',
        selectedModel,
        `Executed ${subtasks.filter((st) => st.status === 'completed').length}/${subtasks.length} subtasks successfully.`,
        synthesisResponse.text ? 'Synthesis completed.' : 'Synthesis empty.',
        totalInputTokens + totalOutputTokens
      )
    } catch (dbErr) {
      console.warn('[OrchestratorCoordinator] Failed to insert orchestration end log:', dbErr)
    }

    // Send final stream chunks of synthesized response
    if (synthesisResponse.text) {
      event.emit('agent:stream', {
        chunk: synthesisResponse.text,
        messageId,
        sessionId
      })
    }

    // Save parent orchestrator run to conversations and emit agent:stream-end
    context.fullResponse = synthesisResponse.text || ''
    context.totalUsage = {
      inputTokens: totalInputTokens,
      outputTokens: totalOutputTokens,
      cachedReadTokens: 0,
      cacheCreationTokens: 0
    }

    try {
      const { saveAssistantRunAndEmitEnd } = await import('../llm')
      const executionDuration = Date.now() - executionStartTime
      saveAssistantRunAndEmitEnd(context, executionDuration, [])

      if (projectId && sessionId) {
        db.prepare('UPDATE execution_runs SET status = ? WHERE id = ?').run(
          overallSuccess ? 'completed' : 'failed',
          messageId
        )
      }
    } catch (dbErr) {
      console.error(
        '[OrchestratorCoordinator] Failed to save assistant run / update status:',
        dbErr
      )
    }

    return {
      success: overallSuccess,
      response: synthesisResponse.text || '',
      usage: {
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens
      }
    }
  }
}

export const orchestratorCoordinator = new OrchestratorCoordinator()
