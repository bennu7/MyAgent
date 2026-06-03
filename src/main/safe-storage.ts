import { safeStorage } from 'electron'
import { writeFileSync, readFileSync, existsSync, statSync, mkdirSync, unlinkSync } from 'fs'
import { join } from 'path'
import * as os from 'os'

const KEYS_DIR = join(os.homedir(), '.myagent', 'keys')

function getKeyPath(keyName: string = 'gemini-api-key'): string {
  return join(KEYS_DIR, `${keyName}.enc`)
}

export function saveApiKey(key: string, keyName: string = 'gemini-api-key'): void {
  if (!key || !key.trim()) {
    // If key is empty, delete the file to effectively remove the API key
    const keyPath = getKeyPath(keyName)
    if (existsSync(keyPath)) {
      unlinkSync(keyPath)
    }
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Encryption is not available on this system.')
  }
  if (!existsSync(KEYS_DIR)) {
    mkdirSync(KEYS_DIR, { recursive: true })
  }
  const encrypted = safeStorage.encryptString(key)
  writeFileSync(getKeyPath(keyName), encrypted)
}

export function getApiKey(keyName: string = 'gemini-api-key'): string | null {
  const keyPath = getKeyPath(keyName)
  if (!existsSync(keyPath)) {
    return null
  }
  const stat = statSync(keyPath)
  if (stat.size === 0) {
    return null
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Encryption is not available on this system.')
  }
  const encrypted = readFileSync(keyPath)
  try {
    const key = safeStorage.decryptString(encrypted)
    return key || null
  } catch (error) {
    console.error(`Failed to decrypt API key (${keyName}):`, error)
    return null
  }
}
