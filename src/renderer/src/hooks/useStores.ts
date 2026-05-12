import { useEffect } from 'react'
import { useProjectStore, Project } from '../stores/project-store'
import { useAgentStore, Agent } from '../stores/agent-store'
import { useSettingsStore } from '../stores/settings-store'

export function useProjects(): {
  projects: Project[]
  activeProject: Project | null
  setActiveProject: (project: Project | null) => void
} {
  const { projects, activeProject, loadProjects, setActiveProject, isLoaded } = useProjectStore()

  useEffect(() => {
    if (!isLoaded) {
      loadProjects()
    }
  }, [isLoaded, loadProjects])

  return { projects, activeProject, setActiveProject }
}

export function useAgents(): {
  agents: Agent[]
  activeAgent: Agent | null
  setActiveAgent: (agent: Agent | null) => void
} {
  const { agents, activeAgent, loadAgents, setActiveAgent, isLoaded } = useAgentStore()

  useEffect(() => {
    if (!isLoaded) {
      loadAgents()
    }
  }, [isLoaded, loadAgents])

  return { agents, activeAgent, setActiveAgent }
}

export function useSettings(): {
  apiKey: string | null | undefined
  theme: 'dark' | 'light'
  setApiKey: (key: string) => Promise<void>
  setTheme: (theme: 'dark' | 'light') => void
} {
  const { apiKey, theme, loadSettings, setApiKey, setTheme, isLoaded } = useSettingsStore()

  useEffect(() => {
    if (!isLoaded) {
      loadSettings()
    }
  }, [isLoaded, loadSettings])

  return { apiKey, theme, setApiKey, setTheme }
}
