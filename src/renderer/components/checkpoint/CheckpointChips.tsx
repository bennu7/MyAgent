import { useEffect, useState, type ReactNode } from 'react'

interface CheckpointChipsProps {
  conversationId: string
  onChipClick: (message: string) => void
}

export function CheckpointChips({ conversationId, onChipClick }: CheckpointChipsProps): ReactNode {
  const [hasCheckpoint, setHasCheckpoint] = useState(false)

  useEffect(() => {
    checkForActiveCheckpoint()
  }, [conversationId])

  const checkForActiveCheckpoint = async (): Promise<void> => {
    try {
      const result = await window.electron.ipcRenderer.invoke(
        'agent:checkpoint:get-active',
        conversationId
      )
      setHasCheckpoint(!!result)
    } catch (error) {
      console.error('Failed to check checkpoint:', error)
    }
  }

  if (!hasCheckpoint) {
    return null
  }

  const suggestions = [
    { id: 'continue', icon: '▶️', text: 'Continue from checkpoint', message: 'lanjutin' },
    { id: 'discard', icon: '🗑️', text: 'Start fresh', message: 'buang checkpoint' }
  ]

  return (
    <div className="checkpoint-chips">
      <div className="chips-label">💡 Quick actions:</div>
      <div className="chips-container">
        {suggestions.map((chip) => (
          <button
            key={chip.id}
            onClick={() => onChipClick(chip.message)}
            className="chip"
            title={chip.text}
          >
            <span className="chip-icon">{chip.icon}</span>
            <span className="chip-text">{chip.text}</span>
          </button>
        ))}
      </div>
      <style>{`
        .checkpoint-chips {
          padding: 12px 16px;
          background: rgba(102, 126, 234, 0.05);
          border-radius: 8px;
          margin-bottom: 12px;
          animation: fadeIn 0.3s ease-out;
        }

        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        .chips-label {
          font-size: 13px;
          font-weight: 500;
          color: #667eea;
          margin-bottom: 8px;
        }

        .chips-container {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        .chip {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 14px;
          background: white;
          border: 1px solid #e0e0e0;
          border-radius: 20px;
          font-size: 13px;
          cursor: pointer;
          transition: all 0.2s;
          white-space: nowrap;
        }

        .chip:hover {
          border-color: #667eea;
          background: #f8f9ff;
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgba(102, 126, 234, 0.15);
        }

        .chip-icon {
          font-size: 16px;
          line-height: 1;
        }

        .chip-text {
          font-weight: 500;
          color: #333;
        }

        @media (max-width: 480px) {
          .chip {
            flex: 1;
            justify-content: center;
            min-width: calc(50% - 4px);
          }
        }
      `}</style>
    </div>
  )
}
