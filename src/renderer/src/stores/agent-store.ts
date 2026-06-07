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
  /** The list of available agents in the application manifest */
  agents: Agent[]
  /** The currently selected agent that will execute tasks */
  activeAgent: Agent | null
  /** Flag indicating if the agent list has been loaded */
  isLoaded: boolean
  /** Simulates loading the agent list from the manifest */
  loadAgents: () => Promise<void>
  /** Sets the active agent */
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
