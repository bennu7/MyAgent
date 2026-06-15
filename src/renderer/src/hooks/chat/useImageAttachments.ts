import { useState, useCallback } from 'react'
import type { ImageAttachment } from '../../types/chat'

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = reject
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
          const dataUrl = await fileToDataUrl(file)
          const id = Math.random().toString(36).substring(2, 9)
          newAttachments.push({
            id,
            file,
            name: file.name,
            mimeType: file.type,
            size: file.size,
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
