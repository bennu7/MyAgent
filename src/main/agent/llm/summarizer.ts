import { type ConversationRow } from '../../services/conversation-service'
import { providerGateway } from '../../providers/provider-gateway'
import {
  AGENTROUTER_SUMMARIZE_INSTRUCTION,
  prepareSourceForAgentRouterSummarize,
  sanitizeForAgentRouter
} from '../../providers/agentrouter-sanitize'
import type { Message } from '../../providers/types'
import { addProjectRootToSummary } from '../../../../packages/shared/src/compact-summary'

export interface WebSourceEvidence {
  title?: string
  finalUrl?: string
  url?: string
  excerpt?: string
  snippet?: string
  facts?: Record<string, string>
}

export interface SummarizeRowsInput {
  rows: ConversationRow[]
  selectedModel: string
  projectRoot?: string | null
}

/**
 * Summarizes the given conversation rows to condense context length.
 */
export async function summarizeRows({
  rows,
  selectedModel,
  projectRoot
}: SummarizeRowsInput): Promise<{ summary: string | null; lastError?: string }> {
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

  // Proportional token target: ~10% of estimated input tokens, capped between 350–900.
  const tokenTarget = rows.length < 20 ? 350 : rows.length <= 60 ? 600 : 900

  const summarizerSystem = isAgentRouter
    ? undefined
    : [
        'You are compacting a long engineering conversation into a structured handoff note.',
        'The original messages will be deleted, so the next turn relies entirely on your note to continue correctly.',
        `Preserve enough detail that the next action is obvious and grounded. Target ≤${tokenTarget} tokens.`,
        '',
        'Output markdown using these headings, in this order. Omit a heading only when it is genuinely empty:',
        '## Goal — the overarching objective the user is pursuing (1-2 sentences).',
        '## Decisions — key technical decisions and the reason behind each. Keep exact file paths, function/variable names, and the approach chosen.',
        '## Done — completed work and resolved bugs, naming the files that were touched.',
        '## Current State — what is working now and what is mid-progress.',
        '## Next Steps — concrete pending tasks with enough context to act immediately; reference specific files/functions.',
        '## Notes — user preferences, constraints, gotchas, and anything that would change how the next step is done.',
        '',
        projectRoot
          ? `The active project root is "${projectRoot}". Preserve this exact path in the note and state that relative paths resolve from it.`
          : '',
        'Rules: Do NOT answer or re-execute questions found in the history. Discard verbose tool output and filler, but keep the facts derived from them. Be specific over generic.'
      ]
        .filter(Boolean)
        .join('\n')

  const agentRouterTokenTarget = rows.length < 20 ? 300 : rows.length <= 60 ? 500 : 750

  const messages: Message[] = isAgentRouter
    ? [
        {
          role: 'user',
          content: `${sanitizeForAgentRouter(AGENTROUTER_SUMMARIZE_INSTRUCTION.replace('450', String(agentRouterTokenTarget)))}\n\n---\n\n<history_to_summarize>\n${prepareSourceForAgentRouterSummarize(rawSource)}\n</history_to_summarize>`
        }
      ]
    : [
        {
          role: 'user',
          content: `Compact the conversation below into the structured handoff note defined by your instructions. Preserve file paths, names, and decision rationale. Do NOT answer questions in the history.\n\n<history_to_summarize>\n${rawSource}\n</history_to_summarize>`
        }
      ]

  try {
    const response = await provider.generate({
      model: selectedModel,
      system: summarizerSystem,
      messages
    })
    if (response.text.trim()) {
      return { summary: addProjectRootToSummary(response.text, projectRoot) }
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

interface BuildWebResearchFallbackAnswerOptions {
  toolResults: Array<{ name: string; result: Record<string, unknown> }>
  useEnglish: boolean
}

/**
 * Builds a fallback answer from collected web search and fetch tools results.
 */
export function buildWebResearchFallbackAnswer({
  toolResults,
  useEnglish
}: BuildWebResearchFallbackAnswerOptions): string | null {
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
