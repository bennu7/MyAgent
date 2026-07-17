export interface TerminalIpc {
  terminal: {
    spawn: (request: {
      projectId: string
      cwd?: string
      shell?: string
      cols?: number
      rows?: number
      title?: string
      agentId?: string
    }) => Promise<{
      id: string
      projectId: string
      shell: string
      cwd: string
      status: 'active' | 'detached' | 'ended'
      pid?: number
      title?: string
      startedAt: string
    }>
    write: (sessionId: string, data: string) => void
    attach: (sessionId: string) => Promise<{
      session: {
        id: string
        projectId: string
        shell: string
        cwd: string
        status: 'active' | 'detached' | 'ended'
        pid?: number
        title?: string
        startedAt: string
      }
      buffer: string[]
    }>
    onData: (callback: (event: { sessionId: string; data: string }) => void) => () => void
    onExit: (
      callback: (event: {
        sessionId: string
        exitCode: number | null
        signal: string | number | null
      }) => void
    ) => () => void
    onError: (callback: (event: { sessionId: string; error: string }) => void) => () => void
    resize: (sessionId: string, cols: number, rows: number) => void
    list: (projectId?: string) => Promise<
      Array<{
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
        lastPrompt?: string | null
        scrollbackPath?: string | null
      }>
    >
    kill: (sessionId: string) => Promise<{ success: boolean }>
    rename: (sessionId: string, title: string) => Promise<{ success: boolean }>
    /** Phase 13 M2: read file-backed scrollback for a session. */
    getScrollback: (sessionId: string) => Promise<{
      sessionId: string
      text: string
      path: string | null
    }>
    /**
     * Phase 13 M2: spawn a new live PTY from a detached session's metadata,
     * inject scrollback preview, and rebind chat sessions.
     */
    respawn: (sessionId: string) => Promise<{
      session: {
        id: string
        projectId: string
        shell: string
        cwd: string
        status: 'active' | 'detached' | 'ended'
        pid?: number
        title?: string
        startedAt: string
      }
      previousSessionId: string
    }>
  }
}
