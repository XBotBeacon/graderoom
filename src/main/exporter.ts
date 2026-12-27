import sharp, { type Gravity } from 'sharp'
import path from 'node:path'

export interface WatermarkOptions {
  kind: 'text' | 'image'
  text?: string
  imagePath?: string
  position: 'tl' | 'tr' | 'bl' | 'br' | 'center'
  opacity: number // 0..1
  scale: number // fraction of output width, 0..1
}

export interface ExportOptions {
  outPath: string
  format: 'jpeg' | 'png' | 'webp' | 'tiff'
  quality: number // 1..100 (jpeg/webp)
  resizeMode: 'none' | 'longEdge' | 'percent'
  longEdge?: number
  percent?: number
  outputSharpen: number // 0..100
  keepMetadata: boolean
  srcPath: string // to copy metadata from when keepMetadata
  watermark?: WatermarkOptions
}

const GRAVITY: Record<WatermarkOptions['position'], string> = {
  tl: 'northwest',
  tr: 'northeast',
  bl: 'southwest',
  br: 'southeast',
  center: 'centre'
}

async function buildWatermark(wm: WatermarkOptions, outWidth: number): Promise<Buffer> {
  const targetW = Math.max(16, Math.round(outWidth * wm.scale))
  if (wm.kind === 'image' && wm.imagePath) {
    const resized = await sharp(wm.imagePath)
      .resize(targetW, undefined, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    // scale existing alpha by opacity
    const px = resized.data
    const op = Math.max(0, Math.min(1, wm.opacity))
    for (let i = 3; i < px.length; i += 4) px[i] = Math.round(px[i] * op)
    return sharp(px, {
      raw: { width: resized.info.width, height: resized.info.height, channels: 4 }
    })
      .png()
      .toBuffer()
  }
  const text = (wm.text || 'graderoom').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const fontSize = Math.max(12, Math.round(targetW / Math.max(4, text.length * 0.55)))
  const h = Math.round(fontSize * 1.6)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${targetW}" height="${h}">
    <text x="50%" y="55%" dominant-baseline="middle" text-anchor="middle"
      font-family="Helvetica, Arial, sans-serif" font-weight="600" font-size="${fontSize}"
      fill="#ffffff" fill-opacity="${wm.opacity}" stroke="#000000" stroke-opacity="${wm.opacity * 0.35}" stroke-width="1">${text}</text>
  </svg>`
  return Buffer.from(svg)
}

export async function exportImage(
  pixels: ArrayBuffer,
  width: number,
  height: number,
  opts: ExportOptions
): Promise<{ outPath: string; bytes: number }> {
  let img = sharp(Buffer.from(pixels), {
    limitInputPixels: false,
    raw: { width, height, channels: 4 }
  })

  let outW = width
  if (opts.resizeMode === 'longEdge' && opts.longEdge) {
    img = img.resize(opts.longEdge, opts.longEdge, { fit: 'inside', withoutEnlargement: true })
    const s = Math.min(1, opts.longEdge / Math.max(width, height))
    outW = Math.round(width * s)
  } else if (opts.resizeMode === 'percent' && opts.percent) {
    const s = opts.percent / 100
    img = img.resize(Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s)), {
      fit: 'inside'
    })
    outW = Math.max(1, Math.round(width * s))
  }

  if (opts.outputSharpen > 0) {
    const a = opts.outputSharpen / 100
    img = img.sharpen({ sigma: 0.4 + a * 0.9, m1: 0.4 + a * 1.2, m2: a * 0.6 })
  }

  if (opts.watermark) {
    const wmBuf = await buildWatermark(opts.watermark, outW)
    img = img.composite([
      { input: wmBuf, gravity: GRAVITY[opts.watermark.position] as Gravity }
    ])
  }

  if (opts.keepMetadata) {
    // Best-effort: carry over the key shooting metadata from the source file.
    // (Raw EXIF blobs can't be attached to a fresh pixel buffer, so we rebuild
    // the fields that matter to creators/socials.)
    try {
      const exifr = await import('exifr')
      const meta = await exifr.parse(opts.srcPath, {
        pick: ['Make', 'Model', 'LensModel', 'FNumber', 'ExposureTime', 'ISO', 'FocalLength', 'DateTimeOriginal']
      })
      if (meta) {
        const ifd0: Record<string, string> = {}
        const exif: Record<string, string> = {}
        if (meta.Make) ifd0.Make = String(meta.Make)
        if (meta.Model) ifd0.Model = String(meta.Model)
        if (meta.LensModel) exif.LensModel = String(meta.LensModel)
        if (meta.FNumber) exif.FNumber = String(meta.FNumber)
        if (meta.ExposureTime) exif.ExposureTime = String(meta.ExposureTime)
        if (meta.ISO) exif.ISOSpeedRatings = String(meta.ISO)
        if (meta.FocalLength) exif.FocalLength = String(meta.FocalLength)
        if (meta.DateTimeOriginal) exif.DateTimeOriginal = new Date(meta.DateTimeOriginal).toISOString()
        img = img.withExif({ IFD0: ifd0, ExifIFD: exif } as never)
      }
    } catch {
      // metadata copy is best-effort (e.g. RAW sources exifr can't fully read)
    }
  }

  switch (opts.format) {
    case 'jpeg':
      img = img.jpeg({ quality: opts.quality, mozjpeg: true, chromaSubsampling: opts.quality >= 90 ? '4:4:4' : '4:2:0' })
      break
    case 'png':
      img = img.png({ compressionLevel: 8 })
      break
    case 'webp':
      img = img.webp({ quality: opts.quality })
      break
    case 'tiff':
      img = img.tiff({ compression: 'lzw' })
      break
  }

  const info = await img.toFile(opts.outPath)
  return { outPath: opts.outPath, bytes: info.size }
}

export function defaultExportName(srcPath: string, format: string): string {
  const base = path.basename(srcPath, path.extname(srcPath))
  const ext = format === 'jpeg' ? 'jpg' : format
  return `${base}-edit.${ext}`
}
