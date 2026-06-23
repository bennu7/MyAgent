import {
  extractRichVisualLanguage,
  normalizeRichVisualOutput
} from '../../../../../packages/shared/src/visual-output-normalizer'

export interface RichFenceState {
  id: string
  language: 'mermaid' | 'chart' | 'chartjs'
  isComplete: boolean
  startLine: number
  endLine?: number
  visualState: 'partial_streaming_visual' | 'recovering_visual'
}

/**
 * Resolves completion state for rich-preview fences in Markdown source order.
 *
 * Streaming Markdown may contain an opening fence before its closing delimiter
 * arrives. Preview renderers must wait for that delimiter so they do not parse
 * partial Mermaid syntax or JSON while the rest of the response keeps streaming.
 */
export function extractRichFenceStates(content: string): RichFenceState[] {
  const states: RichFenceState[] = []
  let activeFence:
    | {
        marker: '`' | '~'
        length: number
        richStateIndex: number | null
      }
    | undefined

  const lines = normalizeRichVisualOutput(content).split(/\r?\n/)

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]
    const lineNumber = lineIndex + 1

    if (activeFence) {
      const closingMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (
        closingMatch &&
        closingMatch[1][0] === activeFence.marker &&
        closingMatch[1].length >= activeFence.length
      ) {
        if (activeFence.richStateIndex !== null) {
          states[activeFence.richStateIndex].isComplete = true
          states[activeFence.richStateIndex].endLine = lineNumber
          states[activeFence.richStateIndex].visualState = 'recovering_visual'
        }
        activeFence = undefined
      }
      continue
    }

    const openingMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!openingMatch) continue

    const marker = openingMatch[1][0] as '`' | '~'
    const info = openingMatch[2].trim()

    // Backtick fence info strings cannot contain backticks under CommonMark.
    if (marker === '`' && info.includes('`')) continue

    const language = extractRichVisualLanguage(info)
    const isRichLanguage = Boolean(language)
    const richStateIndex = isRichLanguage ? states.length : null

    if (language) {
      states.push({
        id: `${language}:${lineNumber}`,
        language,
        isComplete: false,
        startLine: lineNumber,
        visualState: 'partial_streaming_visual'
      })
    }

    activeFence = {
      marker,
      length: openingMatch[1].length,
      richStateIndex
    }
  }

  return states
}
