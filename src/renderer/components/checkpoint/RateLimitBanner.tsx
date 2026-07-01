import { useState, useEffect, type ReactNode } from 'react'
import { useChatSessionStore } from '../../src/stores/chat-session-store'

interface RateLimitBannerProps {
  conversationId: string
  isLoading?: boolean
  onContinue: (checkpointId: string) => void
  onDiscard: (checkpointId: string) => void
}

export function RateLimitBanner({
  conversationId,
  isLoading,
  onContinue,
  onDiscard
}: RateLimitBannerProps): ReactNode {
  const rateLimitState = useChatSessionStore((s) => s.rateLimitStateBySession[conversationId])
  const setRateLimitState = useChatSessionStore((s) => s.setRateLimitState)

  const [timeLeft, setTimeLeft] = useState<number>(0)
  const [autoResume, setAutoResume] = useState<boolean>(false)
  const [isResuming, setIsResuming] = useState<boolean>(false)

  useEffect(() => {
    if (!rateLimitState) {
      setTimeLeft(0)
      return
    }

    const calculateTimeLeft = () => {
      const elapsed = Date.now() - rateLimitState.timestamp
      const remaining = Math.max(0, rateLimitState.retryAfterMs - elapsed)
      return Math.ceil(remaining / 1000)
    }

    setTimeLeft(calculateTimeLeft())

    const interval = setInterval(() => {
      const remainingSecs = calculateTimeLeft()
      setTimeLeft(remainingSecs)

      if (remainingSecs <= 0) {
        clearInterval(interval)
        if (autoResume && !isLoading && !isResuming) {
          handleContinue()
        }
      }
    }, 1000)

    return () => clearInterval(interval)
  }, [rateLimitState, autoResume, isLoading, isResuming])

  const handleContinue = async (): Promise<void> => {
    if (!rateLimitState) return
    setIsResuming(true)
    try {
      await onContinue(rateLimitState.checkpointId || '')
      setRateLimitState(conversationId, null)
    } catch (err) {
      console.error('Failed to continue from rate limit checkpoint:', err)
    } finally {
      setIsResuming(false)
    }
  }

  const handleDiscard = async (): Promise<void> => {
    if (!rateLimitState) return
    try {
      if (rateLimitState.checkpointId) {
        await onDiscard(rateLimitState.checkpointId)
      }
      setRateLimitState(conversationId, null)
    } catch (err) {
      console.error('Failed to discard rate limit checkpoint:', err)
    }
  }

  if (!rateLimitState) {
    return null
  }

  const isCooldownActive = timeLeft > 0

  return (
    <div className="ratelimit-banner">
      <div className="ratelimit-banner-content">
        <div className="ratelimit-icon">⏱️</div>
        <div className="ratelimit-info">
          <div className="ratelimit-title">Rate Limit Reached (HTTP 429)</div>
          <div className="ratelimit-stats">
            <span className="stat-model">🤖 Model: {rateLimitState.model}</span>
            <span className="stat-completed">✅ {rateLimitState.toolsCompleted} completed</span>
            {rateLimitState.toolsPending > 0 && (
              <span className="stat-pending">⏳ {rateLimitState.toolsPending} pending</span>
            )}
          </div>
          <div className="ratelimit-message">
            API rate limit exceeded. Please wait for cooldown or switch model in the input selector
            below.
          </div>
          <div className="ratelimit-cooldown-text">
            {isCooldownActive ? (
              <span className="cooldown-active">
                ⌛ Cooldown remaining: <strong>{timeLeft}s</strong>
              </span>
            ) : (
              <span className="cooldown-finished">🎉 Cooldown finished! Ready to resume.</span>
            )}
          </div>
          <div className="auto-resume-option">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={autoResume}
                onChange={(e) => setAutoResume(e.target.checked)}
                className="checkbox-input"
              />
              Auto-continue after cooldown
            </label>
          </div>
        </div>
        <div className="ratelimit-actions">
          <button
            onClick={handleContinue}
            disabled={isCooldownActive || isLoading || isResuming}
            className="btn-continue"
            title="Continue execution from rate limit checkpoint"
          >
            ▶️ {isResuming ? 'Resuming...' : 'Continue'}
          </button>
          <button
            onClick={handleDiscard}
            disabled={isLoading || isResuming}
            className="btn-discard"
            title="Discard progress and start fresh"
          >
            🗑️ Discard
          </button>
        </div>
      </div>
      <style>{`
        .ratelimit-banner {
          background: linear-gradient(135deg, #f6d365 0%, #fda085 100%);
          border-radius: 8px;
          padding: 16px;
          margin-bottom: 16px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
          animation: slideDown 0.3s ease-out;
          color: #333;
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

        .ratelimit-banner-content {
          display: flex;
          align-items: flex-start;
          gap: 16px;
        }

        .ratelimit-icon {
          font-size: 32px;
          background: rgba(255, 255, 255, 0.3);
          border-radius: 50%;
          width: 56px;
          height: 56px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .ratelimit-info {
          flex-grow: 1;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .ratelimit-title {
          font-size: 16px;
          font-weight: 700;
          color: #1a1a1a;
        }

        .ratelimit-stats {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          font-size: 12px;
          font-weight: 600;
          color: #4a4a4a;
        }

        .ratelimit-message {
          font-size: 13px;
          color: #2b2b2b;
          margin-top: 4px;
        }

        .ratelimit-cooldown-text {
          font-size: 13px;
          margin-top: 6px;
        }

        .cooldown-active {
          color: #c0392b;
          font-weight: 600;
        }

        .cooldown-finished {
          color: #27ae60;
          font-weight: 700;
        }

        .auto-resume-option {
          display: flex;
          align-items: center;
          margin-top: 8px;
          font-size: 12px;
          font-weight: 500;
          color: #333;
        }

        .checkbox-label {
          display: flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          user-select: none;
        }

        .checkbox-input {
          width: 14px;
          height: 14px;
          cursor: pointer;
        }

        .ratelimit-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
          flex-shrink: 0;
        }

        .ratelimit-actions button {
          padding: 8px 16px;
          font-size: 13px;
          font-weight: 600;
          border-radius: 6px;
          border: none;
          cursor: pointer;
          transition: all 0.2s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-width: 110px;
        }

        .btn-continue {
          background-color: #2c3e50;
          color: #ffffff;
        }

        .btn-continue:hover:not(:disabled) {
          background-color: #1a252f;
          transform: translateY(-1px);
        }

        .btn-continue:disabled {
          background-color: rgba(44, 62, 80, 0.4);
          color: rgba(255, 255, 255, 0.6);
          cursor: not-allowed;
        }

        .btn-discard {
          background-color: rgba(255, 255, 255, 0.4);
          color: #2c3e50;
          border: 1px solid rgba(44, 62, 80, 0.2) !important;
        }

        .btn-discard:hover:not(:disabled) {
          background-color: rgba(255, 255, 255, 0.6);
          transform: translateY(-1px);
        }

        .btn-discard:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
      `}</style>
    </div>
  )
}
