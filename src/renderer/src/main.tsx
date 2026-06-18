if (import.meta.env.DEV) {
  const script = document.createElement('script')
  script.src = 'http://localhost:8097'
  document.head.appendChild(script)
}

import './index.css'

import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

// Bootstrap theme BEFORE React render to prevent flash
function bootstrapTheme(): void {
  try {
    const stored = localStorage.getItem('myagent-settings')
    let theme = 'dark'
    if (stored) {
      const parsed = JSON.parse(stored)
      if (parsed?.state?.theme) {
        theme = parsed.state.theme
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
  } catch {
    document.documentElement.dataset.theme = 'dark'
  }
}

bootstrapTheme()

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
