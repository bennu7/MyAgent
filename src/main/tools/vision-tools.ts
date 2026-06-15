import { join } from 'path'
import * as os from 'os'
import * as fs from 'fs'
import db from '../db'
import { toolRegistry } from './tool-registry'
import { providerGateway } from '../providers/provider-gateway'
import type { ToolDefinition, Message } from '../providers/types'

const REEXAMINE_IMAGE_TOOL: ToolDefinition = {
  name: 'reexamine_image',
  description:
    'Re-examine an image attachment from the conversation history to answer a specific question or look for details that were not fully captured in the initial brief description. Use this when the user asks a follow-up question about an image and you need more details (e.g. text in a terminal, specific values, status icons).',
  parameters: {
    type: 'object',
    properties: {
      imageHashOrName: {
        type: 'string',
        description:
          'The SHA-256 hash or the filename of the image (e.g., "SCR-20260305-ktnf.webp").'
      },
      question: {
        type: 'string',
        description:
          'The specific question or detail to look for in the image (e.g., "Berapa uptime dari screenshot htop ini?").'
      }
    },
    required: ['imageHashOrName', 'question']
  }
}

export function registerVisionTools(): void {
  toolRegistry.register(REEXAMINE_IMAGE_TOOL, async (args, context) => {
    const imageHashOrName = String(args.imageHashOrName || '')
    const question = String(args.question || '')

    if (!imageHashOrName) {
      return { error: 'Parameter "imageHashOrName" is required.' }
    }
    if (!question) {
      return { error: 'Parameter "question" is required.' }
    }

    try {
      // 1. Resolve SHA-256 hash of the image
      let hash = ''
      if (/^[a-f0-9]{64}$/i.test(imageHashOrName)) {
        hash = imageHashOrName
      } else {
        // Look up session attachments in SQLite database
        const convId = String(context.conversationId || '')
        if (convId) {
          const row = db
            .prepare('SELECT session_id FROM conversations WHERE id = ?')
            .get(convId) as { session_id: string } | undefined
          if (row && row.session_id) {
            const attachmentsRows = db
              .prepare(
                'SELECT attachments FROM conversations WHERE session_id = ? AND attachments IS NOT NULL'
              )
              .all(row.session_id) as Array<{ attachments: string }>

            for (const attRow of attachmentsRows) {
              try {
                const attachments = JSON.parse(attRow.attachments)
                if (Array.isArray(attachments)) {
                  const found = attachments.find(
                    (att: any) =>
                      att &&
                      (att.name === imageHashOrName ||
                        (att.dataUrl && att.dataUrl.includes(imageHashOrName)))
                  )
                  if (found && found.dataUrl) {
                    hash = found.dataUrl.replace('myagent-attachment://', '')
                    break
                  }
                }
              } catch (e) {
                console.error('Error parsing attachments in tool lookup:', e)
              }
            }
          }
        }
      }

      if (!hash) {
        return {
          error: `Could not find an attachment matching "${imageHashOrName}" in the conversation session.`
        }
      }

      // 2. Load the physical file from disk
      const filePath = join(os.homedir(), '.myagent', 'attachments', `${hash}.webp`)
      if (!fs.existsSync(filePath)) {
        return {
          error: `Attachment image file not found on disk for hash "${hash}".`
        }
      }

      const buffer = fs.readFileSync(filePath)
      const rawBase64 = buffer.toString('base64')

      // 3. Load fallback chain configuration from settings
      const fallbackEnabledRow = db
        .prepare("SELECT value FROM app_settings WHERE key = 'vision-fallback-enabled'")
        .get() as { value: string } | undefined
      const isFallbackEnabled = fallbackEnabledRow?.value === 'true'

      if (!isFallbackEnabled) {
        return { error: 'Vision fallback is disabled in Settings.' }
      }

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
        return { error: 'No vision fallback models configured in Settings.' }
      }

      // 4. Run the query on the vision fallback models
      let resultText = ''
      let success = false
      let lastError: Error | null = null

      for (const fallbackModel of fallbackChain) {
        try {
          const fallbackProvider = providerGateway.getProviderForModel(fallbackModel)
          if (!fallbackProvider) {
            throw new Error(`No provider found for fallback model: ${fallbackModel}`)
          }

          const fallbackPrompt = `Based on the attached image, please answer this specific question: "${question}". Be concise, direct, and only output the answer without any pleasantries or introductory phrases.`

          const fallbackMessages: Message[] = [
            {
              role: 'user',
              content: fallbackPrompt,
              contentParts: [
                { type: 'text', text: fallbackPrompt },
                {
                  type: 'image' as const,
                  mimeType: 'image/webp',
                  data: rawBase64
                }
              ]
            }
          ]

          let timeoutId: NodeJS.Timeout | undefined
          const fallbackAbortController = new AbortController()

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
                  `Vision fallback request to model "${fallbackModel}" timed out after ${timeoutMs}ms`
                )
              )
            }, timeoutMs)
          })

          const result = await Promise.race([generatePromise, timeoutPromise])

          if (timeoutId) {
            clearTimeout(timeoutId)
          }

          if (result && result.text) {
            resultText = result.text.trim()
            success = true
            break
          } else {
            throw new Error('Fallback model returned empty response')
          }
        } catch (err: any) {
          console.warn(
            `[reexamine_image tool] fallback model "${fallbackModel}" failed:`,
            err.message || err
          )
          lastError = err instanceof Error ? err : new Error(String(err))
        }
      }

      if (success) {
        return {
          success: true,
          imageHash: hash,
          question,
          answer: resultText
        }
      } else {
        return {
          error: `Failed to re-examine image using configured vision fallback models. Last error: ${lastError?.message || 'Unknown error'}`
        }
      }
    } catch (error: any) {
      return {
        error: error instanceof Error ? error.message : String(error)
      }
    }
  })
}
