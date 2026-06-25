import { normalizeRichVisualOutput } from './visual-output-normalizer'

const NON_VISUAL_TOOL_CALL_PATTERN =
  /<tool_call\b[^>]*>\s*<function(?:\s+name)?\s*=\s*["']?(?!mermaid\b|chart\b|chartjs\b)([\w:-]+)["']?[\s\S]*?<\/tool_call>/gi

const UNCLOSED_NON_VISUAL_TOOL_CALL_PATTERN =
  /<tool_call\b[^>]*>\s*<function(?:\s+name)?\s*=\s*["']?(?!mermaid\b|chart\b|chartjs\b)([\w:-]+)["']?[\s\S]*$/gi

/**
 * Sanitizes assistant-facing text before rendering or persistence.
 *
 * Visual pseudo tool syntax is first normalized into fenced Mermaid/chart
 * blocks. Any remaining pseudo tool call markup is internal execution syntax
 * that was emitted as plain text by the model, so it must not be shown as if it
 * executed.
 */
export function sanitizeAssistantOutput(content: string): string {
  if (!content) return ''

  return normalizeRichVisualOutput(content)
    .replace(
      NON_VISUAL_TOOL_CALL_PATTERN,
      '[Internal tool-call markup was removed because it was emitted as text and was not executed.]'
    )
    .replace(
      UNCLOSED_NON_VISUAL_TOOL_CALL_PATTERN,
      '[Internal tool-call markup was removed because it was emitted as text and was not executed.]'
    )
}
