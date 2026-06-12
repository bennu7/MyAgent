import React, { useMemo } from 'react'
import { Layers } from 'lucide-react'
import { Message } from '../../types/chat'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion'
import MarkdownResponse from '../MarkdownResponse'
import { CopyMessageButton } from './MessageActions'
import { formatCompactTime, formatDeviceTime } from './message-item-utils'
import { useChatSearchStore } from '../../stores/chat-search-store'

interface SummaryBlockProps {
  msg: Message
}

export function MessageSummaryBlock({ msg }: SummaryBlockProps): React.JSX.Element {
  const searchKeyword = useChatSearchStore((s) => (s.isSearchActive ? s.searchKeyword : ''))

  const activeKeyword = useMemo(() => {
    if (!searchKeyword || !msg.content) return ''
    const hasMatch = msg.content.toLowerCase().includes(searchKeyword.toLowerCase())
    return hasMatch ? searchKeyword : ''
  }, [searchKeyword, msg.content])
  const archivedLabel = msg.compactBoundary
    ? `${msg.compactBoundary.archivedCount} message${msg.compactBoundary.archivedCount === 1 ? '' : 's'} summarized`
    : 'Earlier messages summarized'
  const compactedAtLabel = formatCompactTime(msg.timestamp)

  return (
    <div id={`msg-${msg.id}`} className="w-full py-2 space-y-2">
      <div className="group mx-auto max-w-[95%] sm:max-w-[90%] rounded-xl border border-dashed border-border bg-foreground/[0.02] p-4">
        <Accordion type="single" collapsible defaultValue={undefined}>
          <AccordionItem value={`compact-${msg.id}`} className="border-0">
            <AccordionTrigger className="py-0 hover:no-underline">
              <div className="flex-1">
                <div className="mb-1 flex items-center gap-2 text-muted-foreground">
                  <Layers className="size-3.5 shrink-0" />
                  <span className="text-[11px] font-medium uppercase tracking-wider">
                    Compacted
                  </span>
                </div>

                <p className="text-[11px] text-muted-foreground text-left">
                  {archivedLabel} · {compactedAtLabel}. Chat at and below this line is after the
                  compact boundary.
                </p>
              </div>
            </AccordionTrigger>
            <AccordionContent className="pt-2 pb-0">
              <div className="text-[13px] text-foreground/80 leading-relaxed font-normal">
                <MarkdownResponse content={msg.content} searchKeyword={activeKeyword} />
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-[10px] text-muted-foreground">
          <span>Archived from active history to save tokens</span>
          <div className="flex items-center gap-2 shrink-0">
            <CopyMessageButton content={msg.content} />
            <span>{formatDeviceTime(msg.timestamp)}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 px-2" aria-hidden>
        <div className="flex-1 h-px bg-border" />
        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground shrink-0">
          New messages below
        </span>
        <div className="flex-1 h-px bg-border" />
      </div>
    </div>
  )
}
