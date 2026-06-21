// caret-position.ts
// Utility to get pixel coordinates of caret in textarea.
// Adapted from the classic textarea-caret position library.

const properties = [
  'direction',
  'boxSizing',
  'width',
  'height',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'fontSizeAdjust',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'MozTabSize'
]

export interface CaretCoordinates {
  top: number
  left: number
  height: number
}

let cachedMirrorDiv: HTMLDivElement | null = null
let cachedMirrorStyles: string | null = null

function getMirrorDiv(): HTMLDivElement {
  if (!cachedMirrorDiv || !cachedMirrorDiv.parentNode) {
    cachedMirrorDiv = document.createElement('div')
    cachedMirrorDiv.id = 'input-textarea-caret-position-mirror-div'
    cachedMirrorDiv.style.position = 'absolute'
    cachedMirrorDiv.style.top = '0'
    cachedMirrorDiv.style.left = '0'
    cachedMirrorDiv.style.visibility = 'hidden'
    cachedMirrorDiv.style.whiteSpace = 'pre-wrap'
    cachedMirrorDiv.style.wordBreak = 'break-word'
    document.body.appendChild(cachedMirrorDiv)
  }
  return cachedMirrorDiv
}

export function getCaretCoordinates(
  element: HTMLTextAreaElement,
  position: number
): CaretCoordinates {
  const div = getMirrorDiv()
  const computed = window.getComputedStyle(element)

  // Build a style fingerprint so we only re-copy properties when styles change
  const fingerprint = properties.map((p) => computed[p]).join('|')
  if (cachedMirrorStyles !== fingerprint) {
    const style = div.style
    properties.forEach((prop) => {
      style[prop] = computed[prop]
    })

    // Firefox-specific scrollbar correction
    if (computed.overflowY === 'scroll') {
      style.overflowY = 'scroll'
    } else {
      style.overflowY = 'hidden'
    }

    cachedMirrorStyles = fingerprint
  }

  // Set the text content up to the caret position
  div.textContent = element.value.substring(0, position)

  // Create a span element for the caret marker
  const span = document.createElement('span')
  span.textContent = element.value.substring(position) || '.'
  div.appendChild(span)

  try {
    return {
      top: span.offsetTop + parseInt(computed.borderTopWidth) - element.scrollTop,
      left: span.offsetLeft + parseInt(computed.borderLeftWidth) - element.scrollLeft,
      height: span.offsetHeight
    }
  } finally {
    // Clean up the span but keep the mirror div cached
    div.removeChild(span)
    div.textContent = ''
  }
}
