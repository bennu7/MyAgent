import type { TerminalIpc } from './terminal'
import type { AgentIpc } from './agent'
import type { DbIpc } from './db'
import type { SettingsIpc } from './settings'
import type { ModelsIpc } from './models'
import type { TokenIpc } from './token'
import type { TokenUsageIpc } from './tokenUsage'
import type { ProjectIpc } from './project'
import type { DialogIpc } from './dialog'
import type { ConversationIpc } from './conversation'
import type { ChatSessionIpc } from './chatSession'
import type { ToolCallIpc } from './toolCall'
import type { CustomModelIpc } from './customModel'
import type { CustomProviderIpc } from './customProvider'
import type { WorkspaceIpc } from './workspace'
import type { GitIpc } from './git'
import type { McpIpc } from './mcp'
import type { PlaybookIpc } from './playbook'

export type IpcApi = TerminalIpc &
  AgentIpc &
  DbIpc &
  SettingsIpc &
  ModelsIpc &
  TokenIpc &
  TokenUsageIpc &
  ProjectIpc &
  DialogIpc &
  ConversationIpc &
  ChatSessionIpc &
  ToolCallIpc &
  CustomModelIpc &
  CustomProviderIpc &
  WorkspaceIpc &
  GitIpc &
  McpIpc &
  PlaybookIpc

export * from './shared'

declare global {
  interface Window {
    api: IpcApi
    electron: {
      process: {
        versions: {
          electron: string
          chrome: string
          node: string
          [key: string]: string
        }
      }
      ipcRenderer: {
        send: (channel: string, ...args: unknown[]) => void
        on: (channel: string, func: (...args: unknown[]) => void) => void
        invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
      }
    }
  }
}
