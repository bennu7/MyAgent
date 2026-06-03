import type { PanelImperativeHandle } from 'react-resizable-panels'

/** Panel collapse/expand animation duration (ms) */
export const PANEL_ANIMATION_MS = 280

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

/**
 * Smoothly resizes a panel by interpolating pixel width/height.
 * react-resizable-panels updates flexGrow on the outer [data-panel] node via inline
 * styles, so CSS transitions on the inner className do not animate collapse/expand.
 */
export function animatePanelPixels(
  panel: PanelImperativeHandle,
  targetPixels: number,
  duration = PANEL_ANIMATION_MS
): Promise<void> {
  const startPixels = panel.getSize().inPixels
  if (Math.abs(startPixels - targetPixels) < 1) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const start = performance.now()

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = easeOutCubic(t)
      const px = startPixels + (targetPixels - startPixels) * eased
      panel.resize(px)

      if (t < 1) {
        requestAnimationFrame(step)
      } else {
        resolve()
      }
    }

    requestAnimationFrame(step)
  })
}

export async function animatePanelCollapse(
  panel: PanelImperativeHandle,
  duration = PANEL_ANIMATION_MS
): Promise<void> {
  if (panel.isCollapsed()) return
  await animatePanelPixels(panel, 0, duration)
  if (!panel.isCollapsed()) {
    panel.collapse()
  }
}

export async function animatePanelExpand(
  panel: PanelImperativeHandle,
  targetPixels: number,
  duration = PANEL_ANIMATION_MS
): Promise<void> {
  if (!panel.isCollapsed()) {
    const current = panel.getSize().inPixels
    if (Math.abs(current - targetPixels) >= 1) {
      await animatePanelPixels(panel, targetPixels, duration)
    }
    return
  }

  panel.expand()

  const current = panel.getSize().inPixels
  if (Math.abs(current - targetPixels) >= 1) {
    await animatePanelPixels(panel, targetPixels, duration)
  }

  if (Math.abs(panel.getSize().inPixels - targetPixels) >= 1) {
    panel.resize(targetPixels)
  }
}
