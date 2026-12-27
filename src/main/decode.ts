import sharp, { type Sharp, type CreateRaw } from 'sharp'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const RAW_EXTS = new Set(['cr2', 'cr3', 'nef', 'arw', 'raf', 'rw2', 'dng'])
export const HEIC_EXTS = new Set(['heic', 'heif'])
export const STD_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'])
export const ALL_EXTS = new Set([...RAW_EXTS, ...HEIC_EXTS, ...STD_EXTS])

export function extOf(p: string): string {
  return path.extname(p).slice(1).toLowerCase()
}

export interface DecodedImage {
  width: number
  height: number
  bits: 8 | 16
  // Pixel data is RGBA interleaved, sRGB-encoded (gamma). 16-bit sources keep
  // full precision; the GPU pipeline linearizes on upload.
  data: ArrayBuffer
  isRaw: boolean
}

// EXIF orientation -> sharp operations. sharp's .rotate() with no args handles
// this for formats it can parse, but HEIC pixels come from heic-decode with no
// orientation applied, so we map it manually.
function applyOrientation(img: Sharp, orientation: number | undefined): Sharp {
  switch (orientation) {
    case 2: return img.flop()
    case 3: return img.rotate(180)
    case 4: return img.flip()
    case 5: return img.rotate(90).flop()
    case 6: return img.rotate(90)
    case 7: return img.rotate(270).flop()
    case 8: return img.rotate(270)
    default: return img
  }
}

interface SourcePixels {
  buf: Buffer
  width: number
  height: number
  channels: 3 | 4
  bits: 8 | 16
  orientation?: number
}

async function loadSource(filePath: string): Promise<SourcePixels> {
  const ext = extOf(filePath)

  if (RAW_EXTS.has(ext)) {
    // libraw-wasm decodes via a browser Web Worker, which only exists in the
    // renderer process. RAW is therefore decoded renderer-side (see
    // renderer/src/engine/decodeRaw.ts); main only serves the file bytes.
    throw new Error('RAW files are decoded in the renderer; call file:readBytes instead')
  }

  if (HEIC_EXTS.has(ext)) {
    const { default: decodeHeic } = await import('heic-decode')
    const exifr = await import('exifr')
    const buffer = await readFile(filePath)
    const { width, height, data } = await decodeHeic({ buffer })
    let orientation: number | undefined
    try {
      orientation = await exifr.orientation(buffer)
    } catch {
      orientation = undefined
    }
    return { buf: Buffer.from(data.buffer as ArrayBuffer), width, height, channels: 4, bits: 8, orientation }
  }

  // sharp-native formats: decode metadata to learn bit depth
  const meta = await sharp(filePath).metadata()
  const is16 = meta.depth === 'ushort'
  const pipeline = sharp(filePath, { limitInputPixels: false })
    .rotate() // honor EXIF orientation
    .toColourspace('srgb') // convert from embedded profile if present
  const rawOut = await pipeline
    .ensureAlpha()
    .raw({ depth: is16 ? 'ushort' : 'uchar' })
    .toBuffer({ resolveWithObject: true })
  return {
    buf: rawOut.data,
    width: rawOut.info.width,
    height: rawOut.info.height,
    channels: 4,
    bits: is16 ? 16 : 8
  }
}

async function toRgba(src: SourcePixels, maxDim: number | null): Promise<DecodedImage> {
  const depth = src.bits === 16 ? 'ushort' : 'uchar'
  let img = sharp(src.buf, {
    limitInputPixels: false,
    raw: { width: src.width, height: src.height, channels: src.channels, depth } as CreateRaw
  })
  img = applyOrientation(img, src.orientation)
  if (maxDim) {
    img = img.resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
  }
  const out = await img
    .ensureAlpha()
    .raw({ depth })
    .toBuffer({ resolveWithObject: true })
  const buf = out.data
  return {
    width: out.info.width,
    height: out.info.height,
    bits: src.bits,
    data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    isRaw: false
  }
}

export async function decodeImage(filePath: string, maxDim: number | null): Promise<DecodedImage> {
  const src = await loadSource(filePath)
  const out = await toRgba(src, maxDim)
  out.isRaw = RAW_EXTS.has(extOf(filePath))
  return out
}

export async function makeThumbnail(filePath: string, size: number): Promise<Buffer> {
  const src = await loadSource(filePath)
  const depth = src.bits === 16 ? 'ushort' : 'uchar'
  let img = sharp(src.buf, {
    limitInputPixels: false,
    raw: { width: src.width, height: src.height, channels: src.channels, depth } as CreateRaw
  })
  img = applyOrientation(img, src.orientation)
  return img.resize(size, size, { fit: 'inside' }).jpeg({ quality: 82 }).toBuffer()
}

export async function verifyDecoders(): Promise<Record<string, string>> {
  const report: Record<string, string> = {}
  report.platform = `${process.platform} ${process.arch}`
  report.node = process.version
  try {
    const s = sharp({ create: { width: 8, height: 8, channels: 4, background: '#808080' } })
    await s.png().toBuffer()
    report.sharp = `ok (${sharp.versions.vips ? 'libvips ' + sharp.versions.vips : 'loaded'})`
  } catch (e) {
    report.sharp = `FAILED: ${(e as Error).message}`
  }
  try {
    await import('libraw-wasm')
    report.librawWasm = 'ok (module loads; decode is exercised when a RAW file is opened)'
  } catch (e) {
    report.librawWasm = `FAILED: ${(e as Error).message}`
  }
  try {
    await import('heic-decode')
    report.heicDecode = 'ok'
  } catch (e) {
    report.heicDecode = `FAILED: ${(e as Error).message}`
  }
  return report
}
