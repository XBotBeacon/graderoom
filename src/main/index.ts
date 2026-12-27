import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'node:path'
import { readdir, writeFile, readFile } from 'node:fs/promises'
import { decodeImage, makeThumbnail, verifyDecoders, ALL_EXTS, extOf } from './decode'
import { exportImage, ExportOptions, defaultExportName } from './exporter'
import {
  saveEditState,
  loadEditState,
  loadUserPresets,
  saveUserPresets,
  loadSettings,
  saveSettings,
  Settings,
  ensureCacheDir,
  cleanCache
} from './stateStore'
import * as ai from './ai'

const isVerify = process.argv.includes('--verify-setup')

async function runVerify(): Promise<void> {
  /* eslint-disable no-console */
  console.log('graderoom verify-setup')
  console.log('======================')
  const report = await verifyDecoders()
  for (const [k, v] of Object.entries(report)) {
    console.log(`${k.padEnd(12)} ${v}`)
  }
  const ok = !Object.values(report).some((v) => v.startsWith('FAILED'))
  console.log(ok ? '\nAll decoders available. You are good to go.' : '\nSome decoders failed — see above.')
  app.exit(ok ? 0 : 1)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#161616',
    title: 'graderoom',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  win.on('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:')) shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function registerIpc(): void {
  ipcMain.handle('dialog:openFiles', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Images', extensions: [...ALL_EXTS] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    return res.canceled ? [] : res.filePaths
  })

  ipcMain.handle('dialog:openFolder', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (res.canceled || !res.filePaths[0]) return { folder: null, files: [] }
    const folder = res.filePaths[0]
    const entries = await readdir(folder)
    const files = entries
      .filter((f) => ALL_EXTS.has(extOf(f)))
      .sort()
      .map((f) => path.join(folder, f))
    return { folder, files }
  })

  ipcMain.handle('dialog:savePath', async (_e, defName: string, extensions: string[]) => {
    const res = await dialog.showSaveDialog({
      defaultPath: defName,
      filters: [{ name: 'Export', extensions }]
    })
    return res.canceled ? null : res.filePath
  })

  ipcMain.handle('dialog:pickFolder', async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    return res.canceled ? null : res.filePaths[0]
  })

  ipcMain.handle('image:decode', async (_e, filePath: string, maxDim: number | null) => {
    const img = await decodeImage(filePath, maxDim)
    return img // ArrayBuffer transfers via structured clone
  })

  // RAW bytes for renderer-side libraw-wasm decoding
  ipcMain.handle('file:readBytes', async (_e, filePath: string) => {
    const buf = await readFile(filePath)
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })

  ipcMain.handle('image:thumb', async (_e, filePath: string, size: number) => {
    const buf = await makeThumbnail(filePath, size)
    return `data:image/jpeg;base64,${buf.toString('base64')}`
  })

  ipcMain.handle(
    'export:run',
    async (_e, pixels: ArrayBuffer, width: number, height: number, opts: ExportOptions) => {
      return exportImage(pixels, width, height, opts)
    }
  )

  ipcMain.handle('export:defaultName', (_e, srcPath: string, format: string) =>
    defaultExportName(srcPath, format)
  )

  ipcMain.handle('state:save', (_e, imagePath: string, state: unknown) => saveEditState(imagePath, state))
  ipcMain.handle('state:load', (_e, imagePath: string) => loadEditState(imagePath))

  ipcMain.handle('presets:load', () => loadUserPresets())
  ipcMain.handle('presets:save', (_e, presets: unknown[]) => saveUserPresets(presets))

  ipcMain.handle('settings:load', () => loadSettings())
  ipcMain.handle('settings:save', (_e, s: Settings) => saveSettings(s))

  ipcMain.handle('lut:save', async (_e, text: string, defName: string) => {
    const res = await dialog.showSaveDialog({
      defaultPath: defName,
      filters: [{ name: 'Cube LUT', extensions: ['cube'] }]
    })
    if (res.canceled || !res.filePath) return null
    await writeFile(res.filePath, text, 'utf8')
    return res.filePath
  })

  ipcMain.handle('ai:subjectMask', (_e, filePath: string) => ai.subjectMask(filePath))
  ipcMain.handle('ai:upscale', (_e, filePath: string, scale: 2 | 4) => ai.upscale(filePath, scale))
  ipcMain.handle('ai:denoise', (_e, filePath: string) => ai.denoise(filePath))

  ipcMain.handle('app:platform', () => ({ platform: process.platform, arch: process.arch }))
  ipcMain.handle('app:verify', () => verifyDecoders())
}

app.whenReady().then(async () => {
  if (isVerify) {
    await runVerify()
    return
  }
  await ensureCacheDir()
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  void cleanCache()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
