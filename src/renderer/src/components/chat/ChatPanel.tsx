import { useState, useEffect, useRef } from 'react'
import { useAgents, useSettings, useProjects } from '../../hooks/useStores'
import { useChatHistory } from '../../hooks/useChatHistory'
import { Message } from '../../types/chat'
import ChatTopBar from './ChatTopBar'
import ChatMessageList from './ChatMessageList'
import ChatInputBar from './ChatInputBar'
import { useSessionTokens } from '../../hooks/chat/useSessionTokens'
import { useChatToolCalls } from '../../hooks/chat/useChatToolCalls'
import { useAgentExecution } from '../../hooks/chat/useAgentExecution'

interface Props {
  onOpenSettings: () => void
}

export default function ChatPanel({ onOpenSettings }: Props): React.JSX.Element {
  const { activeAgent } = useAgents()
  const { selectedModel, providers, markModelAsCongested, clearModelCongestion, availableModels } =
    useSettings()
  const { activeProject } = useProjects()
  const { loadHistory, clearHistory } = useChatHistory()

  const [messages, setMessages] = useState<Message[]>([])
  const [openDropdown, setOpenDropdown] = useState<'agent' | 'model' | null>(null)
  const [lastTokenUsage, setLastTokenUsage] = useState<{
    inputTokens: number
    outputTokens: number
  } | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)

  const sessionName = 'MyAgent Workspace'

  // Load chat history when project or agent changes
  useEffect(() => {
    const loadChatHistory = async () => {
      if (activeProject?.id && activeAgent?.id) {
        const history = await loadHistory(activeProject.id, activeAgent.id, activeAgent.name)
        setMessages(history)

        // Find last assistant message that has token info
        const lastAssistantMsg = [...history]
          .reverse()
          .find(
            (msg) =>
              msg.role === 'assistant' &&
              msg.inputTokens !== undefined &&
              msg.outputTokens !== undefined
          )

        if (lastAssistantMsg) {
          setLastTokenUsage({
            inputTokens: lastAssistantMsg.inputTokens!,
            outputTokens: lastAssistantMsg.outputTokens!
          })
        } else {
          setLastTokenUsage(null)
        }
      } else {
        setMessages([])
        setLastTokenUsage(null)
      }
    }
    loadChatHistory()
  }, [activeProject?.id, activeAgent?.id, loadHistory])

  // Hooks
  const { toolCallsMap, setLiveToolCalls, replacePersistedToolCalls } = useChatToolCalls({
    messages,
    projectId: activeProject?.id
  })

  const { input, setInput, sessionTokenBase, inputTokenEstimate } = useSessionTokens({
    projectId: activeProject?.id,
    agentId: activeAgent?.id,
    selectedModel,
    messageCount: messages.length
  })

  const { isLoading, isCompressingContext, handleSend, handleCancel } = useAgentExecution({
    activeAgent,
    activeProject,
    selectedModel,
    providers,
    setMessages,
    setLastTokenUsage,
    setLiveToolCalls,
    replacePersistedToolCalls,
    markModelAsCongested,
    clearModelCongestion,
    onOpenSettings
  })

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  const handleClearHistory = async () => {
    if (activeProject?.id && activeAgent?.id) {
      await clearHistory(activeProject.id, activeAgent.id)
      setMessages([])
      setLastTokenUsage(null)
    }
  }

  const hasApiKey = Object.values(providers).some((p) => p.apiKey)

  return (
    <div className="flex flex-col h-full">
      <ChatTopBar
        sessionName={sessionName}
        modelName={selectedModel}
        projectPath={activeProject?.path}
        onClearHistory={handleClearHistory}
      />

      <ChatMessageList
        messages={messages}
        toolCallsMap={toolCallsMap}
        isLoading={isLoading}
        isCompressingContext={isCompressingContext}
        hasApiKey={hasApiKey}
        messagesEndRef={messagesEndRef}
        onOpenSettings={onOpenSettings}
      />

      <ChatInputBar
        input={input}
        isLoading={isLoading}
        inputTokenEstimate={inputTokenEstimate}
        sessionTokenBase={sessionTokenBase}
        lastTokenUsage={lastTokenUsage}
        selectedModel={selectedModel}
        availableModels={availableModels}
        onInputChange={setInput}
        onSend={() => handleSend(input, () => setInput(''))}
        onCancel={handleCancel}
        setOpenDropdown={setOpenDropdown}
      />
      {openDropdown === null && null}
    </div>
  )
}
