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

const NEGATIVE_PATTERNS = [
  // Indonesian
  /^(jangan|tidak|batal|batalkan|gak|ga|no|stop|keluar)\b/i,
  // English
  /^(no|dont|dont\s+continue|stop|cancel|exit|abort|quit|deny|reject)\b/i
]

export class IntentDetector {
  /**
   * Detect continue intent from user message
   */
  async detectIntent(
    userMessage: string,
    conversationId: string,
    messageId?: string
  ): Promise<ContinueIntentMatch> {
    console.log('[IntentDetector] detectIntent', {
      userMessage,
      conversationId,
      messageId
    })
    const trimmed = userMessage.trim()

    // 1. Check for negative keywords to prevent accidental implicit continuation
    if (this.matchesPatterns(trimmed, NEGATIVE_PATTERNS)) {
      return {
        detected: false,
        confidence: 'high',
        action: 'none'
      }
    }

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
      const checkpoint = await checkpointManager.getLatestActiveCheckpoint(
        conversationId,
        messageId
      )
      return {
        detected: true,
        confidence: 'high',
        checkpointId: checkpoint?.id,
        action: 'retry'
      }
    }

    // Check for continue intent
    if (this.matchesPatterns(trimmed, CONTINUE_PATTERNS) || this.fuzzyMatchContinue(trimmed)) {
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
   * Fuzzy fallback for continue intent — catches typos not covered by CONTINUE_PATTERNS
   * (e.g. "teruskna", "lanjtukna", "teruskann", "cntinue"). Only triggers on short
   * messages (<= 40 chars) to avoid false positives on long sentences. The
   * active-checkpoint guard in detectIntent ensures a fuzzy match with no resumable
   * checkpoint still yields detected:false, so this only broadens detection safely.
   */
  private fuzzyMatchContinue(message: string): boolean {
    if (message.length > 40) return false
    const keywords = ['lanjut', 'lanjutkan', 'terus', 'teruskan', 'continue', 'resume', 'sambung']
    const words = message
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z]/g, ''))
      .filter(Boolean)
    return words.some((w) => keywords.some((kw) => this.levenshtein(w, kw) <= 2))
  }

  private levenshtein(a: string, b: string): number {
    const m = a.length
    const n = b.length
    if (m === 0) return n
    if (n === 0) return m
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
    for (let i = 0; i <= m; i++) dp[i][0] = i
    for (let j = 0; j <= n; j++) dp[0][j] = j
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
      }
    }
    return dp[m][n]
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
