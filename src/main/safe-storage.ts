import { safeStorage } from 'electron'
import { writeFileSync, readFileSync, existsSync, statSync, mkdirSync } from 'fs'
import { join } from 'path'
import * as os from 'os'

const KEY_PATH = join(os.homedir(), '.myagent', 'api-key.enc')

export function saveApiKey(key: string): void {
  if (!key || !key.trim()) {
    throw new Error('API key cannot be empty.')
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Encryption is not available on this system.')
  }
  const dir = join(os.homedir(), '.myagent')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  const encrypted = safeStorage.encryptString(key)
  writeFileSync(KEY_PATH, encrypted)
}

export function getApiKey(): string | null {
  if (!existsSync(KEY_PATH)) {
    return null
  }
  const stat = statSync(KEY_PATH)
  if (stat.size === 0) {
    return null
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Encryption is not available on this system.')
  }
  const encrypted = readFileSync(KEY_PATH)
  try {
    const key = safeStorage.decryptString(encrypted)
    return key || null
  } catch (error) {
    console.error('Failed to decrypt API key:', error)
    return null
  }
}
