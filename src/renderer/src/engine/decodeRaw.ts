// Renderer-side RAW decoding via libraw-wasm. Runs here (not in the Electron
// main process) because libraw-wasm dispatches to a browser Web Worker that
// only exists in a browser/renderer context. Keeps the full 16-bit dynamic
// range needed for highlight/shadow recovery on RAW files.
import type { DecodeResult } from '../bridge'

interface RawImage {
  data: Uint16Array | Uint8Array
  width: number
  height: number
  colors?: number
  bits?: number
}

// High-quality box downsample of an interleaved 16-bit image to fit maxDim on
// its long edge, preserving precision (canvas would clamp to 8-bit).
function boxDownsample16(
  src: Uint16Array,
  w: number,
  h: number,
  channels: number,
  maxDim: number
): { data: Uint16Array; width: number; height: number } {
  const scale = maxDim / Math.max(w, h)
  if (scale >= 1) return { data: src, width: w, height: h }
  const dw = Math.max(1, Math.round(w * scale))
  const dh = Math.max(1, Math.round(h * scale))
  const out = new Uint16Array(dw * dh * channels)
  const sxRatio = w / dw
  const syRatio = h / dh
  for (let dy = 0; dy < dh; dy++) {
    const sy0 = Math.floor(dy * syRatio)
    const sy1 = Math.min(h, Math.floor((dy + 1) * syRatio))
    for (let dx = 0; dx < dw; dx++) {
      const sx0 = Math.floor(dx * sxRatio)
      const sx1 = Math.min(w, Math.floor((dx + 1) * sxRatio))
      const n = Math.max(1, (sy1 - sy0) * (sx1 - sx0))
      for (let c = 0; c < channels; c++) {
        let sum = 0
        for (let sy = sy0; sy < sy1; sy++) {
          const row = sy * w * channels
          for (let sx = sx0; sx < sx1; sx++) sum += src[row + sx * channels + c]
        }
        out[(dy * dw + dx) * channels + c] = Math.round(sum / n)
      }
    }
  }
  return { data: out, width: dw, height: dh }
}

// Interleave to RGBA16 for the GPU (which always samples 4 channels).
function toRgba16(src: Uint16Array, w: number, h: number, channels: number): Uint16Array {
  if (channels === 4) return src
  const out = new Uint16Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = src[i * channels]
    out[i * 4 + 1] = src[i * channels + 1]
    out[i * 4 + 2] = src[i * channels + 2]
    out[i * 4 + 3] = 65535
  }
  return out
}

export async function decodeRawBytes(bytes: ArrayBuffer, maxDim: number | null): Promise<DecodeResult> {
  const { default: LibRaw } = await import('libraw-wasm')
  const raw = new LibRaw()
  try {
    await raw.open(new Uint8Array(bytes), {
      outputBps: 16,
      outputColor: 1, // sRGB primaries
      useCameraWb: true, // camera's recorded white balance as the neutral start
      userQual: 3, // AHD demosaic — good quality/speed balance
      // half-size decode gives a cheap high-quality proxy for big sensors
      halfSize: maxDim !== null
    })
    const img = (await raw.imageData()) as RawImage
    if (!img || !img.data) throw new Error('RAW decode produced no image data')
    const channels = img.colors ?? 3
    let data = img.data instanceof Uint16Array ? img.data : Uint16Array.from(img.data)
    let width = img.width
    let height = img.height
    if (maxDim !== null) {
      const ds = boxDownsample16(data, width, height, channels, maxDim)
      data = ds.data
      width = ds.width
      height = ds.height
    }
    const rgba = toRgba16(data, width, height, channels)
    return {
      width,
      height,
      bits: 16,
      data: rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer,
      isRaw: true
    }
  } finally {
    raw.dispose?.()
  }
}
