import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ZoomIn, ZoomOut, RotateCcw, X, Move } from 'lucide-react'
import { Button } from '../ui/button'
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '../ui/tooltip'

interface RichPreviewModalProps {
  title: string
  onClose: () => void
  children: React.ReactNode
  kind?: 'mermaid' | 'chart'
}

/**
 * A premium, interactive fullscreen modal overlay for inspecting diagrams and charts.
 * Supports click-and-drag panning, mouse wheel zooming, floating toolbar controls, and Escape-key closing.
 */
export function RichPreviewModal({ title, onClose, children, kind }: RichPreviewModalProps) {
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)

  const startDragRef = useRef({ x: 0, y: 0 })
  const startPanRef = useRef({ x: 0, y: 0 })

  // 1. Listen for Escape key press to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // Prevent scroll propagation on body when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  // 2. Zoom handlers
  const handleZoomIn = () => {
    setScale((prev) => Math.min(6, prev * 1.25))
  }

  const handleZoomOut = () => {
    setScale((prev) => Math.max(0.25, prev / 1.25))
  }

  const handleReset = () => {
    setScale(1)
    setPan({ x: 0, y: 0 })
  }

  // 3. Mouse wheel zoom handler
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault()
    const zoomFactor = 1.1
    if (e.deltaY < 0) {
      setScale((prev) => Math.min(6, prev * zoomFactor))
    } else {
      setScale((prev) => Math.max(0.25, prev / zoomFactor))
    }
  }

  // 4. Pointer-based pan handlers (works on both mouse and touch)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only drag with primary mouse button click or touch
    if (e.button !== 0) return

    // Prevent dragging if user clicks a button in the toolbar
    const target = e.target as HTMLElement
    if (target.closest('button')) return

    setIsDragging(true)
    startDragRef.current = { x: e.clientX, y: e.clientY }
    startPanRef.current = { ...pan }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return
    const dx = e.clientX - startDragRef.current.x
    const dy = e.clientY - startDragRef.current.y
    setPan({
      x: startPanRef.current.x + dx,
      y: startPanRef.current.y + dy
    })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return
    setIsDragging(false)
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  // Use portal to mount modal outside of message list overflows
  return createPortal(
    <TooltipProvider>
      <div className="fixed inset-0 z-50 flex flex-col bg-background/80 backdrop-blur-md animate-in fade-in duration-200">
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-border bg-panel/40 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Move className="h-4.5 w-4.5 text-accent animate-pulse" />
            <h3 className="text-sm font-semibold tracking-wide text-foreground select-none">
              {title}
            </h3>
            <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full select-none hidden sm:inline">
              Zoom: {Math.round(scale * 100)}%
            </span>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 rounded-full hover:bg-muted cursor-pointer text-foreground"
          >
            <X className="h-4.5 w-4.5" />
          </Button>
        </div>

        {/* Viewport Area */}
        <div
          className="flex-1 w-full overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing relative flex items-center justify-center"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
        >
          {/* Zoom/Pan Transform Wrapper */}
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
              transformOrigin: 'center',
              transition: isDragging ? 'none' : 'transform 0.15s cubic-bezier(0.2, 0.8, 0.2, 1)'
            }}
            className="w-full h-full max-w-[92%] max-h-[92%] flex items-center justify-center"
          >
            {/* Cloned visual contents */}
            <div
              className={`w-full flex items-center justify-center p-4 ${kind === 'mermaid' ? 'my-mermaid-container' : ''}`}
            >
              {children}
            </div>
          </div>

          {/* Helper overlay */}
          <div className="absolute bottom-4 left-4 text-[10px] text-muted-foreground select-none pointer-events-none bg-panel/30 border border-border/40 px-2.5 py-1 rounded-md backdrop-blur-xs hidden sm:block">
            Drag to pan | Scroll to zoom
          </div>
        </div>

        {/* Floating Glassmorphism Controls Toolbar */}
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-panel/85 border border-border/80 px-4 py-2.5 rounded-full shadow-lg backdrop-blur-md select-none">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full hover:bg-muted cursor-pointer"
                onClick={handleZoomOut}
              >
                <ZoomOut className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Zoom Out</TooltipContent>
          </Tooltip>

          <span className="text-xs font-mono font-medium text-foreground w-12 text-center">
            {Math.round(scale * 100)}%
          </span>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full hover:bg-muted cursor-pointer"
                onClick={handleZoomIn}
              >
                <ZoomIn className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Zoom In</TooltipContent>
          </Tooltip>

          <div className="h-4 w-[1px] bg-border/80" />

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full hover:bg-muted cursor-pointer"
                onClick={handleReset}
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Reset View</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </TooltipProvider>,
    document.body
  )
}
