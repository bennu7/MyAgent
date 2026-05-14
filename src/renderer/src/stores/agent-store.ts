import { create } from 'zustand'

export interface Agent {
  id: string
  name: string
  role: string
}

export const AGENT_MANIFEST: Agent[] = [
  { id: 'planner-agent', name: 'Planner', role: 'planner' },
  { id: 'executor-agent', name: 'Executor', role: 'executor' },
  { id: 'reviewer-agent', name: 'Reviewer', role: 'reviewer' }
]

interface AgentState {
  agents: Agent[]
  activeAgent: Agent | null
  isLoaded: boolean
  loadAgents: () => Promise<void>
  setActiveAgent: (agent: Agent | null) => void
}

export const useAgentStore = create<AgentState>((set) => ({
  agents: AGENT_MANIFEST,
  activeAgent: AGENT_MANIFEST[1],
  isLoaded: false,
  loadAgents: async () => {
    set({ isLoaded: true })
  },
  setActiveAgent: (agent) => set({ activeAgent: agent })
}))
