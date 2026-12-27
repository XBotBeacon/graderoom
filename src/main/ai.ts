// Hosted AI helpers via the Replicate API. These are strictly optional:
// nothing in the core editor depends on them, and they only run when the
// user explicitly clicks an AI action after configuring an API token.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp, { type CreateRaw } from 'sharp'
import { loadSettings } from './stateStore'
import { decodeImage } from './decode'

async function client() {
  const settings = await loadSettings()
  if (!settings.replicateToken) {
    throw new Error('No Replicate API token set. Add one in Settings (gear icon) to use AI features.')
  }
  const { default: Replicate } = await import('replicate')
  return { replicate: new Replicate({ auth: settings.replicateToken }), settings }
}

const RAW_EXT = new Set(['cr2', 'cr3', 'nef', 'arw', 'raf', 'rw2', 'dng'])

// Some formats (HEIC) can't be uploaded directly; re-encode to JPEG first.
async function asUploadableDataUrl(filePath: string, maxDim = 2048): Promise<string> {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  if (RAW_EXT.has(ext)) {
    // RAW decodes only in the renderer; AI (main process) can't reach it.
    throw new Error('AI helpers need a rendered image — export this RAW to JPEG/PNG first, then run AI on that file.')
  }
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    const buf = await sharp(filePath).resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer()
    return `data:image/jpeg;base64,${buf.toString('base64')}`
  }
  const decoded = await decodeImage(filePath, maxDim)
  let img = sharp(Buffer.from(decoded.data), {
    limitInputPixels: false,
    raw: { width: decoded.width, height: decoded.height, channels: 4, depth: decoded.bits === 16 ? 'ushort' : 'uchar' } as CreateRaw
  })
  const buf = await img.jpeg({ quality: 92 }).toBuffer()
  return `data:image/jpeg;base64,${buf.toString('base64')}`
}

async function outputToBuffer(output: unknown): Promise<Buffer> {
  const first = Array.isArray(output) ? output[0] : output
  if (!first) throw new Error('AI model returned no output')
  // Replicate client 1.x returns FileOutput (has .blob()); older paths return URL strings
  if (typeof first === 'object' && 'blob' in (first as object)) {
    const blob = await (first as { blob(): Promise<Blob> }).blob()
    return Buffer.from(await blob.arrayBuffer())
  }
  const url = typeof first === 'string' ? first : String(first)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to download AI output (${res.status})`)
  return Buffer.from(await res.arrayBuffer())
}

// Subject/car mask: run background removal, return the alpha channel as a
// grayscale PNG the renderer uses as a mask texture.
export async function subjectMask(filePath: string): Promise<{ png: ArrayBuffer; width: number; height: number }> {
  const { replicate, settings } = await client()
  const image = await asUploadableDataUrl(filePath)
  const output = await replicate.run(settings.maskModel as `${string}/${string}`, { input: { image } })
  const cutout = await outputToBuffer(output)
  const alpha = await sharp(cutout).ensureAlpha().extractChannel(3).png().toBuffer()
  const meta = await sharp(alpha).metadata()
  const ab = alpha.buffer.slice(alpha.byteOffset, alpha.byteOffset + alpha.byteLength)
  return { png: ab as ArrayBuffer, width: meta.width || 0, height: meta.height || 0 }
}

export async function upscale(filePath: string, scale: 2 | 4): Promise<string> {
  const { replicate, settings } = await client()
  const image = await asUploadableDataUrl(filePath, 4096)
  const output = await replicate.run(settings.upscaleModel as `${string}/${string}`, {
    input: { image, scale }
  })
  const buf = await outputToBuffer(output)
  const outPath = filePath.replace(/\.[^.]+$/, '') + `-upscaled${scale}x.png`
  await writeFile(outPath, await sharp(buf).png().toBuffer())
  return outPath
}

export async function denoise(filePath: string): Promise<string> {
  const { replicate, settings } = await client()
  const image = await asUploadableDataUrl(filePath, 4096)
  const output = await replicate.run(settings.denoiseModel as `${string}/${string}`, {
    input: { image, task_type: 'Image Denoising' }
  })
  const buf = await outputToBuffer(output)
  const outPath = filePath.replace(/\.[^.]+$/, '') + '-denoised.png'
  await writeFile(outPath, await sharp(buf).png().toBuffer())
  return outPath
}
