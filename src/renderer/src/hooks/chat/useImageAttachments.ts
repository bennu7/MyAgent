import { useState, useCallback } from 'react'
import type { ImageAttachment } from '../../types/chat'

export function compressAndResizeImage(
  file: File
): Promise<{ dataUrl: string; mimeType: string; size: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        let width = img.width
        let height = img.height
        const maxDim = 1280

        // Calculate new dimensions keeping aspect ratio
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width)
            width = maxDim
          } else {
            width = Math.round((width * maxDim) / height)
            height = maxDim
          }
        }

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height

        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Failed to get canvas 2D context'))
          return
        }

        // Draw image to canvas
        ctx.drawImage(img, 0, 0, width, height)

        // Convert to WebP format with 0.85 quality
        const dataUrl = canvas.toDataURL('image/webp', 0.85)

        // Calculate approximate size in bytes from base64 string
        const base64Part = dataUrl.split(',')[1] || ''
        const size = Math.round(base64Part.length * 0.75)

        resolve({
          dataUrl,
          mimeType: 'image/webp',
          size
        })
      }
      img.onerror = (err) => {
        reject(err)
      }
      img.src = reader.result as string
    }
    reader.onerror = (err) => {
      reject(err)
    }
    reader.readAsDataURL(file)
  })
}

const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20MB
const MAX_ATTACHMENTS = 10

export function useImageAttachments() {
  const [attachments, setAttachments] = useState<ImageAttachment[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const validateAndAddFiles = useCallback(
    async (files: FileList | File[]) => {
      setError(null)
      const fileList = Array.from(files)

      // Filter images
      const imageFiles = fileList.filter((f) => f.type.startsWith('image/'))
      if (imageFiles.length === 0) {
        if (fileList.length > 0) {
          setError('Only image files are supported (PNG, JPG, WEBP, GIF)')
        }
        return
      }

      if (attachments.length + imageFiles.length > MAX_ATTACHMENTS) {
        setError(`Maximum ${MAX_ATTACHMENTS} images per message`)
        return
      }

      const newAttachments: ImageAttachment[] = []
      for (const file of imageFiles) {
        if (file.size > MAX_FILE_SIZE) {
          setError(`File size of "${file.name}" exceeds the 20MB limit`)
          continue
        }

        try {
          const { dataUrl, mimeType, size } = await compressAndResizeImage(file)
          const id = Math.random().toString(36).substring(2, 9)
          const nameWebp = file.name.endsWith('.webp')
            ? file.name
            : (file.name.substring(0, file.name.lastIndexOf('.')) || file.name) + '.webp'

          newAttachments.push({
            id,
            file,
            name: nameWebp,
            mimeType,
            size,
            dataUrl
          })
        } catch (err) {
          console.error('Failed to read image file:', err)
          setError(`Failed to read image file "${file.name}"`)
        }
      }

      if (newAttachments.length > 0) {
        setAttachments((prev) => [...prev, ...newAttachments])
      }
    },
    [attachments]
  )

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((att) => att.id !== id))
  }, [])

  const clearAll = useCallback(() => {
    setAttachments([])
    setError(null)
  }, [])

  // Drag-and-drop handlers
  const onDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true)
    }
  }, [])

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true)
    }
  }, [])

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
  }, [])

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setIsDragging(false)
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await validateAndAddFiles(e.dataTransfer.files)
      }
    },
    [validateAndAddFiles]
  )

  // Clipboard paste handler
  const pasteHandler = useCallback(
    async (e: React.ClipboardEvent) => {
      if (e.clipboardData.files && e.clipboardData.files.length > 0) {
        const files = Array.from(e.clipboardData.files)
        const hasImages = files.some((f) => f.type.startsWith('image/'))
        if (hasImages) {
          e.preventDefault()
          await validateAndAddFiles(e.clipboardData.files)
        }
      }
    },
    [validateAndAddFiles]
  )

  return {
    attachments,
    isDragging,
    error,
    addFiles: validateAndAddFiles,
    removeAttachment,
    clearAll,
    dragHandlers: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop
    },
    pasteHandler
  }
}
