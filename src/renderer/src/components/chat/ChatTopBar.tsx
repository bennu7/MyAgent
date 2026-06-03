import { useState } from 'react'

interface Props {
  sessionName: string
  modelName: string
  projectPath?: string
  onClearHistory: () => void
  showTerminal: boolean
  onToggleTerminal: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

export default function ChatTopBar({
  sessionName,
  modelName,
  projectPath,
  onClearHistory,
  showTerminal,
  onToggleTerminal,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const [isShowPath, setIsShowPath] = useState<null | string>(null)
  const [showClearConfirm, setShowClearConfirm] = useState(false)

  return (
    <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-panel/40 shrink-0">
      {/* Left: session name + subtitle */}
      <div className="flex items-center gap-2">
        {isSidebarCollapsed && (
          <button
            onClick={onExpandSidebar}
            title="Tampilkan Sidebar"
            className="flex items-center justify-center w-7 h-7 rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer mr-1 animate-in fade-in duration-200"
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
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="M14 9l3 3-3 3" />
            </svg>
          </button>
        )}
        <div>
          <p className="text-[13px] font-medium text-foreground leading-tight truncate max-w-[200px] sm:max-w-[300px]">
            {sessionName}
          </p>
          <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">
            {modelName.split('/')[1] || modelName}
          </p>
        </div>
      </div>

      {/* Right: Clear + Download + Maximize icon buttons */}
      <div className="flex items-center gap-1">
        {/* Toggle Terminal Sidebar */}
        <button
          title={showTerminal ? 'Hide Terminal' : 'Show Terminal'}
          onClick={onToggleTerminal}
          className={`flex items-center justify-center w-7 h-7 rounded-md border cursor-pointer transition-colors ${
            showTerminal
              ? 'bg-accent border-accent text-accent-foreground'
              : 'bg-transparent border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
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
            <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
            <line x1="8" y1="21" x2="16" y2="21" />
            <line x1="12" y1="17" x2="12" y2="21" />
          </svg>
        </button>
        {/* Show/Hide Path */}
        <div className="relative flex items-center gap-1.5">
          <button
            title={projectPath || 'No project selected'}
            className="flex items-center justify-center w-7 h-7 rounded-md bg-transparent border border-border/50 text-muted-foreground cursor-pointer p-0 hover:text-foreground hover:bg-muted transition-colors"
            onMouseEnter={() => {
              if (projectPath) setIsShowPath(projectPath)
            }}
            onMouseLeave={() => setIsShowPath(null)}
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
            <div className="absolute top-full right-0 mt-2 px-3 py-2 bg-panel border border-border rounded-md text-foreground text-xs font-mono whitespace-nowrap z-50 shadow-lg max-w-[400px] overflow-hidden text-ellipsis">
              {isShowPath}
            </div>
          )}
        </div>

        {/* Clear history */}
        <div className="relative">
          <button
            title="Clear chat history"
            onClick={() => setShowClearConfirm(true)}
            className="flex items-center justify-center w-7 h-7 rounded-md bg-transparent border border-border/50 text-muted-foreground cursor-pointer hover:text-foreground hover:bg-muted transition-colors"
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
            <div className="absolute top-full right-0 mt-2 bg-panel border border-border rounded-lg p-3 z-50 shadow-lg min-w-[220px]">
              <p className="text-[13px] text-foreground mb-3 font-medium">Clear chat history?</p>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    onClearHistory()
                    setShowClearConfirm(false)
                  }}
                  className="flex-1 px-3 py-1.5 rounded text-xs font-medium bg-destructive text-white cursor-pointer hover:bg-destructive/80 transition-colors"
                >
                  Delete
                </button>
                <button
                  onClick={() => setShowClearConfirm(false)}
                  className="flex-1 px-3 py-1.5 rounded text-xs font-medium bg-transparent border border-border text-muted-foreground cursor-pointer hover:bg-muted hover:text-foreground transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Download */}
        <div className="relative">
          <button
            title="Download"
            className="flex items-center justify-center w-7 h-7 rounded-md bg-transparent border border-border/50 text-muted-foreground cursor-not-allowed hover:text-foreground hover:bg-muted transition-colors"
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
          <div className="absolute top-full right-0 mt-2 px-2.5 py-1.5 bg-panel border border-border rounded text-muted-foreground text-[11px] font-medium whitespace-nowrap z-50 shadow-lg opacity-0 pointer-events-none transition-opacity">
            Coming soon
          </div>
        </div>

        {/* Maximize */}
        <div className="relative">
          <button
            title="Maximize"
            className="flex items-center justify-center w-7 h-7 rounded-md bg-transparent border border-border/50 text-muted-foreground cursor-not-allowed hover:text-foreground hover:bg-muted transition-colors"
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
          <div className="absolute top-full right-0 mt-2 px-2.5 py-1.5 bg-panel border border-border rounded text-muted-foreground text-[11px] font-medium whitespace-nowrap z-50 shadow-lg opacity-0 pointer-events-none transition-opacity">
            Coming soon
          </div>
        </div>
      </div>
    </div>
  )
}
