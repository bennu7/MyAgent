export const SCROLL_NEAR_BOTTOM_THRESHOLD = 120

export function isNearBottom(
  el: HTMLElement | null,
  threshold = SCROLL_NEAR_BOTTOM_THRESHOLD
): boolean {
  if (!el) return false
  return el.scrollHeight - el.scrollTop - el.clientHeight < threshold
}

export function scrollContainerToBottom(
  el: HTMLElement | null,
  behavior: ScrollBehavior = 'auto'
): void {
  if (!el) return

  // First scroll - trigger content-visibility items to start rendering
  el.scrollTop = el.scrollHeight

  // Second scroll after browser has computed actual heights
  requestAnimationFrame(() => {
    if (behavior === 'smooth') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    } else {
      el.scrollTop = el.scrollHeight
    }
  })
}
