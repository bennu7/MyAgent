import type { ContinueIntentMatch } from './types'
import { checkpointManager } from './checkpoint-manager'

const CONTINUE_PATTERNS = [
  // Indonesian (with typo tolerance)
  /^(lanjut|lanjutin|lanjutkan|lanjt|lanjtukan|lanjutan|lnjut|lnjutkan)\b/i,
  /^(terus|terusin|teruskan|trus|trusin|truskan)\b/i,
  /^(sambung|sambungin|smbung)\b/i,
  // English
  /^(continue|resume|proceed)\b/i,
  /^(go on|keep going|carry on)\b/i
]

const RETRY_PATTERNS = [
  // Indonesian
  /^(coba lagi|ulang|ulangi)\b/i,
  /^(retry|coba ulang)\b/i,
  // English
  /^(try again|retry|redo)\b/i,
  /^(start over|restart)\b/i
]

const DISCARD_PATTERNS = [
  // Indonesian
  /^(buang|hapus|batalkan)\s+(checkpoint|state)\b/i,
  /^(jangan\s+lanjut|stop|hentikan)\b/i,
  // English
  /^(discard|delete|remove)\s+(checkpoint|state)\b/i,
  /^(start fresh|clear state)\b/i
]

export class IntentDetector {
  /**
   * Detect continue intent from user message
   */
  async detectIntent(userMessage: string, conversationId: string): Promise<ContinueIntentMatch> {
    const trimmed = userMessage.trim()

    // Check for discard intent first (highest priority)
    if (this.matchesPatterns(trimmed, DISCARD_PATTERNS)) {
      return {
        detected: true,
        confidence: 'high',
        action: 'discard'
      }
    }

    // Check for retry intent
    if (this.matchesPatterns(trimmed, RETRY_PATTERNS)) {
      const checkpoint = await checkpointManager.getLatestActiveCheckpoint(conversationId)
      return {
        detected: true,
        confidence: 'high',
        checkpointId: checkpoint?.id,
        action: 'retry'
      }
    }

    // Check for continue intent
    if (this.matchesPatterns(trimmed, CONTINUE_PATTERNS)) {
      const checkpoint = await checkpointManager.getLatestActiveCheckpoint(conversationId)

      if (!checkpoint) {
        return {
          detected: false,
          confidence: 'low',
          action: 'none'
        }
      }

      return {
        detected: true,
        confidence: 'high',
        checkpointId: checkpoint.id,
        action: 'continue'
      }
    }

    // Check for implicit continue (very short messages when checkpoint exists)
    if (trimmed.length < 10) {
      const checkpoint = await checkpointManager.getLatestActiveCheckpoint(conversationId)

      if (checkpoint) {
        return {
          detected: true,
          confidence: 'medium',
          checkpointId: checkpoint.id,
          action: 'continue'
        }
      }
    }

    return {
      detected: false,
      confidence: 'low',
      action: 'none'
    }
  }

  /**
   * Check if message matches any pattern
   */
  private matchesPatterns(message: string, patterns: RegExp[]): boolean {
    return patterns.some((pattern) => pattern.test(message))
  }

  /**
   * Generate suggestion message for user
   */
  generateSuggestion(hasActiveCheckpoint: boolean): string | null {
    if (!hasActiveCheckpoint) return null

    return [
      '⏸️ Ada checkpoint eksekusi sebelumnya yang tersimpan.',
      'Ketik "lanjutin" untuk melanjutkan dari checkpoint,',
      'atau "buang checkpoint" untuk mulai fresh.'
    ].join(' ')
  }
}

export const intentDetector = new IntentDetector()
