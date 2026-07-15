export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac')
}

/**
 * Applies the data attribute that gates macOS vibrancy shell CSS.
 * Glass effects only activate when the platform is macOS and the toggle is on.
 */
export function applyTransparentShell(enabled: boolean): void {
  if (typeof document === 'undefined') return

  const mac = isMacPlatform()
  document.body.dataset.transparentShell = mac && enabled ? 'true' : 'false'
}

export function isTransparentShellEnabled(): boolean {
  if (typeof document === 'undefined') return false
  return isMacPlatform() && document.body.dataset.transparentShell === 'true'
}
