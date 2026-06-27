import { useState, useEffect, type ReactNode } from 'react'
import type { CheckpointSummary } from '../../../main/agent/checkpoint/types'

interface CheckpointBannerProps {
  conversationId: string
  messageId?: string
  isLoading?: boolean
  onContinue: (checkpointId: string) => void
  onDiscard: (checkpointId: string) => void
}

export function CheckpointBanner({
  conversationId,
  messageId,
  isLoading,
  onContinue,
  onDiscard
}: CheckpointBannerProps): ReactNode {
  const [checkpoint, setCheckpoint] = useState<CheckpointSummary | null>(null)
  const [isLoadingState, setIsLoadingState] = useState(false)

  useEffect(() => {
    loadActiveCheckpoint()
  }, [conversationId, messageId, isLoading])

  const loadActiveCheckpoint = async (): Promise<void> => {
    try {
      // Call IPC to get latest active checkpoint
      const result = await window.electron.ipcRenderer.invoke('agent:checkpoint:get-active', {
        conversationId,
        messageId
      })
      setCheckpoint(result as CheckpointSummary | null)
    } catch (error) {
      console.error('Failed to load checkpoint:', error)
    }
  }

  const handleContinue = async (): Promise<void> => {
    if (!checkpoint) return
    setIsLoadingState(true)
    try {
      await onContinue(checkpoint.id)
    } finally {
      setIsLoadingState(false)
    }
  }

  const handleDiscard = async (): Promise<void> => {
    if (!checkpoint) return
    setIsLoadingState(true)
    try {
      await onDiscard(checkpoint.id)
      setCheckpoint(null)
    } finally {
      setIsLoadingState(false)
    }
  }

  if (!checkpoint) {
    return null
  }

  // Show banner for both 'active' and 'cancelled' status
  if (checkpoint.status !== 'active' && (checkpoint.status as string) !== 'cancelled') {
    return null
  }

  const pendingCount = checkpoint.totalTools - checkpoint.successCount
  const isCancelled =
    (checkpoint.status as string) === 'cancelled' ||
    checkpoint.failureReason?.toLowerCase().includes('cancel') ||
    false

  return (
    <div className="checkpoint-banner">
      <div className="checkpoint-banner-content">
        <div className="checkpoint-icon">{isCancelled ? '⚠️' : '⏸️'}</div>
        <div className="checkpoint-info">
          <div className="checkpoint-title">
            {isCancelled ? 'Execution Cancelled' : 'Execution Paused'}
          </div>
          <div className="checkpoint-stats">
            <span className="stat-success">✅ {checkpoint.successCount} completed</span>
            <span className="stat-pending">
              {isCancelled ? '🚫' : '⏸️'} {pendingCount} pending
            </span>
            <span className="stat-tools">
              🛠️ Tool calls: {checkpoint.successCount}/{checkpoint.totalTools} used
            </span>
            <span className="stat-budget">📊 Budget: {checkpoint.budgetUsedPercent}% used</span>
          </div>
          <div className="checkpoint-prompt">
            Task: "{checkpoint.userPrompt.slice(0, 80)}
            {checkpoint.userPrompt.length > 80 ? '...' : ''}"
          </div>
          {isCancelled && (
            <div
              style={{
                marginTop: '8px',
                fontSize: '12px',
                color: 'rgba(255, 255, 255, 0.9)',
                fontWeight: '500'
              }}
            >
              💡 Progress saved. Click Continue to resume from where you left off.
            </div>
          )}
        </div>
        <div className="checkpoint-actions">
          <button
            onClick={handleContinue}
            disabled={isLoading || isLoadingState}
            className="btn-continue"
            title="Continue from checkpoint"
          >
            ▶️ Continue
          </button>
          <button
            onClick={handleDiscard}
            disabled={isLoading || isLoadingState}
            className="btn-discard"
            title="Discard checkpoint and start fresh"
          >
            🗑️ Discard
          </button>
        </div>
      </div>
      <style>{`
        .checkpoint-banner {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          border-radius: 8px;
          padding: 16px;
          margin-bottom: 16px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
          animation: slideDown 0.3s ease-out;
        }

        @keyframes slideDown {
          from {
            opacity: 0;
            transform: translateY(-10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .checkpoint-banner-content {
          display: flex;
          align-items: center;
          gap: 16px;
          color: white;
        }

        .checkpoint-icon {
          font-size: 32px;
          flex-shrink: 0;
        }

        .checkpoint-info {
          flex: 1;
          min-width: 0;
        }

        .checkpoint-title {
          font-size: 16px;
          font-weight: 600;
          margin-bottom: 8px;
        }

        .checkpoint-stats {
          display: flex;
          gap: 12px;
          font-size: 13px;
          margin-bottom: 6px;
          flex-wrap: wrap;
        }

        .checkpoint-stats span {
          background: rgba(255, 255, 255, 0.2);
          padding: 4px 8px;
          border-radius: 4px;
        }

        .checkpoint-prompt {
          font-size: 12px;
          opacity: 0.9;
          font-style: italic;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .checkpoint-actions {
          display: flex;
          gap: 8px;
          flex-shrink: 0;
        }

        .checkpoint-actions button {
          padding: 10px 20px;
          border: none;
          border-radius: 6px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
          white-space: nowrap;
        }

        .btn-continue {
          background: white;
          color: #667eea;
        }

        .btn-continue:hover:not(:disabled) {
          background: #f0f0f0;
          transform: translateY(-2px);
          box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);
        }

        .btn-discard {
          background: rgba(255, 255, 255, 0.2);
          color: white;
        }

        .btn-discard:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.3);
        }

        .checkpoint-actions button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        @media (max-width: 768px) {
          .checkpoint-banner-content {
            flex-direction: column;
            align-items: flex-start;
          }

          .checkpoint-actions {
            width: 100%;
          }

          .checkpoint-actions button {
            flex: 1;
          }
        }
      `}</style>
    </div>
  )
}
