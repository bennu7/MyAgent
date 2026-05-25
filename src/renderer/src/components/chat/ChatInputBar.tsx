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
        onChange={(e) => onInputChange(e.target.value)}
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
        <TokenUsageIndicator
          modelName={selectedModel}
          availableModels={availableModels}
          usage={lastTokenUsage}
          sessionBase={sessionTokenBase}
          inputTokens={inputTokenEstimate}
        />
        <span
          style={{
            fontSize: 11,
            color: '#52525b',
            marginLeft: 'auto'
          }}
        >
          {inputTokenEstimate > 0 ? `~${inputTokenEstimate} tokens` : ''}
        </span>

        {/* Send button */}
        <button
          onClick={isLoading ? onCancel : onSend}
          disabled={isLoading ? false : !input.trim()}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 28,
            height: 28,
            borderRadius: 6,
            background: isLoading ? '#ef4444' : input.trim() ? '#10b981' : '#1a1a1a',
            border: '0.5px solid #2a2a2a',
            color: isLoading || (input.trim() && !isLoading) ? '#fff' : '#3f3f46',
            cursor: isLoading || (input.trim() && !isLoading) ? 'pointer' : 'not-allowed',
            transition: 'background 0.15s, color 0.15s',
            flexShrink: 0
          }}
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
