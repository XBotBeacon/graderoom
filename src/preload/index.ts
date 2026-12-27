import { contextBridge, ipcRenderer } from 'electron'

// Typed bridge exposed as window.gr. The renderer also runs in a plain
// browser (dev mode) where window.gr is undefined and a fallback is used.
const api = {
  openFiles: (): Promise<string[]> => ipcRenderer.invoke('dialog:openFiles'),
  openFolder: (): Promise<{ folder: string | null; files: string[] }> =>
    ipcRenderer.invoke('dialog:openFolder'),
  savePath: (defName: string, extensions: string[]): Promise<string | null> =>
    ipcRenderer.invoke('dialog:savePath', defName, extensions),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickFolder'),

  decode: (
    filePath: string,
    maxDim: number | null
  ): Promise<{ width: number; height: number; bits: 8 | 16; data: ArrayBuffer; isRaw: boolean }> =>
    ipcRenderer.invoke('image:decode', filePath, maxDim),
  readBytes: (filePath: string): Promise<ArrayBuffer> => ipcRenderer.invoke('file:readBytes', filePath),
  thumb: (filePath: string, size: number): Promise<string> =>
    ipcRenderer.invoke('image:thumb', filePath, size),

  exportRun: (
    pixels: ArrayBuffer,
    width: number,
    height: number,
    opts: unknown
  ): Promise<{ outPath: string; bytes: number }> =>
    ipcRenderer.invoke('export:run', pixels, width, height, opts),
  exportDefaultName: (srcPath: string, format: string): Promise<string> =>
    ipcRenderer.invoke('export:defaultName', srcPath, format),

  saveState: (imagePath: string, state: unknown): Promise<void> =>
    ipcRenderer.invoke('state:save', imagePath, state),
  loadState: (imagePath: string): Promise<unknown | null> =>
    ipcRenderer.invoke('state:load', imagePath),

  loadPresets: (): Promise<unknown[]> => ipcRenderer.invoke('presets:load'),
  savePresets: (presets: unknown[]): Promise<void> => ipcRenderer.invoke('presets:save', presets),

  loadSettings: (): Promise<Record<string, string>> => ipcRenderer.invoke('settings:load'),
  saveSettings: (s: Record<string, string>): Promise<void> => ipcRenderer.invoke('settings:save', s),

  saveLut: (text: string, defName: string): Promise<string | null> =>
    ipcRenderer.invoke('lut:save', text, defName),

  aiSubjectMask: (filePath: string): Promise<{ png: ArrayBuffer; width: number; height: number }> =>
    ipcRenderer.invoke('ai:subjectMask', filePath),
  aiUpscale: (filePath: string, scale: 2 | 4): Promise<string> =>
    ipcRenderer.invoke('ai:upscale', filePath, scale),
  aiDenoise: (filePath: string): Promise<string> => ipcRenderer.invoke('ai:denoise', filePath),

  platform: (): Promise<{ platform: string; arch: string }> => ipcRenderer.invoke('app:platform'),
  verify: (): Promise<Record<string, string>> => ipcRenderer.invoke('app:verify')
}

export type GrApi = typeof api

contextBridge.exposeInMainWorld('gr', api)
