import { ReasoningPart } from '../../types/chat'

export const MESSAGE_ACTION_BTN_CLASS =
  'p-1.5 rounded-md text-muted-foreground/70 opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-foreground/[0.06] transition-all disabled:opacity-0 disabled:cursor-not-allowed shrink-0'

export function getReasoningPartAccentClass(kind: ReasoningPart['kind']): string {
  if (kind === 'assistant_narration') return 'bg-blue-500'
  if (kind === 'provider_summary') return 'bg-success'
  return 'bg-accent'
}

export function formatReasoningPartLabel(part: ReasoningPart): string {
  const prefix = part.step > 0 ? `Step ${part.step}: ` : ''
  if (part.kind === 'assistant_narration') return `${prefix}Agent activity`
  if (part.kind === 'provider_summary') return `${prefix}Model reasoning summary`
  return `${prefix}Model reasoning`
}

export function formatResponseDuration(durationMs?: number): string | null {
  if (durationMs === undefined) return null

  const totalSeconds = Math.max(0, Math.round(durationMs / 100) / 10)
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`
  }

  const minutes = Math.floor(totalSeconds / 60)
  const seconds = Math.round(totalSeconds % 60)
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function formatDeviceTime(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function formatCompactTime(date: Date): string {
  return date.toLocaleString(undefined, {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}
