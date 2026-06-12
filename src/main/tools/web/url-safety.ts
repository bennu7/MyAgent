import { isIP } from 'net'
import { URL } from 'url'

/**
 * Checks if a given host is a private/local IPv4 address.
 */
export function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((num) => Number.isNaN(num) || num < 0 || num > 255)) {
    return false
  }

  const [a, b] = parts
  if (a === 10) return true
  if (a === 127) return true
  if (a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true

  return false
}

/**
 * Checks if a given host is a private/local IPv6 address.
 */
export function isPrivateIpv6(host: string): boolean {
  const normalized = host.toLowerCase()
  return (
    normalized === '::1' ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  )
}

/**
 * Asserts that a URL is a valid, public HTTP/HTTPS URL and not a private/local address.
 */
export function assertSafePublicUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`)
  }

  const protocol = parsed.protocol.toLowerCase()
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed')
  }

  const hostname = parsed.hostname.toLowerCase()
  if (!hostname) {
    throw new Error('URL hostname is required')
  }

  const blockedHosts = new Set([
    'localhost',
    '0.0.0.0',
    '127.0.0.1',
    '::1',
    'metadata.google.internal',
    '169.254.169.254'
  ])

  if (blockedHosts.has(hostname) || hostname.endsWith('.localhost')) {
    throw new Error('Local/private host access is blocked for security reasons')
  }

  const ipVersion = isIP(hostname)
  if (ipVersion === 4 && isPrivateIpv4(hostname)) {
    throw new Error('Private IPv4 address access is blocked for security reasons')
  }
  if (ipVersion === 6 && isPrivateIpv6(hostname)) {
    throw new Error('Private IPv6 address access is blocked for security reasons')
  }

  return parsed
}
