// Owns the Pipeline instance and the render loop, outside React.
import { Pipeline, SourceImage } from './engine/pipeline'
import { EditState, defaultEditState } from './state/types'
import { bridge } from './bridge'

const PROXY_DIM = 2560

class EngineHost {
  pipeline: Pipeline | null = null
  private currentPath: string | null = null
  private raf = 0
  private dirty = false
  private lastState: EditState | null = null
  private lastOpts = { mode: 'edit' as 'edit' | 'before' | 'split', splitX: 0.5, showClipping: false }
  onHistogram: ((h: { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array } | null) => void) | null = null
  onSourceChanged: (() => void) | null = null
  private histCounter = 0

  attach(canvas: HTMLCanvasElement): void {
    if (this.pipeline) return
    this.pipeline = new Pipeline(canvas)
  }

  async loadImage(path: string): Promise<void> {
    if (!this.pipeline) return
    const d = await bridge.decode(path, PROXY_DIM)
    this.currentPath = path
    this.pipeline.setSource({ width: d.width, height: d.height, bits: d.bits, data: d.data })
    this.onSourceChanged?.()
    this.requestRender()
  }

  get path(): string | null {
    return this.currentPath
  }

  setRenderState(state: EditState, opts: { mode: 'edit' | 'before' | 'split'; splitX: number; showClipping: boolean }): void {
    this.lastState = state
    this.lastOpts = opts
    this.requestRender()
  }

  requestRender(): void {
    if (this.dirty) return
    this.dirty = true
    this.raf = requestAnimationFrame(() => {
      this.dirty = false
      this.renderNow()
    })
  }

  private renderNow(): void {
    if (!this.pipeline || !this.pipeline.hasSource() || !this.lastState) return
    this.pipeline.render(this.lastState, {
      mode: this.lastOpts.mode,
      splitX: this.lastOpts.splitX,
      showClipping: this.lastOpts.showClipping,
      beforeState: defaultEditState()
    })
    // histogram is cheaper than the render; refresh every other frame
    if (this.onHistogram && this.histCounter++ % 2 === 0) {
      this.onHistogram(this.pipeline.histogram(this.lastState))
    }
  }

  async exportCurrent(
    state: EditState,
    opts: Record<string, unknown>,
    srcPath: string
  ): Promise<{ outPath: string; bytes: number }> {
    if (!this.pipeline) throw new Error('No pipeline')
    const full = await bridge.decode(srcPath, null)
    const src: SourceImage = { width: full.width, height: full.height, bits: full.bits, data: full.data }
    const { data, width, height } = this.pipeline.exportPixels(src, state)
    const result = await bridge.exportRun(data.buffer as ArrayBuffer, width, height, { ...opts, srcPath })
    // restore the editing proxy
    if (this.currentPath) {
      const d = await bridge.decode(this.currentPath, PROXY_DIM)
      this.pipeline.setSource({ width: d.width, height: d.height, bits: d.bits, data: d.data })
      this.requestRender()
    }
    return result
  }

  thumbnail(state: EditState, size: number): string | null {
    if (!this.pipeline || !this.pipeline.hasSource()) return null
    const url = this.pipeline.thumbnail(state, size)
    this.requestRender() // restore viewer after offscreen render
    return url
  }

  bakeCube(state: EditState, title: string): string {
    if (!this.pipeline) throw new Error('No pipeline')
    const cube = this.pipeline.bakeCube(state, 33, title)
    this.requestRender()
    return cube
  }

  pickLinear(u: number, v: number): [number, number, number] | null {
    return this.pipeline?.pickLinear(u, v) ?? null
  }

  setAiMask(maskId: string, width: number, height: number, gray: Uint8Array): void {
    this.pipeline?.setAiMask(maskId, width, height, gray)
    this.requestRender()
  }

  sourceSize(): { w: number; h: number } {
    return this.pipeline?.sourceSize ?? { w: 0, h: 0 }
  }

  outputSize(state: EditState): { w: number; h: number } {
    return this.pipeline?.hasSource() ? this.pipeline.outputSize(state) : { w: 0, h: 0 }
  }

  resizeCanvas(w: number, h: number): void {
    this.pipeline?.resizeCanvas(w, h)
    this.requestRender()
  }
}

export const engine = new EngineHost()

// WB eyedropper: from a linear RGB sample, solve temp/tint so the pixel
// becomes neutral under our wbGains model.
export function solveWhiteBalance(rgb: [number, number, number]): { temp: number; tint: number } {
  const [r, g, b] = rgb.map((v) => Math.max(v, 1e-5))
  const a = Math.log2(g / r)
  const c = Math.log2(g / b)
  const temp = ((a - c) / 0.9) * 100
  const tint = ((a + c) / 0.9) * 100
  return {
    temp: Math.max(-100, Math.min(100, temp)),
    tint: Math.max(-100, Math.min(100, tint))
  }
}
