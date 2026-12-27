// Runtime bridge. In Electron, window.gr (preload) provides native decode,
// dialogs and export. In a plain browser (npm run dev:web) a fallback lets us
// develop the pipeline/UI: JPEG/PNG via createImageBitmap, downloads for
// export, localStorage persistence. RAW/HEIC/AI need Electron.

export interface DecodeResult {
  width: number
  height: number
  bits: 8 | 16
  data: ArrayBuffer
  isRaw: boolean
}

interface GrNative {
  openFiles(): Promise<string[]>
  openFolder(): Promise<{ folder: string | null; files: string[] }>
  savePath(defName: string, extensions: string[]): Promise<string | null>
  pickFolder(): Promise<string | null>
  decode(filePath: string, maxDim: number | null): Promise<DecodeResult>
  readBytes(filePath: string): Promise<ArrayBuffer>
  thumb(filePath: string, size: number): Promise<string>
  exportRun(pixels: ArrayBuffer, width: number, height: number, opts: unknown): Promise<{ outPath: string; bytes: number }>
  exportDefaultName(srcPath: string, format: string): Promise<string>
  saveState(imagePath: string, state: unknown): Promise<void>
  loadState(imagePath: string): Promise<unknown | null>
  loadPresets(): Promise<unknown[]>
  savePresets(presets: unknown[]): Promise<void>
  loadSettings(): Promise<Record<string, string>>
  saveSettings(s: Record<string, string>): Promise<void>
  saveLut(text: string, defName: string): Promise<string | null>
  aiSubjectMask(filePath: string): Promise<{ png: ArrayBuffer; width: number; height: number }>
  aiUpscale(filePath: string, scale: 2 | 4): Promise<string>
  aiDenoise(filePath: string): Promise<string>
  platform(): Promise<{ platform: string; arch: string }>
  verify(): Promise<Record<string, string>>
}

declare global {
  interface Window {
    gr?: GrNative
  }
}

export const isElectron = typeof window !== 'undefined' && !!window.gr

const RAW_EXTS = new Set(['cr2', 'cr3', 'nef', 'arw', 'raf', 'rw2', 'dng'])
function extOf(p: string): string {
  const m = p.toLowerCase().match(/\.([a-z0-9]+)$/)
  return m ? m[1] : ''
}

// Convert a 16-bit RGBA decode result to an 8-bit JPEG data URL for thumbnails.
function rawToThumbUrl(d: DecodeResult): string {
  const u16 = new Uint16Array(d.data)
  const rgba = new Uint8ClampedArray(d.width * d.height * 4)
  for (let i = 0; i < d.width * d.height; i++) {
    rgba[i * 4] = u16[i * 4] >> 8
    rgba[i * 4 + 1] = u16[i * 4 + 1] >> 8
    rgba[i * 4 + 2] = u16[i * 4 + 2] >> 8
    rgba[i * 4 + 3] = 255
  }
  const cnv = document.createElement('canvas')
  cnv.width = d.width
  cnv.height = d.height
  cnv.getContext('2d')!.putImageData(new ImageData(rgba, d.width, d.height), 0, 0)
  return cnv.toDataURL('image/jpeg', 0.8)
}

// ---------- browser fallback ----------

const browserFiles = new Map<string, File>()

async function browserPick(): Promise<string[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = '.jpg,.jpeg,.png,.webp'
    input.onchange = () => {
      const out: string[] = []
      for (const f of input.files ? Array.from(input.files) : []) {
        const key = `browser://${f.name}`
        browserFiles.set(key, f)
        out.push(key)
      }
      resolve(out)
    }
    input.oncancel = () => resolve([])
    input.click()
  })
}

async function browserDecode(filePath: string, maxDim: number | null): Promise<DecodeResult> {
  const f = browserFiles.get(filePath)
  if (!f) throw new Error('File not found: ' + filePath)
  const bmp = await createImageBitmap(f)
  let w = bmp.width
  let h = bmp.height
  if (maxDim && Math.max(w, h) > maxDim) {
    const s = maxDim / Math.max(w, h)
    w = Math.round(w * s)
    h = Math.round(h * s)
  }
  const cnv = new OffscreenCanvas(w, h)
  const ctx = cnv.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, w, h)
  const img = ctx.getImageData(0, 0, w, h)
  bmp.close()
  return { width: w, height: h, bits: 8, data: img.data.buffer as ArrayBuffer, isRaw: false }
}

async function browserThumb(filePath: string, size: number): Promise<string> {
  const d = await browserDecode(filePath, size)
  const cnv = document.createElement('canvas')
  cnv.width = d.width
  cnv.height = d.height
  cnv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(d.data), d.width, d.height), 0, 0)
  return cnv.toDataURL('image/jpeg', 0.8)
}

function download(name: string, blob: Blob): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// ---------- unified API ----------

export const bridge = {
  isElectron,

  openFiles: (): Promise<string[]> => (isElectron ? window.gr!.openFiles() : browserPick()),

  openFolder: async (): Promise<{ folder: string | null; files: string[] }> =>
    isElectron ? window.gr!.openFolder() : { folder: 'browser', files: await browserPick() },

  decode: async (p: string, maxDim: number | null): Promise<DecodeResult> => {
    if (isElectron && RAW_EXTS.has(extOf(p))) {
      const bytes = await window.gr!.readBytes(p)
      const { decodeRawBytes } = await import('./engine/decodeRaw')
      return decodeRawBytes(bytes, maxDim)
    }
    return isElectron ? window.gr!.decode(p, maxDim) : browserDecode(p, maxDim)
  },

  thumb: async (p: string, size: number): Promise<string> => {
    if (isElectron && RAW_EXTS.has(extOf(p))) {
      const bytes = await window.gr!.readBytes(p)
      const { decodeRawBytes } = await import('./engine/decodeRaw')
      const d = await decodeRawBytes(bytes, size)
      return rawToThumbUrl(d)
    }
    return isElectron ? window.gr!.thumb(p, size) : browserThumb(p, size)
  },

  exportRun: async (
    pixels: ArrayBuffer,
    width: number,
    height: number,
    opts: Record<string, unknown>
  ): Promise<{ outPath: string; bytes: number }> => {
    if (isElectron) return window.gr!.exportRun(pixels, width, height, opts)
    const cnv = document.createElement('canvas')
    cnv.width = width
    cnv.height = height
    cnv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
    const format = String(opts.format || 'jpeg')
    const quality = Number(opts.quality ?? 90)
    const outPath = String(opts.outPath || 'export.jpg')
    const type = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise<Blob>((res) => cnv.toBlob((b) => res(b!), type, quality / 100))
    download(outPath, blob)
    return { outPath, bytes: blob.size }
  },

  savePath: async (defName: string, _exts: string[]): Promise<string | null> =>
    isElectron ? window.gr!.savePath(defName, _exts) : defName,

  pickFolder: async (): Promise<string | null> => (isElectron ? window.gr!.pickFolder() : 'downloads'),

  exportDefaultName: async (srcPath: string, format: string): Promise<string> => {
    if (isElectron) return window.gr!.exportDefaultName(srcPath, format)
    const base = srcPath.split('/').pop()!.replace(/\.[^.]+$/, '')
    return `${base}-edit.${format === 'jpeg' ? 'jpg' : format}`
  },

  saveState: async (imagePath: string, state: unknown): Promise<void> => {
    if (isElectron) return window.gr!.saveState(imagePath, state)
    localStorage.setItem('gr-edit:' + imagePath, JSON.stringify(state))
  },

  loadState: async (imagePath: string): Promise<unknown | null> => {
    if (isElectron) return window.gr!.loadState(imagePath)
    const s = localStorage.getItem('gr-edit:' + imagePath)
    return s ? JSON.parse(s) : null
  },

  loadPresets: async (): Promise<unknown[]> => {
    if (isElectron) return window.gr!.loadPresets()
    const s = localStorage.getItem('gr-presets')
    return s ? JSON.parse(s) : []
  },

  savePresets: async (presets: unknown[]): Promise<void> => {
    if (isElectron) return window.gr!.savePresets(presets)
    localStorage.setItem('gr-presets', JSON.stringify(presets))
  },

  loadSettings: async (): Promise<Record<string, string>> => {
    if (isElectron) return window.gr!.loadSettings()
    const s = localStorage.getItem('gr-settings')
    return s ? JSON.parse(s) : {}
  },

  saveSettings: async (s: Record<string, string>): Promise<void> => {
    if (isElectron) return window.gr!.saveSettings(s)
    localStorage.setItem('gr-settings', JSON.stringify(s))
  },

  saveLut: async (text: string, defName: string): Promise<string | null> => {
    if (isElectron) return window.gr!.saveLut(text, defName)
    download(defName, new Blob([text], { type: 'text/plain' }))
    return defName
  },

  aiSubjectMask: (p: string): Promise<{ png: ArrayBuffer; width: number; height: number }> => {
    if (isElectron) return window.gr!.aiSubjectMask(p)
    return Promise.reject(new Error('AI features need the desktop app (npm run dev)'))
  },
  aiUpscale: (p: string, scale: 2 | 4): Promise<string> => {
    if (isElectron) return window.gr!.aiUpscale(p, scale)
    return Promise.reject(new Error('AI features need the desktop app (npm run dev)'))
  },
  aiDenoise: (p: string): Promise<string> => {
    if (isElectron) return window.gr!.aiDenoise(p)
    return Promise.reject(new Error('AI features need the desktop app (npm run dev)'))
  },

  platform: async (): Promise<{ platform: string; arch: string }> =>
    isElectron ? window.gr!.platform() : { platform: 'browser', arch: 'web' }
}
