import { GitBranch } from 'lucide-react'
import type { GitChangesBadgeSummary } from '@renderer/types/git-changes'

interface Props {
  summary: GitChangesBadgeSummary
  onClick: () => void
}

/**
 * Compact git branch + line-change indicator for the chat input toolbar.
 */
export default function GitChangesBadge({ summary, onClick }: Props): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 max-w-[14rem] rounded-md px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground cursor-pointer"
      title="Open Changes panel"
      aria-label={`Open changes for branch ${summary.branch}`}
    >
      <GitBranch className="size-3 shrink-0 opacity-70" />
      <span className="truncate">{summary.branch}</span>
      <span className="text-muted-foreground/50 shrink-0">|</span>
      <span className="flex items-center gap-1 shrink-0 tabular-nums">
        {summary.totalInsertions > 0 && (
          <span className="text-green-500">+{summary.totalInsertions}</span>
        )}
        {summary.totalDeletions > 0 && (
          <span className="text-red-500">-{summary.totalDeletions}</span>
        )}
      </span>
    </button>
  )
}
