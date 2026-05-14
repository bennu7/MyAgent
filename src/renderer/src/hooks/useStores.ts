import { useEffect } from 'react'
import { useProjectStore, Project } from '../stores/project-store'
import { useAgentStore, Agent } from '../stores/agent-store'
import { useSettingsStore } from '../stores/settings-store'

export function useProjects(): {
  projects: Project[]
  activeProject: Project | null
  setActiveProject: (project: Project | null) => void
  deleteProject: (id: string) => Promise<void>
} {
  const { projects, activeProject, loadProjects, setActiveProject, deleteProject, isLoaded } =
    useProjectStore()

  useEffect(() => {
    if (!isLoaded) {
      loadProjects()
    }
  }, [isLoaded, loadProjects])

  return { projects, activeProject, setActiveProject, deleteProject }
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
  selectedModel: string
  availableModels: Array<{
    name: string
    displayName: string
    description: string
    supportedMethods: string[]
    type: 'text' | 'vision' | 'unknown'
  }>
  modelsError: string | null
  setSelectedModel: (model: string) => void
  setAvailableModels: (
    models: Array<{
      name: string
      displayName: string
      description: string
      supportedMethods: string[]
      type: 'text' | 'vision' | 'unknown'
    }>
  ) => void
  setModelsError: (error: string | null) => void
  loadModels: () => Promise<void>
} {
  const {
    apiKey,
    theme,
    loadSettings,
    setApiKey,
    setTheme,
    selectedModel,
    availableModels,
    modelsError,
    setSelectedModel,
    setAvailableModels,
    setModelsError,
    loadModels,
    isLoaded
  } = useSettingsStore()

  useEffect(() => {
    if (!isLoaded) {
      loadSettings()
    }
  }, [isLoaded, loadSettings])

  return {
    apiKey,
    theme,
    setApiKey,
    setTheme,
    selectedModel,
    availableModels,
    modelsError,
    setSelectedModel,
    setAvailableModels,
    setModelsError,
    loadModels
  }
}
