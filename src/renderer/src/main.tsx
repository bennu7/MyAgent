if (import.meta.env.DEV) {
  const script = document.createElement('script')
  script.src = 'http://localhost:8097'
  document.head.appendChild(script)
}

import './index.css'

import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { applyTransparentShell, isMacPlatform } from './lib/shell-transparency'

// Bootstrap theme BEFORE React render to prevent flash
function bootstrapShellPreferences(): void {
  try {
    const stored = localStorage.getItem('myagent-settings')
    let theme = 'dark'
    let transparentShell = true

    if (stored) {
      const parsed = JSON.parse(stored)
      if (parsed?.state?.theme) {
        theme = parsed.state.theme
      }
      if (typeof parsed?.state?.transparentShell === 'boolean') {
        transparentShell = parsed.state.transparentShell
      } else if (
        typeof parsed?.state?.transparentSidebar === 'boolean' ||
        typeof parsed?.state?.transparentDock === 'boolean'
      ) {
        const sidebar =
          typeof parsed?.state?.transparentSidebar === 'boolean'
            ? parsed.state.transparentSidebar
            : true
        const dock =
          typeof parsed?.state?.transparentDock === 'boolean' ? parsed.state.transparentDock : true
        transparentShell = sidebar && dock
      }
    }

    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches

    let resolved: string
    if (theme === 'system') {
      resolved = prefersDark ? 'dark' : 'light'
    } else {
      resolved = theme
    }

    document.documentElement.dataset.theme = resolved

    if (isMacPlatform()) {
      document.documentElement.classList.add('mac-os')
      document.body.classList.add('mac-os')
    }

    applyTransparentShell(transparentShell)
  } catch {
    document.documentElement.dataset.theme = 'dark'
    applyTransparentShell(true)
  }
}

bootstrapShellPreferences()

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error) {
    console.error('React Error:', error)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex items-center justify-center min-h-screen bg-background text-foreground">
          <div className="text-center">
            <h1 className="text-2xl font-bold mb-2">Error</h1>
            <p className="text-muted-foreground mb-4">{this.state.error?.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-accent hover:bg-accent/80 rounded-lg"
            >
              Reload
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
