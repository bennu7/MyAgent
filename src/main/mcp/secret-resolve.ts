import { getApiKey } from '../safe-storage'

/**
 * Maps a `$SECRET_REF` style token to the safe-storage key used by MyAgent.
 *
 * Example: `$CONTEXT7_API_KEY` → `context7-api-key`
 */
export function secretRefToStorageKey(ref: string): string {
  const bare = ref.startsWith('$') ? ref.slice(1) : ref
  return bare.toLowerCase().replace(/_/g, '-')
}

/**
 * Resolves a single env/header value. Values starting with `$` are loaded from
 * safe storage; plain strings pass through.
 */
export function resolveSecretValue(value: string): string | null {
  if (!value.startsWith('$')) {
    return value
  }
  try {
    return getApiKey(secretRefToStorageKey(value))
  } catch {
    return null
  }
}

/**
 * Resolves a map of headers/env entries, dropping keys whose secrets are missing.
 */
export function resolveSecretMap(
  raw: Record<string, string> | undefined | null
): Record<string, string> {
  if (!raw) return {}
  const resolved: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string' || !value) continue
    const resolvedValue = resolveSecretValue(value)
    if (resolvedValue) {
      resolved[key] = resolvedValue
    }
  }
  return resolved
}
