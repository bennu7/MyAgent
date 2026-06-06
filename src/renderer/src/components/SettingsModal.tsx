import { useState, useEffect, useRef } from 'react'
import { useTheme } from '../hooks/useTheme'
import ThemeSettings from './settings/ThemeSettings'
import AIProvidersSettings from './settings/AIProvidersSettings'
import MCPToolsSettings from './settings/MCPToolsSettings'
import TerminalSettings from './settings/TerminalSettings'
import { Palette, Bot, Plug, Terminal } from 'lucide-react'

interface Props {
  onClose: () => void
}

type MenuId = 'appearance' | 'ai-providers' | 'mcp-tools' | 'terminal'

const MENU_ITEMS = [
  { id: 'appearance' as MenuId, label: 'Appearance', icon: Palette },
  { id: 'ai-providers' as MenuId, label: 'AI Providers', icon: Bot },
  { id: 'mcp-tools' as MenuId, label: 'MCP Tools', icon: Plug },
  { id: 'terminal' as MenuId, label: 'Terminal', icon: Terminal }
]

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { theme, setTheme } = useTheme()
  const [activeMenu, setActiveMenu] = useState<MenuId>('appearance')
  const overlayRef = useRef<HTMLDivElement>(null)

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const getHeaderTitle = (): string => {
    switch (activeMenu) {
      case 'appearance':
        return 'Appearance Settings'
      case 'ai-providers':
        return 'AI Provider Settings'
      case 'mcp-tools':
        return 'MCP & Search Tools'
      case 'terminal':
        return 'Terminal Settings'
      default:
        return 'Settings'
    }
  }

  return (
    <div
      ref={overlayRef}
      onClick={(e) => e.target === overlayRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl h-[720px] mx-4 rounded-2xl bg-panel border border-border shadow-2xl overflow-hidden flex animate-in fade-in zoom-in-95 duration-200">
        {/* Left Sidebar Menu */}
        <div className="w-48 bg-muted/30 border-r border-border p-4 flex flex-col gap-1 shrink-0">
          <div className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase px-2 mb-3">
            Menu
          </div>
          {MENU_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeMenu === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveMenu(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left cursor-pointer ${
                  isActive
                    ? 'bg-accent/15 text-accent border border-accent/20'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>

        {/* Right Content Panel */}
        <div className="flex-1 flex flex-col min-w-0 bg-background/10">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-background/25 shrink-0">
            <h2 className="text-sm font-semibold text-foreground">{getHeaderTitle()}</h2>
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {activeMenu === 'appearance' && (
              <div className="p-6">
                <ThemeSettings currentTheme={theme} onThemeChange={setTheme} />
              </div>
            )}
            {activeMenu === 'ai-providers' && <AIProvidersSettings />}
            {activeMenu === 'mcp-tools' && <MCPToolsSettings />}
            {activeMenu === 'terminal' && <TerminalSettings />}
          </div>
        </div>
      </div>
    </div>
  )
}
