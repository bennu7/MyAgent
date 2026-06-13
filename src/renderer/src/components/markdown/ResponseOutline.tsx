import { useState } from 'react'
import { ChevronDown, ListTree } from 'lucide-react'
import type { MarkdownHeading } from '../../lib/markdown-utils'

/**
 * Collapsible outline panel that lists markdown headings for quick navigation.
 * Only renders when there are at least 3 headings to avoid noisy UI for short responses.
 */
export function ResponseOutline({ headings }: { headings: MarkdownHeading[] }): React.JSX.Element {
  const [open, setOpen] = useState(false)

  const scrollToHeading = (headingId: string) => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document
      .getElementById(headingId)
      ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="mb-4 w-full rounded-md border border-border/60 bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
      >
        <ListTree className="size-3.5 text-muted-foreground" />
        On this response
        <span className="text-[10px] font-normal text-muted-foreground">
          {headings.length} sections
        </span>
        <ChevronDown
          className={`ml-auto size-3.5 text-muted-foreground transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && (
        <nav className="border-t border-border/50 px-2 py-2" aria-label="Response outline">
          {headings.map((heading) => (
            <button
              key={heading.id}
              type="button"
              onClick={() => scrollToHeading(heading.id)}
              className="block w-full truncate rounded px-2 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              style={{ paddingLeft: `${(heading.depth - 1) * 12 + 8}px` }}
            >
              {heading.text}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
