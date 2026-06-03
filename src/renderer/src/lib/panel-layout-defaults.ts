/** Default pixel widths for resizable panels — single source for defaultSize props and expand animation targets. */

export const SIDEBAR_DEFAULT_PX = 200
export const SIDEBAR_MIN_PX = 160
export const SIDEBAR_MAX_PX = 280

export const TERMINAL_DEFAULT_PX = 400
export const TERMINAL_MIN_PX = 360
export const TERMINAL_MAX_PX = 640

export function clampPanelWidth(px: number, minPx: number, maxPx: number): number {
  return Math.min(maxPx, Math.max(minPx, px))
}
