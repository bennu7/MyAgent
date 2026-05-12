import { useState } from 'react'
import { useAgents, useSettings } from '../hooks/useStores'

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
  const { agents, activeAgent, setActiveAgent } = useAgents()
  const { apiKey } = useSettings()
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)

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
      const result = await window.api.agent.execute(agentId, userMsg.content)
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

  return (
    <div className="flex flex-col h-full">
      {/* Agent selector tabs */}
      <div className="flex items-center gap-1 px-4 py-2 border-b border-zinc-800 bg-zinc-900/40">
        {agents.length > 0 ? (
          agents.map((a) => (
            <button
              key={a.id}
              onClick={() => setActiveAgent(a)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeAgent?.id === a.id
                  ? 'bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50'
              }`}
            >
              {a.name}
            </button>
          ))
        ) : (
          <span className="text-xs text-zinc-600 italic">No agents configured</span>
        )}
      </div>

      {/* Messages area */}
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
      </div>

      {/* Input area */}
      <div className="p-4 border-t border-zinc-800 bg-zinc-900/40">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
            placeholder={apiKey ? 'Ketik perintah...' : 'Konfigurasi API Key dulu...'}
            disabled={isLoading}
            className="flex-1 px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 focus:outline-none transition-all text-sm text-zinc-100 placeholder-zinc-600 disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={isLoading || !input.trim()}
            className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed shadow-md shadow-emerald-500/10"
          >
            Kirim
          </button>
        </div>
      </div>
    </div>
  )
}
