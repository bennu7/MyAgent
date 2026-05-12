import { create } from 'zustand'

export interface Agent {
  id: string
  name: string
  model: string
  role: string
}

interface AgentState {
  agents: Agent[]
  activeAgent: Agent | null
  isLoaded: boolean
  loadAgents: () => Promise<void>
  setActiveAgent: (agent: Agent | null) => void
}

export const useAgentStore = create<AgentState>((set) => ({
  agents: [],
  activeAgent: null,
  isLoaded: false,
  loadAgents: async () => {
    const agents = await window.api.db.query<Agent>('SELECT * FROM agents')
    set({ agents, isLoaded: true })
  },
  setActiveAgent: (agent) => set({ activeAgent: agent })
}))
