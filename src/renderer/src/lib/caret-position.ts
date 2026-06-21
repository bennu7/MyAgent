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

export function getCaretCoordinates(
  element: HTMLTextAreaElement,
  position: number
): CaretCoordinates {
  // Create a hidden mirror div
  const div = document.createElement('div')
  div.id = 'input-textarea-caret-position-mirror-div'
  document.body.appendChild(div)

  const style = div.style
  const computed = window.getComputedStyle(element)

  // Style the mirror div identically to the textarea
  style.position = 'absolute'
  style.visibility = 'hidden'
  style.whiteSpace = 'pre-wrap'
  style.wordBreak = 'break-word'

  // Copy styling properties
  properties.forEach((prop) => {
    style[prop] = computed[prop]
  })

  // Firefox-specific scrollbar correction
  if (computed.overflowY === 'scroll') {
    style.overflowY = 'scroll'
  } else {
    style.overflowY = 'hidden'
  }

  // Set the text content up to the caret position
  div.textContent = element.value.substring(0, position)

  // Create a span element for the caret marker
  const span = document.createElement('span')
  span.textContent = element.value.substring(position) || '.'
  div.appendChild(span)

  const coordinates = {
    top: span.offsetTop + parseInt(computed.borderTopWidth) - element.scrollTop,
    left: span.offsetLeft + parseInt(computed.borderLeftWidth) - element.scrollLeft,
    height: span.offsetHeight
  }

  // Remove the mirror div
  document.body.removeChild(div)

  return coordinates
}
