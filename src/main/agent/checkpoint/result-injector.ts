import type { ToolExecutionCheckpoint, ExecutedTool } from './types'

export interface InjectionContext {
  checkpointId: string
  summaryText: string
  executedToolsSummary: string[]
  remainingBudget: {
    toolCalls: number
    tokens: number
    reads: number
    writes: number
  }
}

export class ResultInjector {
  /**
   * Generate injection context from checkpoint
   */
  generateContext(checkpoint: ToolExecutionCheckpoint): InjectionContext {
    const remainingBudget = {
      toolCalls: checkpoint.budgetMax.toolCalls - checkpoint.budgetUsed.toolCalls,
      tokens: checkpoint.budgetMax.tokens - checkpoint.budgetUsed.tokens,
      reads: checkpoint.budgetMax.reads - checkpoint.budgetUsed.reads,
      writes: checkpoint.budgetMax.writes - checkpoint.budgetUsed.writes
    }

    const summaryText = this.generateSummaryText(checkpoint)
    const executedToolsSummary = this.generateToolsSummary(checkpoint.executedTools)

    return {
      checkpointId: checkpoint.id,
      summaryText,
      executedToolsSummary,
      remainingBudget
    }
  }

  /**
   * Generate human-readable summary text
   */
  private generateSummaryText(checkpoint: ToolExecutionCheckpoint): string {
    const parts: string[] = []

    parts.push(`[📍 Checkpoint Resume: ${checkpoint.id}]`)
    parts.push(
      `Melanjutkan eksekusi dari step ${checkpoint.stepIndex} (${checkpoint.successCount}/${checkpoint.totalTools} tools berhasil).`
    )

    if (checkpoint.failedTool) {
      parts.push(
        `Tool terakhir gagal: ${checkpoint.failedTool.name} - ${checkpoint.failedTool.error || 'Unknown error'}`
      )
    }

    const budgetPercent = Math.round(
      (checkpoint.budgetUsed.toolCalls / checkpoint.budgetMax.toolCalls) * 100
    )
    parts.push(
      `Budget terpakai: ${budgetPercent}% (${checkpoint.budgetUsed.toolCalls}/${checkpoint.budgetMax.toolCalls} tool calls).`
    )

    parts.push(
      `Task awal: "${checkpoint.userPrompt.slice(0, 80)}${checkpoint.userPrompt.length > 80 ? '...' : ''}"`
    )

    return parts.join('\n')
  }

  /**
   * Generate compact tools summary
   */
  private generateToolsSummary(executedTools: ExecutedTool[]): string[] {
    const summary: string[] = []

    // Group by tool name
    const grouped = executedTools.reduce(
      (acc, tool) => {
        if (!acc[tool.name]) acc[tool.name] = []
        acc[tool.name].push(tool)
        return acc
      },
      {} as Record<string, ExecutedTool[]>
    )

    for (const [toolName, tools] of Object.entries(grouped)) {
      const successCount = tools.filter((t) => t.status === 'success').length
      const failedCount = tools.filter((t) => t.status === 'failed').length

      if (tools.length === 1) {
        const tool = tools[0]
        const statusIcon = tool.status === 'success' ? '✅' : '❌'
        summary.push(`${statusIcon} ${toolName}: ${this.formatArgs(tool.args)}`)
      } else {
        summary.push(
          `${toolName}: ${successCount} sukses${failedCount > 0 ? `, ${failedCount} gagal` : ''} (${tools.length} total)`
        )
      }
    }

    return summary
  }

  /**
   * Format tool arguments for display
   */
  private formatArgs(args: Record<string, unknown>): string {
    const keys = Object.keys(args)
    if (keys.length === 0) return '(no args)'

    const firstKey = keys[0]
    const firstValue = args[firstKey]

    if (typeof firstValue === 'string' && firstValue.length < 30) {
      return `${firstKey}="${firstValue}"`
    }

    return `${keys.length} arg${keys.length > 1 ? 's' : ''}`
  }

  /**
   * Inject context into system prompt
   */
  injectIntoSystemPrompt(systemPrompt: string, context: InjectionContext): string {
    const injection = [
      '',
      '---',
      '## 🔄 CHECKPOINT CONTINUATION ACTIVE',
      '',
      context.summaryText,
      '',
      '### Tools Already Executed:',
      ...context.executedToolsSummary.map((line) => `- ${line}`),
      '',
      '### Remaining Budget:',
      `- Tool calls: ${context.remainingBudget.toolCalls}`,
      `- Reads: ${context.remainingBudget.reads}`,
      `- Writes: ${context.remainingBudget.writes}`,
      '',
      '**IMPORTANT:** Jangan ulangi tool yang sudah berhasil. Lanjutkan dari tool berikutnya atau retry tool yang gagal.',
      '---',
      ''
    ].join('\n')

    return systemPrompt + injection
  }
}

export const resultInjector = new ResultInjector()
