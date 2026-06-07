import { ipcMain, BrowserWindow } from 'electron'

/**
 * Sanitizes the SVG string to strip script tags and event handlers for security
 * before loading it into the offscreen BrowserWindow context.
 */
function sanitizeSvg(svgString: string): string {
  return svgString
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '') // Non-self-closing scripts
    .replace(/<script\b[^>]*\/>/gi, '') // Self-closing scripts
    .replace(/on\w+\s*=\s*(?:(['"])(.*?)\1|[^\s>]+)/gi, '') // Quoted and unquoted event handlers
}

/**
 * Registers main process IPC handlers for exporting visual content.
 * Specifically handles rendering SVG strings to PNG data URLs via an offscreen BrowserWindow
 * to bypass canvas-tainting security restrictions caused by <foreignObject> elements.
 */
export function registerExportIpcHandlers(): void {
  ipcMain.handle(
    'export:svg-to-png',
    async (
      _,
      { svgString, width, height }: { svgString: string; width: number; height: number }
    ) => {
      let win: BrowserWindow | null = null
      try {
        const scale = 4 // 4x scale for high resolution crispness on zoom
        win = new BrowserWindow({
          width: Math.ceil(width * scale),
          height: Math.ceil(height * scale),
          show: false,
          frame: false,
          transparent: true,
          webPreferences: {
            offscreen: true,
            backgroundThrottling: false,
            javascript: false // Completely disable JS engine execution in offscreen renderer sandbox
          }
        })

        const sanitizedSvg = sanitizeSvg(svgString)

        // Wrap the SVG inside a scale wrapper container to render vector content cleanly at 4x resolution
        const htmlContent = `
          <!DOCTYPE html>
          <html>
          <head>
            <style>
              html, body {
                margin: 0;
                padding: 0;
                overflow: hidden;
                width: 100%;
                height: 100%;
                background: transparent;
              }
              .scale-wrapper {
                transform: scale(${scale});
                transform-origin: 0 0;
                width: ${width}px;
                height: ${height}px;
                overflow: hidden;
              }
              svg {
                display: block;
                width: 100% !important;
                height: 100% !important;
              }
            </style>
          </head>
          <body>
            <div class="scale-wrapper">
              ${sanitizedSvg}
            </div>
          </body>
          </html>
        `

        const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(htmlContent)}`

        // Setup 5-second timeout safety net to prevent hanging
        const TIMEOUT_MS = 5000
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Rendering timed out after 5 seconds')), TIMEOUT_MS)
        })

        const renderPromise = (async () => {
          if (!win) throw new Error('BrowserWindow is not initialized')
          await win.loadURL(dataUrl)

          // Event-driven load check: wait for finish load if still loading, then wait 50ms for settling
          await new Promise<void>((resolve) => {
            const checkFinish = () => {
              setTimeout(resolve, 50)
            }
            if (win && !win.webContents.isLoading()) {
              checkFinish()
            } else {
              win?.webContents.once('did-finish-load', checkFinish)
            }
          })

          const image = await win.webContents.capturePage()
          const pngBuffer = image.toPNG()
          return pngBuffer.toString('base64')
        })()

        const base64 = await Promise.race([renderPromise, timeoutPromise])

        return {
          success: true,
          dataUrl: `data:image/png;base64,${base64}`
        }
      } catch (err: unknown) {
        console.error('Failed to convert SVG to PNG in main process:', err)
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err)
        }
      } finally {
        if (win && !win.isDestroyed()) {
          win.destroy()
        }
      }
    }
  )
}
