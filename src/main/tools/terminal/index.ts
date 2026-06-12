import { toolRegistry } from '../tool-registry'
import { TERMINAL_TOOLS } from './terminal-definitions'
import {
  handleTerminalListSessions,
  handleTerminalExec,
  handleTerminalReadOutput,
  handleTerminalSendInput,
  handleTerminalReadSessionHistory
} from './terminal-handlers'

export { TERMINAL_TOOLS } from './terminal-definitions'
export {
  handleTerminalListSessions,
  handleTerminalExec,
  handleTerminalReadOutput,
  handleTerminalSendInput,
  handleTerminalReadSessionHistory
} from './terminal-handlers'
export {
  decodeCommandEscapes,
  cleanTerminalOutputLines,
  cleanTerminalOutputText,
  getPromptInfo
} from './terminal-output-parser'

export function registerTerminalTools(): void {
  TERMINAL_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'terminal_list_sessions':
        toolRegistry.register(tool, handleTerminalListSessions)
        break
      case 'terminal_exec':
        toolRegistry.register(tool, handleTerminalExec)
        break
      case 'terminal_read_output':
        toolRegistry.register(tool, handleTerminalReadOutput)
        break
      case 'terminal_send_input':
        toolRegistry.register(tool, handleTerminalSendInput)
        break
      case 'terminal_read_session_history':
        toolRegistry.register(tool, handleTerminalReadSessionHistory)
        break
    }
  })
}
