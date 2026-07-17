import type { IPty } from 'node-pty'
import type { WebContents } from 'electron'

export interface TerminalSpawnRequest {
  projectId: string
  cwd?: string
  shell?: string
  cols?: number
  rows?: number
  title?: string
  agentId?: string
}

export interface TerminalSessionInfo {
  id: string
  projectId: string
  shell: string
  cwd: string
  status: 'active' | 'detached' | 'ended'
  pid?: number
  title?: string
  startedAt: string
  endedAt?: string | null
  exitCode?: number | null
  signal?: number | string | null
  /** Last detected shell/CLI prompt (Phase 13 M2). */
  lastPrompt?: string | null
  /** File path for persisted scrollback (Phase 13 M2). */
  scrollbackPath?: string | null
}

export interface TerminalRuntimeSession {
  id: string
  ptyProcess: IPty
  projectId: string
  cwd: string
  shell: string
  status: 'active' | 'detached' | 'ended'
  title: string
  startedAt: string
  buffer: string[] // Ring buffer for terminal output history
  listeners: Set<WebContents> // Attached web contents listening to data
  totalChunksPushed?: number // Total number of data chunks pushed to the buffer
}
