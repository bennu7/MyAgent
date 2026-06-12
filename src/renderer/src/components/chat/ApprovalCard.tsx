import React, { useEffect, useCallback, useState } from 'react'
import { Button } from '../ui/button'
import {
  Terminal,
  Shield,
  AlertTriangle,
  Flame,
  FileEdit,
  Trash2,
  Globe,
  Puzzle,
  X,
  Copy,
  Check,
  type LucideIcon
} from 'lucide-react'

interface PermissionData {
  id: string
  agentId: string
  toolName: string
  toolCategory: 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'
  toolArgs: Record<string, unknown>
  riskLevel: 'safe' | 'caution' | 'destructive'
  description: string
}

interface Props {
  data: PermissionData
  onResolve: (approved: boolean, alwaysAllow?: boolean) => void
}

interface RiskStyle {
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

const RISK_CONFIG: Record<PermissionData['riskLevel'], RiskStyle> = {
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

const CATEGORY_CONFIG = {
  read: { label: 'Read', icon: Shield },
  write: { label: 'Write', icon: FileEdit },
  terminal: { label: 'Terminal', icon: Terminal },
  delete: { label: 'Delete', icon: Trash2 },
  web: { label: 'Web', icon: Globe },
  mcp: { label: 'MCP', icon: Puzzle }
} as const

const AGENT_NAMES: Record<string, string> = {
  'planner-agent': 'Planner',
  'executor-agent': 'Executor'
}

export default function ApprovalCard({ data, onResolve }: Props): React.JSX.Element {
  const [copied, setCopied] = useState(false)

  const handleDeny = useCallback(() => onResolve(false), [onResolve])
  const handleAllowOnce = useCallback(() => onResolve(true, false), [onResolve])
  const handleAlwaysAllow = useCallback(() => onResolve(true, true), [onResolve])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        handleDeny()
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        e.stopPropagation()
        handleAllowOnce()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [handleDeny, handleAllowOnce])

  const riskConfig = RISK_CONFIG[data.riskLevel] || RISK_CONFIG.caution
  const categoryConfig = CATEGORY_CONFIG[data.toolCategory] || CATEGORY_CONFIG.write
  const CategoryIcon = categoryConfig.icon
  const { RiskIcon } = riskConfig

  const agentName = AGENT_NAMES[data.agentId] ?? 'Reviewer'
  const isDestructive = data.riskLevel === 'destructive'
  const preview = getPreviewInfo(data)

  const handleCopy = useCallback(() => {
    if (!preview) return
    navigator.clipboard
      .writeText(preview.content)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }, [preview])

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="approval-card-title"
      className="relative mx-4 my-2 overflow-hidden rounded-xl border border-border bg-panel shadow-lg animate-in fade-in slide-in-from-bottom-3 duration-250"
    >
      {/* Risk-colored accent strip */}
      <div className={`absolute inset-x-0 top-0 h-0.5 ${riskConfig.accentBarClass}`} />

      <div className="flex flex-col gap-3 p-4">
        {/* Header: icon + info, risk pill, close */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${riskConfig.iconBadgeClass}`}
            >
              <CategoryIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 id="approval-card-title" className="text-xs font-semibold text-foreground">
                  Action Authorization Required
                </h4>
                <span
                  className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none ${riskConfig.badgeClass}`}
                >
                  <RiskIcon className="h-2.5 w-2.5" />
                  {riskConfig.title}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                Agent <span className="font-semibold text-foreground">{agentName}</span> requests{' '}
                <span className="font-medium text-foreground">
                  {categoryConfig.label.toLowerCase()}
                </span>{' '}
                permission to execute:
              </p>
            </div>
          </div>

          <button
            onClick={handleDeny}
            aria-label="Deny request (Esc)"
            title="Deny request (Esc)"
            className="shrink-0 cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Tool info & preview */}
        <div className="flex flex-col gap-2.5 rounded-lg border border-border/40 bg-muted/30 p-3">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Tool</span>
            <code className="rounded bg-accent/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent">
              {data.toolName}
            </code>
          </div>

          <p className="text-xs leading-relaxed text-foreground">{data.description}</p>

          {preview && (
            <div className="overflow-hidden rounded-md border border-code-border bg-code">
              <div className="flex items-center justify-between border-b border-code-border/60 px-2.5 py-1">
                <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {preview.label}
                </span>
                <button
                  onClick={handleCopy}
                  aria-label="Copy to clipboard"
                  title="Copy to clipboard"
                  className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-[140px] select-all overflow-auto whitespace-pre px-2.5 py-2 font-mono text-[11px] leading-relaxed text-code-foreground">
                {preview.isCommand ? (
                  <>
                    <span className="select-none text-muted-foreground/60">$ </span>
                    {preview.content}
                  </>
                ) : (
                  preview.content
                )}
              </pre>
            </div>
          )}
        </div>

        {/* Destructive warning */}
        {isDestructive && (
          <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div>
              <strong className="font-semibold">Destructive Action:</strong> This operation may
              delete data, overwrite files, or make dangerous modifications. Review carefully before
              approving.
            </div>
          </div>
        )}

        {/* Footer: shortcuts + actions */}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-3">
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[9px]">
              Esc
            </kbd>
            <span>Cancel</span>
            <span className="text-muted-foreground/40">·</span>
            <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[9px]">
              Enter
            </kbd>
            <span>Allow Once</span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleDeny}
              className="h-8 cursor-pointer px-3 text-xs"
            >
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleAllowOnce}
              className="h-8 cursor-pointer px-3 text-xs"
            >
              Allow Once
            </Button>
            <Button
              variant={isDestructive ? 'destructive' : 'default'}
              size="sm"
              onClick={handleAlwaysAllow}
              className={`h-8 cursor-pointer px-3 text-xs font-semibold ${
                isDestructive
                  ? 'shadow-md shadow-destructive/20'
                  : 'bg-accent text-accent-foreground shadow-md shadow-accent/15 hover:bg-accent/90'
              }`}
            >
              Always Allow
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

interface PreviewInfo {
  label: string
  content: string
  isCommand: boolean
}

function getPreviewInfo(data: PermissionData): PreviewInfo | null {
  const args = data.toolArgs

  if (data.toolCategory === 'terminal' && args.command) {
    return { label: 'Command', content: String(args.command), isCommand: true }
  }

  if (data.toolName === 'terminal_send_input' && args.input) {
    return { label: 'Input', content: String(args.input).slice(0, 200), isCommand: true }
  }

  if (args.path || args.filePath) {
    const path = String(args.path || args.filePath)
    if (args.content) {
      return {
        label: 'File',
        content: `${path}\n\n${String(args.content).slice(0, 300)}`,
        isCommand: false
      }
    }
    return { label: 'Path', content: path, isCommand: false }
  }

  return null
}
