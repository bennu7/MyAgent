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

  // Priority 1: Check explicit type from available models list if present (e.g. from database or dynamic API metadata)
  if (availableModels) {
    const matched = availableModels.find((m) => m.name === modelId)
    if (matched) {
      return matched.type === 'vision'
    }
  }

  // Priority 2 (Fallback): Check if model ID matches common vision/multimodal keywords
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

  return false
}

/**
 * Resolves model type ('vision' | 'text') based on stored JSON capabilities array.
 */
export function resolveModelTypeFromCapabilities(capabilitiesJson: string): 'vision' | 'text' {
  try {
    const caps = JSON.parse(capabilitiesJson || '[]')
    return Array.isArray(caps) && caps.includes('vision') ? 'vision' : 'text'
  } catch {
    return 'text'
  }
}
