export interface PickTerminalSessionResult {
  sessionId: string | null
  reason:
    | 'requested'
    | 'bound'
    | 'single_active'
    | 'first_active'
    | 'none'
    | 'requested_invalid'
    | 'bound_invalid'
}

/**
 * Pure selection policy for which terminal session an agent tool should use.
 * Priority: explicit request → bound chat session → single active → first active.
 */
export function pickTerminalSessionId({
  requestedId,
  boundId,
  activeIds
}: {
  requestedId?: string
  boundId?: string
  activeIds: string[]
}): PickTerminalSessionResult {
  const active = new Set(activeIds)

  if (requestedId) {
    if (active.has(requestedId)) {
      return { sessionId: requestedId, reason: 'requested' }
    }
    // Invalid request falls through to bound / active fallback rather than hard-failing
    // only when other candidates exist — resolveSession still validates after pick.
  }

  if (boundId) {
    if (active.has(boundId)) {
      return { sessionId: boundId, reason: 'bound' }
    }
  }

  if (activeIds.length === 1) {
    return { sessionId: activeIds[0], reason: 'single_active' }
  }

  if (activeIds.length > 1) {
    return { sessionId: activeIds[0], reason: 'first_active' }
  }

  if (requestedId) {
    return { sessionId: null, reason: 'requested_invalid' }
  }
  if (boundId) {
    return { sessionId: null, reason: 'bound_invalid' }
  }
  return { sessionId: null, reason: 'none' }
}
