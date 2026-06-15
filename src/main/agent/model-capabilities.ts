/**
 * Helper to determine if a model name/ID supports vision/multimodal inputs.
 * This acts as a safeguard because model configurations retrieved dynamically
 * or custom registered models might not have their `type` field populated/updated.
 */
export function isModelVisionCapable(
  modelId: string,
  availableModels?: Array<{ name: string; type: string }>
): boolean {
  if (!modelId) return false
  const idLower = modelId.toLowerCase()

  // 1. Check if model ID matches common vision/multimodal keywords
  const visionKeywords = [
    'vision',
    'gpt-4o',
    'gemini',
    'claude-3-5-sonnet',
    'claude-3-5-haiku',
    'mimo',
    'pixtral',
    'llama-3.2'
  ]
  if (visionKeywords.some((keyword) => idLower.includes(keyword))) {
    return true
  }

  // 2. Check in available models list if present
  if (availableModels) {
    const matched = availableModels.find((m) => m.name === modelId)
    if (matched && matched.type === 'vision') {
      return true
    }
  }

  return false
}
