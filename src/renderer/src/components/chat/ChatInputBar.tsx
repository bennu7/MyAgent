import AgentDropdown from '../dropdowns/AgentDropdown'
import ModelDropdown from '../dropdowns/ModelDropdown'
import TokenUsageIndicator from './TokenUsageIndicator'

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
  onInputChange: (val: string) => void
  onSend: () => void
  onCancel: () => void
  setOpenDropdown: (type: 'agent' | 'model' | null) => void
}

export default function ChatInputBar({
  input,
  isLoading,
  inputTokenEstimate,
  sessionTokenBase,
  lastTokenUsage,
  selectedModel,
  availableModels,
  onInputChange,
  onSend,
  onCancel,
  setOpenDropdown
}: Props): React.JSX.Element {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSend()
    }
  }

  return (
    <div className="px-4 py-3 border-t border-border bg-panel/40 shrink-0">
      {/* Textarea */}
      <textarea
        value={input}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Berikan perintah kepada agent..."
        disabled={isLoading}
        rows={3}
        className="w-full bg-background border border-border/50 rounded-lg p-2.5 text-foreground text-[13px] resize-none outline-none font-inherit leading-relaxed box-border focus:border-muted-foreground transition-colors"
      />

      {/* Meta row: AgentDropdown + ModelDropdown + token counter */}
      <div className="flex items-center gap-1.5 mt-2 relative">
        <AgentDropdown onOpen={() => setOpenDropdown('agent')} />
        <ModelDropdown onOpen={() => setOpenDropdown('model')} />
        <TokenUsageIndicator
          modelName={selectedModel}
          availableModels={availableModels}
          usage={lastTokenUsage}
          sessionBase={sessionTokenBase}
          inputTokens={inputTokenEstimate}
        />
        <span className="text-[11px] text-muted-foreground ml-auto">
          {inputTokenEstimate > 0 ? `~${inputTokenEstimate} tokens` : ''}
        </span>

        {/* Send button */}
        <button
          onClick={isLoading ? onCancel : onSend}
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
