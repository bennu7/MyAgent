/**
 * Masks common API key patterns before terminal output is stored or broadcast.
 */
export function maskSecrets(data: string): string {
  let masked = data
  // Mask Gemini keys (starts with AIzaSy)
  masked = masked.replace(/AIzaSy[A-Za-z0-9_-]{35}/g, '[GEMINI_API_KEY_MASKED]')
  // Mask OpenAI / OpenRouter keys (starts with sk-)
  masked = masked.replace(/sk-[A-Za-z0-9_-]{30,}/g, '[API_KEY_MASKED]')
  return masked
}
