import {
  Terminal,
  Shield,
  AlertTriangle,
  Flame,
  FileEdit,
  Trash2,
  Globe,
  Puzzle,
  type LucideIcon
} from 'lucide-react'

export type RiskLevel = 'safe' | 'caution' | 'destructive'

export interface RiskStyle {
  title: string
  /** Risk pill styling next to the title. */
  badgeClass: string
  /** Category icon badge styling (tinted by risk). */
  iconBadgeClass: string
  /** Subtle accent strip along the top edge of the card. */
  accentBarClass: string
  /** Small icon shown inside the risk pill. */
  RiskIcon: LucideIcon
}

export const RISK_CONFIG: Record<RiskLevel, RiskStyle> = {
  safe: {
    title: 'Safe',
    badgeClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
    iconBadgeClass: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-500',
    accentBarClass: 'bg-emerald-500/60',
    RiskIcon: Shield
  },
  caution: {
    title: 'Caution',
    badgeClass: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/25',
    iconBadgeClass: 'bg-amber-500/10 border-amber-500/25 text-amber-500',
    accentBarClass: 'bg-amber-500/60',
    RiskIcon: AlertTriangle
  },
  destructive: {
    title: 'Dangerous',
    badgeClass: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/25',
    iconBadgeClass: 'bg-red-500/10 border-red-500/25 text-red-500',
    accentBarClass: 'bg-red-500/70',
    RiskIcon: Flame
  }
}

export const CATEGORY_CONFIG = {
  read: { label: 'Read', icon: Shield },
  write: { label: 'Write', icon: FileEdit },
  terminal: { label: 'Terminal', icon: Terminal },
  delete: { label: 'Delete', icon: Trash2 },
  web: { label: 'Web', icon: Globe },
  mcp: { label: 'MCP', icon: Puzzle }
} as const

export const AGENT_NAMES: Record<string, string> = {
  'planner-agent': 'Planner',
  'executor-agent': 'Executor'
}
