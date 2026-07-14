import * as React from 'react'
import { GripVerticalIcon } from 'lucide-react'
import * as ResizablePrimitive from 'react-resizable-panels'

import { cn } from '@renderer/lib/utils'
import { PANEL_ANIMATION_MS } from '@renderer/lib/panel-animation'

export { PANEL_ANIMATION_MS }

type ResizableGroupAnimationContextValue = {
  isResizing: boolean
  beginResize: () => void
  endResize: () => void
}

const ResizableGroupAnimationContext =
  React.createContext<ResizableGroupAnimationContextValue | null>(null)

function useResizableGroupAnimation(): ResizableGroupAnimationContextValue | null {
  return React.useContext(ResizableGroupAnimationContext)
}

/** True while the user is dragging a ResizableHandle in this panel group. */
export function useResizableGroupIsResizing(): boolean {
  return useResizableGroupAnimation()?.isResizing ?? false
}

const ResizablePanelGroup = React.forwardRef<
  ResizablePrimitive.GroupImperativeHandle,
  ResizablePrimitive.GroupProps
>(({ className, ...props }, ref) => {
  const [isResizing, setIsResizing] = React.useState(false)

  const beginResize = React.useCallback(() => {
    setIsResizing(true)
  }, [])

  const endResize = React.useCallback(() => {
    setIsResizing(false)
  }, [])

  React.useEffect(() => {
    if (!isResizing) return

    const handlePointerEnd = () => {
      endResize()
    }

    window.addEventListener('pointerup', handlePointerEnd)
    window.addEventListener('pointercancel', handlePointerEnd)
    return () => {
      window.removeEventListener('pointerup', handlePointerEnd)
      window.removeEventListener('pointercancel', handlePointerEnd)
    }
  }, [isResizing, endResize])

  const contextValue = React.useMemo(
    () => ({ isResizing, beginResize, endResize }),
    [isResizing, beginResize, endResize]
  )

  return (
    <ResizableGroupAnimationContext.Provider value={contextValue}>
      <ResizablePrimitive.Group
        groupRef={ref}
        data-slot="resizable-panel-group"
        data-animated="true"
        data-resizing={isResizing ? 'true' : undefined}
        className={cn('flex h-full w-full aria-[orientation=vertical]:flex-col', className)}
        {...props}
      />
    </ResizableGroupAnimationContext.Provider>
  )
})
ResizablePanelGroup.displayName = 'ResizablePanelGroup'

const ResizablePanel = React.forwardRef<
  ResizablePrimitive.PanelImperativeHandle,
  ResizablePrimitive.PanelProps & {
    /** Marker for panels in an animated group (animation is applied via [data-panel] CSS + imperative resize). */
    animated?: boolean
  }
>(({ animated: _animated, className, ...props }, ref) => (
  <ResizablePrimitive.Panel
    data-slot="resizable-panel"
    panelRef={ref}
    className={className}
    {...props}
  />
))
ResizablePanel.displayName = 'ResizablePanel'

const ResizableHandle = React.forwardRef<
  React.ComponentRef<typeof ResizablePrimitive.Separator>,
  ResizablePrimitive.SeparatorProps & {
    withHandle?: boolean
  }
>(({ withHandle, className, onPointerDown, ...props }, ref) => {
  const animationCtx = useResizableGroupAnimation()

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    animationCtx?.beginResize()
    onPointerDown?.(event)
  }

  return (
    <ResizablePrimitive.Separator
      elementRef={ref as React.Ref<HTMLDivElement>}
      data-slot="resizable-handle"
      className={cn(
        'relative flex w-px items-center justify-center bg-border/35 transition-colors hover:bg-accent/45 data-[resize-handle-active]:bg-accent/55 after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90',
        className
      )}
      onPointerDown={handlePointerDown}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-4 w-3 items-center justify-center rounded-xs border bg-border">
          <GripVerticalIcon className="size-2.5" />
        </div>
      )}
    </ResizablePrimitive.Separator>
  )
})
ResizableHandle.displayName = 'ResizableHandle'

export { ResizableHandle, ResizablePanel, ResizablePanelGroup }
