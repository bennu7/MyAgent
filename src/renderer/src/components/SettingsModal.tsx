import { useState, useEffect, useRef } from 'react'
import { useTheme } from '../hooks/useTheme'
import ThemeSettings from './settings/ThemeSettings'
import AIProvidersSettings from './settings/AIProvidersSettings'
import MCPToolsSettings from '@renderer/components/settings/mcp/MCPToolsSettings'
import TerminalSettings from './settings/TerminalSettings'
import PermissionsSettings from './settings/PermissionsSettings'
import RoutingSettings from './settings/RoutingSettings'
import ModelFallbackSettings from './settings/ModelFallbackSettings'
import TokenUsageSettings from './settings/TokenUsageSettings'
import {
  Palette,
  Bot,
  Plug,
  Terminal,
  X,
  ShieldCheck,
  Shuffle,
  LifeBuoy,
  BarChart3,
  type LucideIcon
} from 'lucide-react'

interface Props {
  onClose: () => void
}

type MenuId =
  | 'appearance'
  | 'ai-providers'
  | 'mcp-tools'
  | 'terminal'
  | 'permissions'
  | 'routing'
  | 'model-fallback'
  | 'token-usage'

interface MenuItem {
  id: MenuId
  label: string
  title: string
  icon: LucideIcon
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'appearance', label: 'General & Appearance', title: 'General & Appearance', icon: Palette },
  { id: 'ai-providers', label: 'AI Providers', title: 'AI Providers', icon: Bot },
  { id: 'routing', label: 'Auto-Routing', title: 'Model Auto-Routing', icon: Shuffle },
  {
    id: 'model-fallback',
    label: 'Model Fallback',
    title: 'Model Fallback Settings',
    icon: LifeBuoy
  },
  { id: 'token-usage', label: 'Token Usage', title: 'Token Usage', icon: BarChart3 },
  { id: 'mcp-tools', label: 'MCP Hub', title: 'MCP Hub', icon: Plug },
  { id: 'terminal', label: 'Terminal', title: 'Terminal', icon: Terminal },
  { id: 'permissions', label: 'Permissions', title: 'Agent Permissions', icon: ShieldCheck }
]

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { theme, setTheme } = useTheme()
  const [activeMenu, setActiveMenu] = useState<MenuId>('appearance')
  const overlayRef = useRef<HTMLDivElement>(null)

  // Close any open dropdowns when SettingsModal is mounted
  useEffect(() => {
    window.dispatchEvent(new Event('settings-modal-opened'))
  }, [])

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const activeItem = MENU_ITEMS.find((item) => item.id === activeMenu) ?? MENU_ITEMS[0]
  const HeaderIcon = activeItem.icon

  return (
    <div
      ref={overlayRef}
      onClick={(e) => e.target === overlayRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl h-[720px] mx-4 rounded-2xl bg-panel border border-border shadow-2xl overflow-hidden flex animate-in fade-in zoom-in-95 duration-200">
        {/* Left Sidebar Menu */}
        <div className="w-48 bg-foreground/[0.02] border-r border-border p-3 flex flex-col gap-0.5 shrink-0">
          <div className="text-[10px] font-medium text-muted-foreground/80 tracking-wider uppercase px-2.5 pt-1 pb-2">
            Settings
          </div>
          {MENU_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeMenu === item.id
            return (
              <button
                key={item.id}
                onClick={() => setActiveMenu(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-left cursor-pointer transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/60 ${
                  isActive
                    ? 'bg-foreground/[0.06] text-foreground font-medium'
                    : 'text-muted-foreground hover:text-foreground hover:bg-foreground/[0.035]'
                }`}
              >
                <Icon
                  className={`size-4 shrink-0 transition-colors ${
                    isActive
                      ? 'text-foreground'
                      : 'text-muted-foreground/80 group-hover:text-foreground'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </div>

        {/* Right Content Panel */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <HeaderIcon className="size-4 text-muted-foreground" />
              {activeItem.title}
            </h2>
            <button
              onClick={onClose}
              aria-label="Close settings"
              className="flex size-7 items-center justify-center rounded-lg text-muted-foreground/70 hover:text-foreground hover:bg-foreground/[0.06] transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Main Content Area — keyed so each tab switch animates and resets scroll */}
          <div
            key={activeMenu}
            className="flex-1 flex flex-col min-h-0 overflow-y-auto animate-in fade-in slide-in-from-bottom-1 duration-200"
          >
            {activeMenu === 'appearance' && (
              <div className="p-6">
                <ThemeSettings currentTheme={theme} onThemeChange={setTheme} />
              </div>
            )}
            {activeMenu === 'ai-providers' && <AIProvidersSettings />}
            {activeMenu === 'routing' && <RoutingSettings />}
            {activeMenu === 'model-fallback' && <ModelFallbackSettings />}
            {activeMenu === 'mcp-tools' && <MCPToolsSettings />}
            {activeMenu === 'terminal' && <TerminalSettings />}
            {activeMenu === 'permissions' && <PermissionsSettings />}
            {activeMenu === 'token-usage' && <TokenUsageSettings />}
          </div>
        </div>
      </div>
    </div>
  )
}
