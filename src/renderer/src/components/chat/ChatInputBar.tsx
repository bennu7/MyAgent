import AgentDropdown from '../dropdowns/AgentDropdown'
import ModelDropdown from '../dropdowns/ModelDropdown'
import TokenUsageIndicator from './TokenUsageIndicator'
import { useAgents } from '../../hooks/useStores'

interface SessionTokenBase {
  baseTokens: number
  contextLimit: number
  budget: number
}

interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

interface Props {
  input: string
  isLoading: boolean
  inputTokenEstimate: number
  sessionTokenBase: SessionTokenBase | null
  lastTokenUsage: TokenUsage | null
  selectedModel: string
  availableModels: any[]
  activeSessionId?: string | null
  isScrolled?: boolean
  onInputChange: (val: string) => void
  onSend: (overrideValue?: string) => void
  onCancel: () => void
  setOpenDropdown: (type: 'agent' | 'model' | null) => void
}

import { useState, useEffect, useRef, useCallback } from 'react'

const SLASH_COMMANDS = [
  {
    name: '/compact',
    description:
      'Summarize older messages when session context is at least 10% of the model window',
    icon: '✨'
  }
]

export default function ChatInputBar({
  input,
  isLoading,
  inputTokenEstimate,
  sessionTokenBase,
  lastTokenUsage,
  selectedModel,
  availableModels,
  activeSessionId,
  isScrolled = false,
  onInputChange,
  onSend,
  onCancel,
  setOpenDropdown
}: Props): React.JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { agents, activeAgent, setActiveAgent } = useAgents()
  const [announcement, setAnnouncement] = useState('')

  // Auto-grow textarea
  const adjustHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [])

  useEffect(() => {
    adjustHeight()
  }, [input, adjustHeight])

  // Focus textarea when activeSessionId changes (e.g. Cmd+T or session switch)
  useEffect(() => {
    let frameId: number | null = null
    if (activeSessionId) {
      frameId = requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
    }
    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [activeSessionId])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [menuDismissed, setMenuDismissed] = useState(false)

  // Filter commands based on input
  const filteredCommands = SLASH_COMMANDS.filter((cmd) =>
    cmd.name.toLowerCase().startsWith(input.toLowerCase())
  )

  const showSlashMenu =
    input.startsWith('/') && !input.includes(' ') && filteredCommands.length > 0 && !menuDismissed

  // Reset menuDismissed when input changes back to empty
  useEffect(() => {
    if (!input) {
      setMenuDismissed(false)
    }
  }, [input])

  // Keep index in bound if commands list shrinks
  useEffect(() => {
    if (selectedIndex >= filteredCommands.length) {
      setSelectedIndex(0)
    }
  }, [filteredCommands, selectedIndex])

  const handleSelectCommand = (cmdName: string) => {
    onInputChange(cmdName)
    setMenuDismissed(false)
    setSelectedIndex(0)
    // Kirim command segera setelah dipilih
    onSend(cmdName)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev + 1) % filteredCommands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        handleSelectCommand(filteredCommands[selectedIndex].name)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenuDismissed(true)
        return
      }
    }

    if (e.key === 'Tab' && e.shiftKey) {
      const isMultiline = input.includes('\n')
      if (!isMultiline) {
        e.preventDefault()
        const list = [...agents, null]
        const currentIndex = activeAgent
          ? list.findIndex((a) => a?.id === activeAgent.id)
          : list.length - 1
        const nextIndex = (currentIndex + 1) % list.length
        const nextAgent = list[nextIndex]
        setActiveAgent(nextAgent)
        const agentName = nextAgent ? nextAgent.name : 'Broadcast all'
        setAnnouncement(`Switched agent to ${agentName}`)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSend()
    }
  }

  return (
    <div
      className={`px-4 py-3 border-t shrink-0 relative transition-shadow duration-200 ${
        isScrolled
          ? 'border-border/80 bg-panel/90 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]'
          : 'border-border bg-panel/40'
      }`}
    >
      {/* Autocomplete Popover */}
      {showSlashMenu && (
        <div className="absolute bottom-[calc(100%-8px)] left-4 right-4 z-50 bg-popover border border-border rounded-lg shadow-lg p-1.5 max-h-48 overflow-y-auto flex flex-col gap-0.5 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="text-[10px] text-muted-foreground px-2.5 py-1.5 uppercase tracking-wider font-semibold border-b border-border/40 mb-1">
            Slash Commands
          </div>
          {filteredCommands.map((cmd, idx) => (
            <button
              key={cmd.name}
              type="button"
              onClick={() => handleSelectCommand(cmd.name)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left rounded-md transition-all text-xs cursor-pointer ${
                idx === selectedIndex
                  ? 'bg-accent text-accent-foreground font-medium'
                  : 'hover:bg-muted text-foreground'
              }`}
            >
              {/* <span className="text-sm shrink-k0">{cmd.icon}</span> */}
              <div className="flex-1 min-w-0">
                <div className="font-semibold font-mono">{cmd.name}</div>
                <div
                  className={`text-[10px] truncate ${
                    idx === selectedIndex ? 'text-accent-foreground/80' : 'text-muted-foreground'
                  }`}
                >
                  {cmd.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Textarea — auto-grow */}
      <textarea
        ref={textareaRef}
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Give command to the agent..."
        disabled={isLoading}
        rows={1}
        aria-keyshortcuts="Shift+Tab"
        className="w-full bg-background border border-border/50 rounded-lg p-2.5 text-foreground text-[13px] resize-none outline-none font-inherit leading-relaxed box-border focus:border-muted-foreground transition-colors min-h-[80px] max-h-[200px] overflow-y-auto"
      />

      {/* Accessibility Announcement for Agent Switch */}
      <div
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0
        }}
        aria-live="polite"
      >
        {announcement}
      </div>

      {/* Meta row: AgentDropdown + ModelDropdown + token counter */}
      <div className="flex items-center gap-1.5 mt-2 relative min-w-0">
        <AgentDropdown compact onOpen={() => setOpenDropdown('agent')} />
        <ModelDropdown compact onOpen={() => setOpenDropdown('model')} />
        <TokenUsageIndicator
          modelName={selectedModel}
          availableModels={availableModels}
          usage={lastTokenUsage}
          sessionBase={sessionTokenBase}
          inputTokens={inputTokenEstimate}
        />
        <span className="text-[11px] text-muted-foreground ml-auto whitespace-nowrap">
          {inputTokenEstimate > 0 ? `~${inputTokenEstimate} tokens` : ''}
        </span>

        {/* Send button */}
        <button
          onClick={isLoading ? onCancel : () => onSend()}
          disabled={isLoading ? false : !input.trim()}
          className={`flex items-center justify-center w-7 h-7 rounded-md border border-border/50 shrink-0 transition-colors ${
            isLoading
              ? 'bg-destructive text-white cursor-pointer'
              : input.trim()
                ? 'bg-accent text-accent-foreground cursor-pointer'
                : 'bg-muted text-muted-foreground cursor-not-allowed'
          }`}
          title={isLoading ? 'Cancel execution' : 'Send message'}
        >
          {isLoading ? (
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
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            </svg>
          ) : (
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
          )}
        </button>
      </div>
    </div>
  )
}
