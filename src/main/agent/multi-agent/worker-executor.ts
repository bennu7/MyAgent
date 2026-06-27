import db from '../../db'
import { conversationService } from '../../services/conversation-service'
import { triggerCompletionNotification } from '../runtime'
import { createToolGovernorState } from '../governor'
import { extractFocusedRoot } from '../governor'

interface MultiAgentExecutorOptions {
  prompt: string
  projectId?: string
  sessionId?: string
  messageId: string
  selectedModel: string
  agentId: string
  agentTier?: string
  images?: any[]
  availableModels: any[]
  eventEmitter: any
  providerId: string
  parentRunId?: string
  maxStepsInput?: number
  isWorker?: boolean
}

/**
 * Runs the Multi-Agent Sequential pipeline (Orchestrator-Worker Coordinator)
 * if enabled in the application settings and the query task is classified as complex.
 */
export async function runMultiAgentPipelineIfEnabled({
  prompt,
  projectId,
  sessionId,
  messageId,
  selectedModel,
  agentId,
  agentTier,
  images,
  availableModels,
  eventEmitter,
  providerId,
  parentRunId,
  maxStepsInput,
  isWorker = false
}: MultiAgentExecutorOptions): Promise<{ success: boolean; response: string; usage: any } | null> {
  if (isWorker) return null

  try {
    const multiAgentEnabledRow = db
      .prepare("SELECT value FROM app_settings WHERE key = 'multi-agent-enabled'")
      .get() as { value: string } | undefined
    const isMultiAgentEnabled = multiAgentEnabledRow ? multiAgentEnabledRow.value === 'true' : false

    if (isMultiAgentEnabled) {
      const { isTaskComplex, orchestratorCoordinator } = await import('./coordinator')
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
          focusedRoot: extractFocusedRoot(prompt) || undefined,
          useEnglishPrompt: providerId === 'agentrouter',
          providerId,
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
          totalUsage: {
            inputTokens: 0,
            outputTokens: 0,
            cachedReadTokens: 0,
            cacheCreationTokens: 0
          },
          messages: [],
          readRangeHistory: [],
          fullReadHistory: new Set(),
          writeHistory: [],
          locatedTargets: new Map(),
          searchHistory: [],
          toolGovernor: createToolGovernorState(0)
        }
        const result = await orchestratorCoordinator.runPipeline(
          coordinatorContext,
          availableModels
        )
        triggerCompletionNotification(sessionId, result.success, isWorker)
        return result
      }
    }
  } catch (err) {
    console.error('Failed to run multi-agent pipeline:', err)
  }

  return null
}
