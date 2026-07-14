import { useEffect } from 'react'
import { useXterm } from '../../hooks/terminal/useXterm'

interface Props {
  sessionId: string | null
}

export default function TerminalPane({ sessionId }: Props): React.JSX.Element {
  const { containerRef, fit } = useXterm(sessionId)

  // Fit again when session changes or container mounts
  useEffect(() => {
    if (sessionId) {
      const timer = setTimeout(fit, 100)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [sessionId])

  if (!sessionId) {
    return (
      <div className="shell-terminal flex-1 flex flex-col items-center justify-center text-terminal-foreground p-6 text-center select-none">
        <span className="text-4xl mb-3">⌨️</span>
        <h3 className="text-sm font-semibold text-terminal-foreground">No Terminal Session</h3>
        <p className="text-xs mt-1 max-w-xs text-terminal-foreground/60">
          Create a new terminal session using the plus button in the toolbar to start executing
          commands.
        </p>
      </div>
    )
  }

  return (
    <div className="shell-terminal flex-1 min-h-0 w-full p-3 overflow-hidden relative">
      <div ref={containerRef} className="w-full h-full min-h-0" />
    </div>
  )
}
