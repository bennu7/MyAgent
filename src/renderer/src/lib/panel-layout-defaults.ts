/** Default pixel widths for resizable panels — single source for defaultSize props and expand animation targets. */

export const SIDEBAR_DEFAULT_PX = 200
export const SIDEBAR_MIN_PX = 160
export const SIDEBAR_MAX_PX = 280

export const TERMINAL_DEFAULT_PX = 400
export const TERMINAL_MIN_PX = 360
export const TERMINAL_MAX_PX = 900

/** Right workspace dock (terminal) — alias for app-shell layout. */
export const RIGHT_DOCK_DEFAULT_PX = TERMINAL_DEFAULT_PX
export const RIGHT_DOCK_MIN_PX = TERMINAL_MIN_PX
export const RIGHT_DOCK_MAX_PX = TERMINAL_MAX_PX

/** App footer status bar height in pixels. */
export const STATUS_BAR_HEIGHT_PX = 28

export function clampPanelWidth(px: number, minPx: number, maxPx: number): number {
  return Math.min(maxPx, Math.max(minPx, px))
}
