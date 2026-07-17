import './logger'
import { app, shell, BrowserWindow, protocol, nativeTheme } from 'electron'
import { join } from 'path'
import * as os from 'os'
import { existsSync, readFileSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import Database from 'better-sqlite3'
import * as pty from 'node-pty'
import db, { initDb } from './db'
import { registerIpcHandlers } from './ipc'
import { providerGateway } from './providers/provider-gateway'
import { conversationService } from './services/conversation-service'

// Register custom myagent-attachment protocol as standard, secure, and supporting fetch
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'myagent-attachment',
    privileges: { secure: true, supportFetchAPI: true, standard: true }
  }
])

console.log('Testing better-sqlite3:', typeof Database)
console.log('Testing node-pty:', typeof pty.spawn)

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 670,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    ...(process.platform === 'darwin'
      ? {
          transparent: true,
          backgroundColor: '#00000000',
          // under-window blurs the full window; sidebar only affects native titlebar regions.
          vibrancy: 'under-window' as const,
          visualEffectState: 'active' as const,
          titleBarStyle: 'hidden' as const
        }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Handle zoom shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    // Cmd/Ctrl + Plus (zoom in)
    if ((input.control || input.meta) && input.shift === false && input.key.toLowerCase() === '+') {
      event.preventDefault()
      mainWindow.webContents.zoomLevel += 0.5
    }
    // Cmd/Ctrl + Minus (zoom out)
    if ((input.control || input.meta) && input.shift === false && input.key.toLowerCase() === '-') {
      event.preventDefault()
      mainWindow.webContents.zoomLevel -= 0.5
    }
    // Cmd/Ctrl + 0 (reset zoom)
    if ((input.control || input.meta) && input.shift === false && input.key === '0') {
      event.preventDefault()
      mainWindow.webContents.zoomLevel = 0
    }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Register myagent-attachment protocol handler
  protocol.handle('myagent-attachment', (request) => {
    try {
      // Robust extraction of 64-char hash from myagent-attachment://<hash>
      const urlStr = request.url
      const cleanPath = urlStr.replace(/^myagent-attachment:(\/\/)?/, '').replace(/^\/+/, '')
      const hash = cleanPath.split('/')[0].split('?')[0]
      // Validate hash to prevent directory traversal
      if (!/^[a-f0-9]{64}$/i.test(hash)) {
        return new Response('Invalid Attachment Hash', { status: 400 })
      }
      const filePath = join(os.homedir(), '.myagent', 'attachments', `${hash}.webp`)
      if (!existsSync(filePath)) {
        return new Response('Attachment Not Found', { status: 404 })
      }
      return new Response(readFileSync(filePath), {
        headers: {
          'Content-Type': 'image/webp'
        }
      })
    } catch (e) {
      console.error('Error handling attachment request:', e)
      return new Response('Internal Server Error', { status: 500 })
    }
  })

  initDb()

  // Phase 13 M2: mark leftover "active" rows without a live PTY as detached
  try {
    const { terminalManager } = await import('./terminal/terminal-manager')
    terminalManager.recoverOrphanedSessions()
  } catch (err) {
    console.error('Failed terminal orphan recovery on startup:', err)
  }

  // Set nativeTheme.themeSource based on the saved theme in db
  try {
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'theme'").get() as
      { value: string } | undefined
    if (
      row &&
      (row.value === 'light' ||
        row.value === 'dark' ||
        row.value === 'system' ||
        row.value === 'dim')
    ) {
      nativeTheme.themeSource = row.value === 'dim' ? 'dark' : (row.value as any)
    }
  } catch (e) {
    console.error('Failed to load theme setting on startup:', e)
  }
  try {
    conversationService.runAttachmentGarbageCollection()
  } catch (err) {
    console.error('Failed to run attachment GC on startup:', err)
  }
  await providerGateway.init()
  registerIpcHandlers()
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.electron')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
  if (is.dev) {
    try {
      const { default: installExtension, REACT_DEVELOPER_TOOLS } =
        await import('electron-devtools-installer')
      await installExtension(REACT_DEVELOPER_TOOLS, {
        loadExtensionOptions: { allowFileAccess: true }
      })
      console.log('React DevTools installed successfully!')
    } catch (e) {
      console.error('Failed to install React DevTools:', e)
    }
  }

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
