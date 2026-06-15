import React from 'react'
import type { ImageAttachment } from '../../types/chat'
import { X, ZoomIn } from 'lucide-react'
import { ScrollArea, ScrollBar } from '../ui/scroll-area'

interface ImageAttachmentStripProps {
  attachments: ImageAttachment[]
  onRemove: (id: string) => void
  onPreview?: (attachment: ImageAttachment) => void
}

export const ImageAttachmentStrip: React.FC<ImageAttachmentStripProps> = ({
  attachments,
  onRemove,
  onPreview
}) => {
  if (attachments.length === 0) return null

  return (
    <div className="w-full px-4 py-2 border-b border-border bg-panel/30">
      <ScrollArea className="w-full whitespace-nowrap">
        <div className="flex gap-3 items-center py-1">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative inline-block w-16 h-16 rounded-lg overflow-hidden border border-border group bg-background"
            >
              <img src={att.dataUrl} alt={att.name} className="w-full h-full object-cover" />

              {/* Overlay on hover */}
              <div className="absolute inset-0 bg-background/60 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1 transition-opacity">
                {onPreview && (
                  <button
                    onClick={() => onPreview(att)}
                    className="p-1 rounded bg-panel hover:bg-muted text-foreground transition-colors cursor-pointer"
                  >
                    <ZoomIn size={14} />
                  </button>
                )}
                <button
                  onClick={() => onRemove(att.id)}
                  className="p-1 rounded bg-destructive hover:bg-destructive/80 text-destructive-foreground transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
        <ScrollBar orientation="horizontal" />
      </ScrollArea>
    </div>
  )
}
