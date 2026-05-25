import { useState } from 'react'

interface Props {
  sessionName: string
  modelName: string
  projectPath?: string
  onClearHistory: () => void
}

export default function ChatTopBar({
  sessionName,
  modelName,
  projectPath,
  onClearHistory
}: Props): React.JSX.Element {
  const [isShowPath, setIsShowPath] = useState<null | string>(null)
  const [showClearConfirm, setShowClearConfirm] = useState(false)

  return (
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
          {modelName.split('/')[1] || modelName}
        </p>
      </div>

      {/* Right: Clear + Download + Maximize icon buttons */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {/* Show/Hide Path */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}
          onMouseEnter={() => {
            if (projectPath) {
              setIsShowPath(projectPath)
            }
          }}
          onMouseLeave={() => {
            setIsShowPath(null)
          }}
        >
          <button
            title={projectPath || 'No project selected'}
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
              cursor: 'pointer',
              padding: 0
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = '#a1a1aa'
              e.currentTarget.style.background = '#222'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#71717a'
              e.currentTarget.style.background = 'transparent'
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </button>

          {/* Path Tooltip - Show on hover */}
          {isShowPath && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: 8,
                padding: '8px 12px',
                backgroundColor: '#1a1a1a',
                border: '1px solid #333',
                borderRadius: 6,
                color: '#e4e4e7',
                fontSize: '12px',
                fontFamily: 'monospace',
                whiteSpace: 'nowrap',
                zIndex: 50,
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                maxWidth: '400px',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              {isShowPath}
            </div>
          )}
        </div>

        {/* Clear history */}
        <div style={{ position: 'relative' }}>
          <button
            title="Clear chat history"
            onClick={() => setShowClearConfirm(true)}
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
              e.currentTarget.style.color = '#a1a1aa'
              e.currentTarget.style.background = '#222'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#71717a'
              e.currentTarget.style.background = 'transparent'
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

          {/* Clear confirmation dialog */}
          {showClearConfirm && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: 8,
                backgroundColor: '#1a1a1a',
                border: '1px solid #333',
                borderRadius: 8,
                padding: '12px 16px',
                zIndex: 50,
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
                minWidth: '220px'
              }}
            >
              <p
                style={{
                  color: '#e4e4e7',
                  fontSize: '13px',
                  marginBottom: '12px',
                  fontWeight: 500
                }}
              >
                Clear chat history?
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  onClick={() => {
                    onClearHistory()
                    setShowClearConfirm(false)
                  }}
                  style={{
                    flex: 1,
                    padding: '6px 12px',
                    borderRadius: 4,
                    border: 'none',
                    backgroundColor: '#ef4444',
                    color: 'white',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#dc2626'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#ef4444'
                  }}
                >
                  Delete
                </button>
                <button
                  onClick={() => setShowClearConfirm(false)}
                  style={{
                    flex: 1,
                    padding: '6px 12px',
                    borderRadius: 4,
                    border: '1px solid #333',
                    backgroundColor: 'transparent',
                    color: '#a1a1aa',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#222'
                    e.currentTarget.style.color = '#e4e4e7'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent'
                    e.currentTarget.style.color = '#a1a1aa'
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Download */}
        <div style={{ position: 'relative' }}>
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
              cursor: 'not-allowed'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = '#a1a1aa'
              e.currentTarget.style.background = '#222'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#71717a'
              e.currentTarget.style.background = 'transparent'
            }}
            disabled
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

          {/* Coming soon tooltip - Download */}
          <div
            style={{
              position: 'absolute',
              top: '100%',
              right: 0,
              marginTop: 8,
              padding: '6px 10px',
              backgroundColor: '#1a1a1a',
              border: '1px solid #333',
              borderRadius: 4,
              color: '#a1a1aa',
              fontSize: '11px',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              zIndex: 50,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
              opacity: 0,
              pointerEvents: 'none',
              transition: 'opacity 0.2s'
            }}
          >
            Coming soon
          </div>
        </div>

        {/* Maximize */}
        <div style={{ position: 'relative' }}>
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
              cursor: 'not-allowed'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = '#a1a1aa'
              e.currentTarget.style.background = '#222'
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = '#71717a'
              e.currentTarget.style.background = 'transparent'
            }}
            disabled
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

          {/* Coming soon tooltip - Maximize */}
          <div
            style={{
              position: 'absolute',
              top: '100%',
              right: 0,
              marginTop: 8,
              padding: '6px 10px',
              backgroundColor: '#1a1a1a',
              border: '1px solid #333',
              borderRadius: 4,
              color: '#a1a1aa',
              fontSize: '11px',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              zIndex: 50,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
              opacity: 0,
              pointerEvents: 'none',
              transition: 'opacity 0.2s'
            }}
          >
            Coming soon
          </div>
        </div>
      </div>
    </div>
  )
}
