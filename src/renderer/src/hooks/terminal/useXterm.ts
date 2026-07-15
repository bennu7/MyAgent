import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { isTransparentShellEnabled } from '@renderer/lib/shell-transparency'
import { useSettingsStore } from '../../stores/settings-store'
import '@xterm/xterm/css/xterm.css'

function isLightTheme(): boolean {
  return document.documentElement.dataset.theme === 'light'
}

function getThemeColors(): Record<string, string> {
  const style = getComputedStyle(document.documentElement)
  const light = isLightTheme()
  const glassDock = isTransparentShellEnabled()
  const opaqueBg =
    style.getPropertyValue('--terminal-background').trim() ||
    (light ? 'hsl(37 18% 94%)' : 'hsl(240 10% 4%)')
  const bg = glassDock ? 'transparent' : opaqueBg
  const fg =
    style.getPropertyValue('--terminal-foreground').trim() ||
    (light ? 'hsl(30 15% 12%)' : 'hsl(0 0% 90%)')
  const cursor = style.getPropertyValue('--accent').trim() || 'hsl(160 84% 39%)'

  return light
    ? {
        background: bg,
        foreground: fg,
        cursor,
        cursorAccent: glassDock ? opaqueBg : bg,
        selectionBackground: 'rgba(0, 0, 0, 0.12)',
        black: '#1f2937',
        red: '#dc2626',
        green: '#059669',
        yellow: '#d97706',
        blue: '#2563eb',
        magenta: '#db2777',
        cyan: '#0891b2',
        white: '#374151',
        brightBlack: '#6b7280',
        brightRed: '#ef4444',
        brightGreen: '#10b981',
        brightYellow: '#f59e0b',
        brightBlue: '#3b82f6',
        brightMagenta: '#ec4899',
        brightCyan: '#06b6d4',
        brightWhite: '#111827'
      }
    : {
        background: bg,
        foreground: fg,
        cursor,
        cursorAccent: glassDock ? opaqueBg : bg,
        selectionBackground: 'rgba(255, 255, 255, 0.15)',
        black: '#000000',
        red: '#ef4444',
        green: '#10b981',
        yellow: '#f59e0b',
        blue: '#3b82f6',
        magenta: '#ec4899',
        cyan: '#06b6d4',
        white: '#e5e7eb',
        brightBlack: '#6b7280',
        brightRed: '#f87171',
        brightGreen: '#34d399',
        brightYellow: '#fbbf24',
        brightBlue: '#60a5fa',
        brightMagenta: '#f472b6',
        brightCyan: '#22d3ee',
        brightWhite: '#f9fafb'
      }
}

interface UseXtermResult {
  containerRef: React.RefObject<HTMLDivElement | null>
  terminal: Terminal | null
  fit: () => void
}

export function useXterm(sessionId: string | null): UseXtermResult {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [terminal, setTerminal] = useState<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const writeCleanupRef = useRef<(() => void) | null>(null)
  const { terminalFontFamily, terminalFontSize, transparentShell } = useSettingsStore()

  // 1. Initialize Terminal on Mount
  useEffect(() => {
    if (!containerRef.current || !sessionId) return

    const term = new Terminal({
      cursorBlink: true,
      fontSize: terminalFontSize,
      fontFamily: terminalFontFamily,
      theme: getThemeColors(),
      allowProposedApi: true,
      // Required for transparent theme.background on macOS glass shell.
      allowTransparency: isTransparentShellEnabled()
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    fitAddonRef.current = fitAddon

    term.open(containerRef.current)
    setTerminal(term)

    // Only fit and send size initially if dimensions are positive
    if (containerRef.current.clientWidth > 0 && containerRef.current.clientHeight > 0) {
      fitAddon.fit()
      window.api.terminal.resize(sessionId, term.cols, term.rows)
    }

    // Handle user input -> write to PTY
    const onDataDisposable = term.onData((data) => {
      window.api.terminal.write(sessionId, data)
    })

    // Listen to theme changes
    const updateTheme = () => {
      term.options.theme = getThemeColors()
    }
    updateTheme()

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.attributeName === 'data-theme' || m.attributeName === 'data-transparent-shell') {
          setTimeout(updateTheme, 50)
        }
      }
    })
    observer.observe(document.documentElement, { attributes: true })
    observer.observe(document.body, { attributes: true })

    // 2. Attach to Session on Main Process
    let isAttached = true
    window.api.terminal.attach(sessionId).then(({ buffer }) => {
      if (!isAttached) return

      term.clear()
      // Replay ring buffer
      buffer.forEach((chunk) => {
        term.write(chunk)
      })

      // Subcribe to live data
      const dataCleanup = window.api.terminal.onData((event) => {
        if (event.sessionId === sessionId) {
          term.write(event.data)
        }
      })

      const exitCleanup = window.api.terminal.onExit((event) => {
        if (event.sessionId === sessionId) {
          term.write('\r\n\r\n[Terminal session has ended]\r\n')
        }
      })

      writeCleanupRef.current = () => {
        dataCleanup()
        exitCleanup()
      }
    })

    // Clean up
    return () => {
      isAttached = false
      onDataDisposable.dispose()
      observer.disconnect()
      if (writeCleanupRef.current) {
        writeCleanupRef.current()
        writeCleanupRef.current = null
      }
      term.dispose()
      setTerminal(null)
    }
  }, [sessionId])

  useEffect(() => {
    if (!terminal) return
    terminal.options.theme = getThemeColors()
  }, [terminal, transparentShell])

  // Update terminal font settings dynamically when they change in settings store
  useEffect(() => {
    if (terminal) {
      terminal.options.fontFamily = terminalFontFamily
      terminal.options.fontSize = terminalFontSize
      setTimeout(fit, 100)
    }
  }, [terminalFontFamily, terminalFontSize, terminal])

  // Debounced fit function
  const resizeTimeoutRef = useRef<number | null>(null)
  const fit = () => {
    if (fitAddonRef.current && terminal && sessionId) {
      try {
        const container = containerRef.current
        if (container && container.clientWidth > 0 && container.clientHeight > 0) {
          fitAddonRef.current.fit()

          if (resizeTimeoutRef.current) {
            window.clearTimeout(resizeTimeoutRef.current)
          }

          resizeTimeoutRef.current = window.setTimeout(() => {
            if (terminal.cols > 0 && terminal.rows > 0) {
              window.api.terminal.resize(sessionId, terminal.cols, terminal.rows)
            }
          }, 150) // 150ms debounce
        }
      } catch (e) {
        console.warn('Xterm fit addon failed:', e)
      }
    }
  }

  // Handle auto-fit on container element resize (e.g. dragging panels, collapsing sidebar)
  useEffect(() => {
    if (!containerRef.current || !terminal || !sessionId) return

    const resizeObserver = new ResizeObserver(() => {
      fit()
    })
    resizeObserver.observe(containerRef.current)

    // Trigger an initial fit check
    fit()

    return () => {
      resizeObserver.disconnect()
      if (resizeTimeoutRef.current) {
        window.clearTimeout(resizeTimeoutRef.current)
      }
    }
  }, [terminal, sessionId])

  return { containerRef, terminal, fit }
}
