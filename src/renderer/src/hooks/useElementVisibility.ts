import { useState, useEffect, RefObject } from 'react'

export interface UseElementVisibilityOptions {
  rootMargin?: string
  threshold?: number | number[]
  once?: boolean
}

/**
 * Custom hook to track visibility of an element using IntersectionObserver.
 * Useful for lazy-loading heavy canvas elements or diagram rendering.
 */
export function useElementVisibility(
  elementRef: RefObject<HTMLElement | null>,
  options: UseElementVisibilityOptions = {}
): boolean {
  const { rootMargin = '300px', threshold = 0, once = true } = options
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    const element = elementRef.current
    if (!element) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true)
          if (once) {
            observer.disconnect()
          }
        } else if (!once) {
          setIsVisible(false)
        }
      },
      { rootMargin, threshold }
    )

    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [elementRef, rootMargin, threshold, once])

  return isVisible
}
