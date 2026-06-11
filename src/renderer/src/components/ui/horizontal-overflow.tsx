import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '@renderer/lib/utils'

interface HorizontalOverflowProps {
  children: React.ReactNode
  className?: string
  containerClassName?: string
  ariaLabel?: string
  style?: React.CSSProperties
}

/**
 * Adds directional affordances when a scroll container has hidden horizontal content.
 */
export function HorizontalOverflow({
  children,
  className,
  containerClassName,
  ariaLabel,
  style
}: HorizontalOverflowProps): React.JSX.Element {
  const viewportRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateOverflowState = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const maxScrollLeft = Math.max(0, viewport.scrollWidth - viewport.clientWidth)
    setCanScrollLeft(viewport.scrollLeft > 2)
    setCanScrollRight(viewport.scrollLeft < maxScrollLeft - 2)
  }, [])

  useEffect(() => {
    updateOverflowState()
    const viewport = viewportRef.current
    if (!viewport) return

    const observer = new ResizeObserver(updateOverflowState)
    observer.observe(viewport)
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)

    return () => observer.disconnect()
  }, [children, updateOverflowState])

  return (
    <div className={cn('relative min-w-0', containerClassName)}>
      <div
        ref={viewportRef}
        onScroll={updateOverflowState}
        aria-label={ariaLabel}
        style={style}
        className={cn(
          'min-w-0 overflow-auto overscroll-x-contain overscroll-y-auto [scrollbar-gutter:stable]',
          className
        )}
      >
        {children}
      </div>

      {canScrollLeft && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center bg-gradient-to-r from-background/95 to-transparent pl-1"
          aria-hidden
        >
          <ChevronLeft className="size-3.5 text-muted-foreground/70" />
        </div>
      )}
      {canScrollRight && (
        <div
          className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-end bg-gradient-to-l from-background/95 to-transparent pr-1"
          aria-hidden
        >
          <ChevronRight className="size-3.5 text-muted-foreground/70" />
        </div>
      )}
    </div>
  )
}
