import type { FunctionDeclaration, Tool } from '@google/genai'
import type { ToolDefinition } from '../providers/types'

type ToolHandler = (
  args: Record<string, unknown>,
  context: Record<string, unknown>
) => Record<string, unknown> | Promise<Record<string, unknown>>

interface RegisteredTool {
  definition: ToolDefinition
  handler: ToolHandler
}

class ToolRegistry {
  private tools: Map<string, RegisteredTool> = new Map()

  register(definition: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(definition.name, { definition, handler })
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition)
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    context: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const tool = this.tools.get(name)
    if (!tool) {
      return { error: `Tool not found: ${name}` }
    }
    try {
      return await tool.handler(args, context)
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) }
    }
  }

  toGeminiFormat(): Tool[] {
    const declarations: FunctionDeclaration[] = Array.from(this.tools.values()).map((t) => ({
      name: t.definition.name,
      description: t.definition.description,
      parameters: t.definition.parameters as any
    }))
    return [{ functionDeclarations: declarations }]
  }

  toOpenAIFormat(): any[] {
    return Array.from(this.tools.values()).map((t) => ({
      type: 'function',
      function: {
        name: t.definition.name,
        description: t.definition.description,
        parameters: t.definition.parameters
      }
    }))
  }
}

export const toolRegistry = new ToolRegistry()
