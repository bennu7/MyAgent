import { useState, useEffect, useRef } from 'react'
import { useAgents, useSettings } from '../hooks/useStores'
import { useProjects } from '../hooks/useStores'
import { useChatHistory } from '../hooks/useChatHistory'
import AgentDropdown from './dropdowns/AgentDropdown'
import ModelDropdown from './dropdowns/ModelDropdown'

interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  agentName?: string
  timestamp: Date
}

interface Props {
  onOpenSettings: () => void
}

export default function ChatPanel({ onOpenSettings }: Props): React.JSX.Element {
  const { activeAgent } = useAgents()
  const { apiKey, selectedModel } = useSettings()
  const { activeProject } = useProjects()
  const { loadHistory, clearHistory } = useChatHistory()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  // track which dropdown is open to auto-close the other
  const [openDropdown, setOpenDropdown] = useState<'agent' | 'model' | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Approximate token count (4 chars ≈ 1 token)
  const tokenCount = Math.round(input.length / 4)

  const sessionName = 'MyAgent Session'

  // Load chat history when project or agent changes
  useEffect(() => {
    const loadChatHistory = async () => {
      if (activeProject?.id && activeAgent?.id) {
        const history = await loadHistory(activeProject.id, activeAgent.id, activeAgent.name)
        setMessages(history)
      } else {
        setMessages([])
      }
    }
    loadChatHistory()
  }, [activeProject?.id, activeAgent?.id, loadHistory])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  const handleSend = async (): Promise<void> => {
    if (!input.trim() || isLoading) return

    if (!apiKey) {
      onOpenSettings()
      return
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date()
    }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setIsLoading(true)

    try {
      const agentId = activeAgent?.id || 'executor-agent'
      const result = await window.api.agent.execute(agentId, userMsg.content, selectedModel, {
        projectId: activeProject?.id,
        messageId: userMsg.id
      })
      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content:
          typeof result === 'object' && result !== null && 'response' in result
            ? String((result as Record<string, unknown>).response)
            : 'Task selesai.',
        agentName: activeAgent?.name || 'Executor',
        timestamp: new Date()
      }
      setMessages((prev) => [...prev, assistantMsg])
    } catch (err) {
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${err instanceof Error ? err.message : 'Unknown error'}`,
        agentName: 'System',
        timestamp: new Date()
      }
      setMessages((prev) => [...prev, errorMsg])
    } finally {
      setIsLoading(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* ── TopBar ─────────────────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 16px',
          borderBottom: '1px solid #27272a',
          background: 'rgba(24,24,27,0.4)',
          flexShrink: 0
        }}
      >
        {/* Left: session name + subtitle */}
        <div>
          <p style={{ fontSize: 13, fontWeight: 500, color: '#f4f4f5', lineHeight: 1.3 }}>
            {sessionName}
          </p>
          <p style={{ fontSize: 11, color: '#71717a', lineHeight: 1.3, marginTop: 1 }}>
            {/* {buildSubtitle(agents, selectedModel)} */}
            {selectedModel.split('/')[1]}
          </p>
        </div>

        {/* Right: Clear + Download + Maximize icon buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {/* Clear history */}
          <button
            title="Clear chat history"
            onClick={async () => {
              if (activeProject?.id && activeAgent?.id) {
                await clearHistory(activeProject.id, activeAgent.id)
                setMessages([])
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 6,
              background: 'transparent',
              border: '0.5px solid #2a2a2a',
              color: '#71717a',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
              ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
              ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3 6 5 4 21 4" />
              <path d="M19 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4m3 0v-1a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>

          {/* Download */}
          <button
            title="Download"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 6,
              background: 'transparent',
              border: '0.5px solid #2a2a2a',
              color: '#71717a',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
              ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
              ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </button>

          {/* Maximize */}
          <button
            title="Maximize"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 6,
              background: 'transparent',
              border: '0.5px solid #2a2a2a',
              color: '#71717a',
              cursor: 'pointer'
            }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa'
              ;(e.currentTarget as HTMLButtonElement).style.background = '#222'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLButtonElement).style.color = '#71717a'
              ;(e.currentTarget as HTMLButtonElement).style.background = 'transparent'
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 3 21 3 21 9" />
              <polyline points="9 21 3 21 3 15" />
              <line x1="21" y1="3" x2="14" y2="10" />
              <line x1="3" y1="21" x2="10" y2="14" />
            </svg>
          </button>
        </div>
      </div>

      {/* ── Messages area ──────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-700/10 flex items-center justify-center mb-4 border border-emerald-500/10">
              <span className="text-3xl">🤖</span>
            </div>
            <h2 className="text-lg font-semibold text-zinc-300 mb-1">MyAgent</h2>
            <p className="text-sm text-zinc-600 max-w-xs mb-4">
              AI Engineering Workspace — pilih agent dan mulai berikan perintah.
            </p>
            {!apiKey && (
              <button
                onClick={onOpenSettings}
                className="px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs font-medium hover:bg-amber-500/15 transition-colors"
              >
                ⚠ Konfigurasi API Key untuk mulai
              </button>
            )}
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[80%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-emerald-600/20 text-emerald-100 rounded-br-md border border-emerald-500/20'
                  : 'bg-zinc-800/80 text-zinc-300 rounded-bl-md border border-zinc-700/50'
              }`}
            >
              {msg.role === 'assistant' && msg.agentName && (
                <p className="text-[10px] uppercase tracking-wider text-emerald-500/70 font-medium mb-1">
                  {msg.agentName}
                </p>
              )}
              <p className="whitespace-pre-wrap">{msg.content}</p>
              <p className="text-[10px] text-zinc-600 mt-1.5">
                {msg.timestamp.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="px-4 py-3 rounded-2xl rounded-bl-md bg-zinc-800/80 border border-zinc-700/50">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                  style={{ animationDelay: '0.15s' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
                  style={{ animationDelay: '0.3s' }}
                />
                <span className="text-xs text-zinc-500 ml-2">Thinking...</span>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* ── InputBar ───────────────────────────────────────────── */}
      <div
        style={{
          padding: '12px 16px',
          borderTop: '1px solid #27272a',
          background: 'rgba(24,24,27,0.4)',
          flexShrink: 0
        }}
      >
        {/* Textarea */}
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Berikan perintah kepada agent..."
          disabled={isLoading}
          rows={3}
          style={{
            width: '100%',
            background: '#111',
            border: '0.5px solid #2a2a2a',
            borderRadius: 8,
            padding: '10px 12px',
            color: '#f4f4f5',
            fontSize: 13,
            resize: 'none',
            outline: 'none',
            fontFamily: 'inherit',
            lineHeight: 1.5,
            boxSizing: 'border-box'
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = '#3f3f46'
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = '#2a2a2a'
          }}
        />

        {/* Meta row: AgentDropdown + ModelDropdown + token counter */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            marginTop: 8,
            position: 'relative'
          }}
        >
          <AgentDropdown onOpen={() => setOpenDropdown('agent')} />
          <ModelDropdown onOpen={() => setOpenDropdown('model')} />
          <span
            style={{
              fontSize: 11,
              color: '#52525b',
              marginLeft: 'auto'
            }}
          >
            {tokenCount > 0 ? `~${tokenCount} tokens` : ''}
          </span>

          {/* Send button */}
          <button
            onClick={handleSend}
            disabled={isLoading || !input.trim()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 28,
              height: 28,
              borderRadius: 6,
              background: input.trim() && !isLoading ? '#10b981' : '#1a1a1a',
              border: '0.5px solid #2a2a2a',
              color: input.trim() && !isLoading ? '#fff' : '#3f3f46',
              cursor: input.trim() && !isLoading ? 'pointer' : 'not-allowed',
              transition: 'background 0.15s, color 0.15s',
              flexShrink: 0
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </div>
        {/* suppress unused variable warning */}
        {openDropdown === null && null}
      </div>
    </div>
  )
}
