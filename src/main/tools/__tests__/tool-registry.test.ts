import { describe, it, expect } from 'vitest'
import { toolRegistry } from '../tool-registry'
import type { ToolDefinition } from '../../providers/types'

describe('Tool Registry', () => {
  it('should return error for unregistered tool', async () => {
    const result = await toolRegistry.execute('nonExistentTool', {}, {})
    expect(result).toEqual({ error: 'Tool not found: nonExistentTool' })
  })

  it('should catch and return handler errors gracefully', async () => {
    const mockTool: ToolDefinition = {
      name: 'mockErrorTool',
      description: 'A tool that throws an error',
      parameters: { type: 'object', properties: {} }
    }

    toolRegistry.register(mockTool, async () => {
      throw new Error('Simulated tool failure')
    })

    const result = await toolRegistry.execute('mockErrorTool', {}, {})
    expect(result).toEqual({ error: 'Simulated tool failure' })
  })

  it('should successfully execute a registered tool', async () => {
    const mockTool: ToolDefinition = {
      name: 'mockSuccessTool',
      description: 'A tool that succeeds',
      parameters: { type: 'object', properties: {} }
    }

    toolRegistry.register(mockTool, async (args, _context) => {
      return { success: true, value: args.val }
    })

    const result = await toolRegistry.execute('mockSuccessTool', { val: 42 }, {})
    expect(result).toEqual({ success: true, value: 42 })
  })
})
