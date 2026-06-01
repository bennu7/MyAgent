export interface TerminalTab {
  id: string
  title: string
  status: 'active' | 'detached' | 'ended'
  cwd: string
}
