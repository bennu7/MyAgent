import db from './db'
import { registerFilesystemTools } from './tools/filesystem-tools'
import { registerGitTools } from './tools/git-tools'
import { registerWebTools } from './tools/web-tools'
import { registerTerminalTools } from './tools/terminal-tools'
import { registerContext7Tools } from './tools/context7-tools'
import { registerVisionTools } from './tools/vision-tools'
import { registerMcpAgentTools } from './tools/mcp-agent-tools'

import { registerSettingsIpcHandlers } from './ipc/settings-ipc'
import { registerTerminalIpcHandlers } from './ipc/terminal-ipc'
import { registerProjectIpcHandlers } from './ipc/project-ipc'
import { registerChatSessionIpcHandlers } from './ipc/chat-session-ipc'
import { registerCustomModelIpcHandlers } from './ipc/custom-model-ipc'
import { registerCustomProviderIpcHandlers } from './ipc/custom-provider-ipc'
import { registerToolCallIpcHandlers } from './ipc/tool-call-ipc'
import { registerDebugIpcHandlers } from './ipc/debug-ipc'
import { registerModelIpcHandlers } from './ipc/model-ipc'
import { registerConversationIpcHandlers } from './ipc/conversation-ipc'
import { registerAgentIpcHandlers } from './ipc/agent-ipc'
import { registerExportIpcHandlers } from './ipc/export-ipc'
import { registerCheckpointHandlers } from './ipc/checkpoint-handlers'
import { registerWorkspaceIpcHandlers } from './ipc/workspace-ipc'
import { registerGitIpcHandlers } from './ipc/git-ipc'
import { registerTokenUsageIpcHandlers } from './ipc/token-usage-ipc'
import { registerMcpIpcHandlers } from './ipc/mcp-ipc'
import { registerPlaybookIpcHandlers } from './ipc/playbook-ipc'

import { buildSystemPrompt } from './services/system-prompt-service'
import { rehydrateHistory, loadAvailableModels, summarizeRows } from './agent'

// Initialize tools
registerFilesystemTools()
registerGitTools()
registerWebTools()
registerTerminalTools()
registerContext7Tools()
registerVisionTools()
registerMcpAgentTools()

// Orphan live rows from previous process (crash / hard kill) → restorable detached.
// Graceful quit already detaches via terminalManager.destroyAll().
try {
  db.prepare("UPDATE terminal_sessions SET status = 'detached' WHERE status = 'active'").run()
} catch (e) {
  console.error('Failed to mark orphan terminal sessions as detached on startup:', e)
}

export function registerIpcHandlers(): void {
  registerSettingsIpcHandlers()
  registerTerminalIpcHandlers()
  registerProjectIpcHandlers()
  registerChatSessionIpcHandlers()
  registerCustomModelIpcHandlers()
  registerCustomProviderIpcHandlers()
  registerToolCallIpcHandlers()
  registerDebugIpcHandlers()
  registerExportIpcHandlers()
  registerModelIpcHandlers({
    buildSystemPrompt,
    rehydrateHistory,
    loadAvailableModels
  })
  registerConversationIpcHandlers({
    buildSystemPrompt,
    rehydrateHistory,
    loadAvailableModels,
    summarizeRows
  })
  registerAgentIpcHandlers()
  registerCheckpointHandlers()
  registerWorkspaceIpcHandlers()
  registerGitIpcHandlers()
  registerTokenUsageIpcHandlers()
  registerMcpIpcHandlers()
  registerPlaybookIpcHandlers()
}
