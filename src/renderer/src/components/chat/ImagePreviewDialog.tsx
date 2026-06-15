import React from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog'
import { Download } from 'lucide-react'

interface ImagePreviewDialogProps {
  isOpen: boolean
  onClose: () => void
  src: string
  alt?: string
}

export const ImagePreviewDialog: React.FC<ImagePreviewDialogProps> = ({
  isOpen,
  onClose,
  src,
  alt = 'Image Preview'
}) => {
  const handleDownload = () => {
    const link = document.createElement('a')
    link.href = src
    link.download = alt.replace(/\s+/g, '_') || 'download_image'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-6xl sm:max-w-6xl w-[90vw] sm:w-[90vw] p-2 bg-background border border-border flex flex-col items-center justify-center overflow-hidden">
        {/* Hidden title/desc for screen readers & Radix UI accessibility compliance */}
        <div className="sr-only">
          <DialogTitle>{alt}</DialogTitle>
          <DialogDescription>Full-size image preview</DialogDescription>
        </div>

        <div className="relative group max-h-[90vh] w-full flex items-center justify-center bg-black/5 rounded-md overflow-hidden p-4">
          <img
            src={src}
            alt={alt}
            className="max-w-full max-h-[85vh] object-contain rounded-md shadow-md"
          />

          {/* Action Overlay */}
          <div className="absolute bottom-6 right-6 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-panel/90 border border-border text-foreground hover:bg-muted text-xs shadow transition-all cursor-pointer font-medium"
            >
              <Download size={14} />
              Download
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
