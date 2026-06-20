import { createHash } from 'crypto'
import * as fs from 'fs'
import { join } from 'path'
import * as os from 'os'
import db from '../../db'

import type { Message } from '../../providers/types'

/**
 * Helper to determine if a prompt is generic (e.g. asking to describe the image generally)
 * or specific (e.g. asking for specific details, text, values, uptime, errors).
 */
export function isQueryGeneric(prompt: string): boolean {
  if (!prompt) return true
  const p = prompt.toLowerCase().trim().replace(/[?.!]/g, '')
  const genericPhrases = [
    'itu apa',
    'ini apa',
    'apa ini',
    'apa itu',
    'jelaskan',
    'jelaskan gambar',
    'jelaskan gambar ini',
    'describe',
    'describe this',
    'describe this image',
    'describe image',
    'what is this',
    'what is in this picture',
    'what is this image',
    'what is in this image',
    'show me what is this',
    'read this',
    'baca ini'
  ]
  return genericPhrases.includes(p) || p.length < 5
}

interface VisionFallbackOptions {
  prompt: string
  images: Array<{ mimeType: string; data: string; fileName?: string }>
  isVisionCapable: boolean
  abortSignal: AbortSignal
}

/**
 * Handles the vision fallback pipeline for text-only models.
 * If fallback is enabled, describes images using vision-capable models,
 * caches descriptions, and prepends them to the text prompt.
 */
export async function executeVisionFallbackChain({
  prompt,
  images,
  isVisionCapable,
  abortSignal
}: VisionFallbackOptions): Promise<{ prompt: string; images: any[] }> {
  let currentPrompt = prompt
  let currentImages = [...images]

  if (currentImages.length > 0 && !isVisionCapable) {
    const fallbackEnabledRow = db
      .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-enabled'")
      .get() as { value: string } | undefined
    const isFallbackEnabled = fallbackEnabledRow?.value === 'true'

    if (isFallbackEnabled) {
      const model1 =
        (
          db
            .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-1'")
            .get() as { value: string } | undefined
        )?.value || ''
      const model2 =
        (
          db
            .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-2'")
            .get() as { value: string } | undefined
        )?.value || ''
      const model3 =
        (
          db
            .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-model-3'")
            .get() as { value: string } | undefined
        )?.value || ''
      const timeoutRow = db
        .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-timeout-ms'")
        .get() as { value: string } | undefined
      const timeoutMs = timeoutRow ? parseInt(timeoutRow.value, 10) : 30000

      const fallbackChain = [model1, model2, model3].filter(Boolean)
      if (fallbackChain.length === 0) {
        throw new Error(
          'Vision fallback is enabled but no fallback models are configured in Settings.'
        )
      }

      const imageDescriptions: string[] = []
      const imageHashes: string[] = []
      let allImagesSuccess = true
      let lastError: Error | null = null

      for (let idx = 0; idx < currentImages.length; idx++) {
        const img = currentImages[idx]
        const buffer = Buffer.from(img.data, 'base64')
        const sha256Hash = createHash('sha256').update(buffer).digest('hex')
        imageHashes.push(sha256Hash)

        let imgDescription = ''
        let imgSuccess = false

        // Try to find cached description in order of fallback chain models only if the prompt is generic
        let cacheHitModel = ''
        const isGeneric = isQueryGeneric(prompt)
        if (isGeneric) {
          for (const fallbackModel of fallbackChain) {
            const cached = db
              .prepare(
                'SELECT description FROM image_description_cache WHERE image_hash = ? AND model_id = ?'
              )
              .get(sha256Hash, fallbackModel) as { description: string } | undefined
            if (cached && cached.description) {
              imgDescription = cached.description
              imgSuccess = true
              cacheHitModel = fallbackModel
              break
            }
          }
        }

        if (imgSuccess) {
          console.log(
            `[MULTIMODAL_FLOW] Vision fallback: Cache hit for image #${idx + 1} (${img.fileName || 'Image'}) using model "${cacheHitModel}".`
          )
          imageDescriptions.push(imgDescription)
          continue
        }

        // Cache miss - query the fallback models
        for (let chainIdx = 0; chainIdx < fallbackChain.length; chainIdx++) {
          const fallbackModel = fallbackChain[chainIdx]
          if (abortSignal.aborted) {
            throw new Error('Agent execution was aborted')
          }

          const currentModelTimeoutMs = timeoutMs
          console.log(
            `[MULTIMODAL_FLOW] Vision fallback: Cache miss for image #${idx + 1}. Attempting to describe using model "${fallbackModel}" with timeout ${currentModelTimeoutMs}ms...`
          )

          let timeoutId: NodeJS.Timeout | undefined
          const fallbackAbortController = new AbortController()

          const onParentAbort = () => {
            fallbackAbortController.abort()
          }
          abortSignal.addEventListener('abort', onParentAbort)

          try {
            const { providerGateway } = await import('../../providers/provider-gateway')
            const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
            if (!fallbackProvider) {
              throw new Error(`No provider found for fallback model: ${fallbackModel}`)
            }

            const promptDetail = prompt
              ? ` Focus especially on answering or capturing any details related to the user's query: "${prompt}".`
              : ''
            const fallbackPrompt = `Describe the key visible elements, text, code, or structure in the image concisely. Keep the description direct and brief so a text-only AI model can understand it, without introductory or concluding remarks.${promptDetail}`

            const fallbackMessages: Message[] = [
              {
                role: 'user',
                content: fallbackPrompt,
                contentParts: [
                  { type: 'text', text: fallbackPrompt },
                  {
                    type: 'image' as const,
                    mimeType: img.mimeType,
                    data: img.data
                  }
                ]
              }
            ]

            const generatePromise = fallbackProvider.generate({
              model: fallbackModel,
              messages: fallbackMessages,
              signal: fallbackAbortController.signal
            })

            const timeoutPromise = new Promise<never>((_, reject) => {
              timeoutId = setTimeout(() => {
                fallbackAbortController.abort()
                reject(
                  new Error(
                    `Vision fallback request to model "${fallbackModel}" timed out after ${currentModelTimeoutMs}ms`
                  )
                )
              }, currentModelTimeoutMs)
            })

            const result = await Promise.race([generatePromise, timeoutPromise])

            if (result && result.text) {
              imgDescription = result.text.trim()
              imgSuccess = true
              console.log(
                `[MULTIMODAL_FLOW] Vision fallback: Successfully described image #${idx + 1} using model "${fallbackModel}". Description length: ${imgDescription.length} chars.`
              )

              // Save to cache only if the prompt is generic
              if (isGeneric) {
                db.prepare(
                  'INSERT OR REPLACE INTO image_description_cache (image_hash, model_id, description) VALUES (?, ?, ?)'
                ).run(sha256Hash, fallbackModel, imgDescription)
              }

              break
            } else {
              throw new Error('Fallback model returned empty response')
            }
          } catch (err: any) {
            console.warn(
              `[MULTIMODAL_FLOW] Vision fallback model "${fallbackModel}" failed for image #${idx + 1}:`,
              err.message || err
            )
            lastError = err instanceof Error ? err : new Error(String(err))
          } finally {
            if (timeoutId) {
              clearTimeout(timeoutId)
            }
            abortSignal.removeEventListener('abort', onParentAbort)
          }
        }

        if (imgSuccess) {
          imageDescriptions.push(imgDescription)
        } else {
          allImagesSuccess = false
          break
        }
      }

      if (!allImagesSuccess) {
        throw new Error(
          `Vision fallback failed for all configured models. Last error: ${lastError?.message || 'Unknown error'}`
        )
      }

      // Prepend descriptions to prompt and clear active image payload so main request is text-only
      const descriptionsHeader = `[Image Analysis Context]\n${currentImages
        .map((img, idx) => {
          let desc = imageDescriptions[idx] || ''
          const hash = imageHashes[idx] || ''

          const maxDescLength = 1500 * Math.min(currentImages.length, 3)
          if (desc.length > maxDescLength) {
            desc =
              desc.substring(0, maxDescLength) +
              '\n[... description truncated to save context window ...]'
          }

          return `Image #${idx + 1} (Name: ${img.fileName || 'Image'}, Hash: ${hash}):\n${desc}`
        })
        .join('\n\n')}\n\n`
      currentPrompt = `${descriptionsHeader}${currentPrompt}`
      currentImages = []
    }
  }

  return { prompt: currentPrompt, images: currentImages }
}

/**
 * Decodes any local attachment URLs (starting with myagent-attachment://)
 * back to base64 buffer payload from the local attachments storage directory.
 */
export function decodeLocalAttachments(images: any[]): any[] {
  if (!images || images.length === 0) return []
  return images.map((img) => {
    if (img.data && img.data.startsWith('myagent-attachment://')) {
      try {
        const hash = img.data.replace('myagent-attachment://', '')
        const filePath = join(os.homedir(), '.myagent', 'attachments', `${hash}.webp`)
        if (fs.existsSync(filePath)) {
          const buffer = fs.readFileSync(filePath)
          return {
            ...img,
            data: buffer.toString('base64')
          }
        } else {
          console.warn(`Attachment file not found during agent execute: ${filePath}`)
        }
      } catch (err) {
        console.error('Error loading attachment from disk in agent execute:', err)
      }
    }
    return img
  })
}
