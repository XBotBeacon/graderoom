// Render-graph orchestrator. Proxy-resolution editing in real time; the same
// graph runs at full resolution for export.
import { compileProgram, createQuad, createFbo, createGl, destroyFbo, toHalf, Fbo } from './gl'
import { LINEARIZE_FRAG, BLUR_FRAG, COLOR_FRAG, DETAIL_FRAG, FINAL_FRAG, SPLIT_FRAG } from './shaders'
import { bakeCurveLut } from './curveLut'
import { Adjustments, EditState, Mask, MaskAdjustments } from '../state/types'

interface Prog {
  prog: WebGLProgram
  locs: Map<string, WebGLUniformLocation | null>
}

export interface SourceImage {
  width: number
  height: number
  bits: 8 | 16
  data: ArrayBuffer
}

export interface RenderOpts {
  mode: 'edit' | 'before' | 'split'
  splitX: number
  showClipping: boolean
  beforeState: EditState
}

const ZERO_MASK_ADJ: MaskAdjustments = {
  temp: 0, tint: 0, exposure: 0, contrast: 0, highlights: 0, shadows: 0,
  whites: 0, blacks: 0, texture: 0, clarity: 0, dehaze: 0, vibrance: 0, saturation: 0
}

function mat3Mul(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0)
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 3; r++)
      for (let k = 0; k < 3; k++) o[c * 3 + r] += a[k * 3 + r] * b[c * 3 + k]
  return o
}
const M_IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1]
function mTranslate(x: number, y: number): number[] {
  return [1, 0, 0, 0, 1, 0, x, y, 1]
}
function mScale(x: number, y: number): number[] {
  return [x, 0, 0, 0, y, 0, 0, 0, 1]
}
function mRotate(rad: number): number[] {
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [c, s, 0, -s, c, 0, 0, 0, 1]
}

export class Pipeline {
  private gl: WebGL2RenderingContext
  private vao: WebGLVertexArrayObject
  private progs: Record<string, Prog> = {}
  private canvas: HTMLCanvasElement

  private width = 0
  private height = 0
  private srcTex: WebGLTexture | null = null
  private lin: Fbo | null = null
  private tone: Fbo | null = null
  private compA: Fbo | null = null
  private compB: Fbo | null = null
  private blurTmp: Fbo | null = null
  private blurSmall: Fbo | null = null
  private blurLarge: Fbo | null = null
  private detail: Fbo | null = null
  private final: Fbo | null = null
  private beforeFinal: Fbo | null = null
  private hist: Fbo | null = null
  private curveTex: WebGLTexture
  private maskTextures = new Map<string, WebGLTexture>()
  private dummyMask: WebGLTexture

  // scale of spatial params relative to a 2560px reference proxy
  private resScale = 1

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const gl = createGl(canvas)
    this.gl = gl
    this.vao = createQuad(gl)
    this.progs.linearize = this.compile(LINEARIZE_FRAG)
    this.progs.blur = this.compile(BLUR_FRAG)
    this.progs.color = this.compile(COLOR_FRAG)
    this.progs.detail = this.compile(DETAIL_FRAG)
    this.progs.final = this.compile(FINAL_FRAG)
    this.progs.split = this.compile(SPLIT_FRAG)

    this.curveTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 256, 1)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)

    this.dummyMask = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.dummyMask)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, 1, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([255]))
  }

  private compile(src: string): Prog {
    return { prog: compileProgram(this.gl, src), locs: new Map() }
  }

  private loc(p: Prog, name: string): WebGLUniformLocation | null {
    if (!p.locs.has(name)) p.locs.set(name, this.gl.getUniformLocation(p.prog, name))
    return p.locs.get(name)!
  }

  private use(p: Prog): void {
    this.gl.useProgram(p.prog)
    this.gl.bindVertexArray(this.vao)
  }

  private drawTo(fbo: Fbo | null, w: number, h: number): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo ? fbo.fbo : null)
    gl.viewport(0, 0, w, h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private bindTex(p: Prog, name: string, tex: WebGLTexture, unit: number): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(this.loc(p, name), unit)
  }

  // ---------- source management ----------

  setSource(src: SourceImage): void {
    const gl = this.gl
    this.disposeSized()
    this.width = src.width
    this.height = src.height
    this.resScale = Math.max(src.width, src.height) / 2560

    this.srcTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    if (src.bits === 8) {
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, src.width, src.height)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, src.width, src.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(src.data))
    } else {
      // 16-bit: normalize to half-float for full precision in the FP16 pipeline
      const u16 = new Uint16Array(src.data)
      const f32 = new Float32Array(u16.length)
      for (let i = 0; i < u16.length; i++) f32[i] = u16[i] / 65535
      const half = toHalf(f32)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, src.width, src.height)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, src.width, src.height, gl.RGBA, gl.HALF_FLOAT, half)
    }

    const w = src.width
    const h = src.height
    const bw = Math.max(1, Math.round(w / 2))
    const bh = Math.max(1, Math.round(h / 2))
    this.lin = createFbo(gl, w, h, gl.RGBA16F)
    this.tone = createFbo(gl, w, h, gl.RGBA16F)
    this.compA = createFbo(gl, w, h, gl.RGBA16F)
    this.compB = createFbo(gl, w, h, gl.RGBA16F)
    this.blurTmp = createFbo(gl, bw, bh, gl.RGBA16F)
    this.blurSmall = createFbo(gl, bw, bh, gl.RGBA16F)
    this.blurLarge = createFbo(gl, bw, bh, gl.RGBA16F)
    this.detail = createFbo(gl, w, h, gl.RGBA16F)

    // linearize once per source
    const p = this.progs.linearize
    this.use(p)
    this.bindTex(p, 'uTex', this.srcTex, 0)
    this.drawTo(this.lin, w, h)
  }

  private disposeSized(): void {
    const gl = this.gl
    if (this.srcTex) gl.deleteTexture(this.srcTex)
    this.srcTex = null
    for (const f of [this.lin, this.tone, this.compA, this.compB, this.blurTmp, this.blurSmall, this.blurLarge, this.detail, this.final, this.beforeFinal, this.hist]) {
      destroyFbo(gl, f)
    }
    this.lin = this.tone = this.compA = this.compB = this.blurTmp = this.blurSmall = this.blurLarge = this.detail = this.final = this.beforeFinal = this.hist = null
  }

  setAiMask(maskId: string, width: number, height: number, gray: Uint8Array): void {
    const gl = this.gl
    const old = this.maskTextures.get(maskId)
    if (old) gl.deleteTexture(old)
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, width, height)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.UNSIGNED_BYTE, gray)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.maskTextures.set(maskId, tex)
  }

  hasSource(): boolean {
    return this.srcTex !== null
  }

  get sourceSize(): { w: number; h: number } {
    return { w: this.width, h: this.height }
  }

  // ---------- uniform plumbing ----------

  private setColorUniforms(p: Prog, adj: Adjustments | (MaskAdjustments & { grade?: never }), spatialOn: boolean): void {
    const gl = this.gl
    const a = adj as Adjustments
    gl.uniform2f(this.loc(p, 'uWB'), (a.temp ?? 0) / 100, (a.tint ?? 0) / 100)
    gl.uniform1f(this.loc(p, 'uExposure'), a.exposure ?? 0)
    gl.uniform1f(this.loc(p, 'uContrast'), (a.contrast ?? 0) / 100)
    gl.uniform4f(
      this.loc(p, 'uHSWB'),
      (a.highlights ?? 0) / 100,
      (a.shadows ?? 0) / 100,
      (a.whites ?? 0) / 100,
      (a.blacks ?? 0) / 100
    )
    gl.uniform3f(this.loc(p, 'uPresence'), (a.texture ?? 0) / 100, (a.clarity ?? 0) / 100, (a.dehaze ?? 0) / 100)
    gl.uniform2f(this.loc(p, 'uVibSat'), (a.vibrance ?? 0) / 100, (a.saturation ?? 0) / 100)
    gl.uniform1i(this.loc(p, 'uSpatialOn'), spatialOn ? 1 : 0)

    const hsl = a.hsl ?? Array.from({ length: 8 }, () => ({ h: 0, s: 0, l: 0 }))
    gl.uniform1fv(this.loc(p, 'uHslHue'), hsl.map((b) => b.h / 100))
    gl.uniform1fv(this.loc(p, 'uHslSat'), hsl.map((b) => b.s / 100))
    gl.uniform1fv(this.loc(p, 'uHslLum'), hsl.map((b) => b.l / 100))

    const gs = a.gradeShadows ?? { h: 0, s: 0, l: 0 }
    const gm = a.gradeMidtones ?? { h: 0, s: 0, l: 0 }
    const gh = a.gradeHighlights ?? { h: 0, s: 0, l: 0 }
    gl.uniform3f(this.loc(p, 'uGradeSh'), gs.h / 360, gs.s / 100, gs.l / 100)
    gl.uniform3f(this.loc(p, 'uGradeMid'), gm.h / 360, gm.s / 100, gm.l / 100)
    gl.uniform3f(this.loc(p, 'uGradeHi'), gh.h / 360, gh.s / 100, gh.l / 100)
    gl.uniform2f(this.loc(p, 'uGradeBB'), (a.gradeBlending ?? 50) / 100, (a.gradeBalance ?? 0) / 100)
  }

  private setMaskUniforms(p: Prog, mask: Mask | null, w: number, h: number): void {
    const gl = this.gl
    if (!mask) {
      gl.uniform1i(this.loc(p, 'uMaskMode'), 0)
      this.bindTex(p, 'uMaskTex', this.dummyMask, 6)
      return
    }
    const mode = mask.type === 'radial' ? 1 : mask.type === 'linear' ? 2 : 3
    gl.uniform1i(this.loc(p, 'uMaskMode'), mode)
    gl.uniform1i(this.loc(p, 'uMaskInvert'), mask.invert ? 1 : 0)
    const mp = mask.params
    if (mask.type === 'radial') {
      gl.uniform4f(this.loc(p, 'uMaskP0'), mp.cx, mp.cy, mp.rx, mp.ry)
      const rad = (mp.angle * Math.PI) / 180
      gl.uniform2f(this.loc(p, 'uMaskP1'), Math.cos(rad), Math.sin(rad))
      gl.uniform1f(this.loc(p, 'uMaskFeather'), Math.max(0.01, mp.feather / 100))
    } else if (mask.type === 'linear') {
      gl.uniform4f(this.loc(p, 'uMaskP0'), mp.x0, mp.y0, mp.x1, mp.y1)
    }
    gl.uniform2f(this.loc(p, 'uAspect'), w / h, 1)
    const tex = this.maskTextures.get(mask.id) ?? this.dummyMask
    this.bindTex(p, 'uMaskTex', tex, 6)
  }

  private uploadCurve(adj: Adjustments): void {
    const gl = this.gl
    const lut = bakeCurveLut({
      master: adj.curveMaster,
      r: adj.curveR,
      g: adj.curveG,
      b: adj.curveB,
      paramHighlights: adj.paramHighlights,
      paramLights: adj.paramLights,
      paramDarks: adj.paramDarks,
      paramShadows: adj.paramShadows
    })
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.HALF_FLOAT, toHalf(lut))
  }

  // ---------- render graph ----------

  // Runs tone -> blurs -> color -> masks -> detail. Returns the composite FBO.
  private runGraph(state: EditState, spatialOn: boolean): Fbo {
    const gl = this.gl
    const w = this.width
    const h = this.height
    const adj = state.adj

    // tone
    let p = this.progs.color
    this.use(p)
    gl.uniform1i(this.loc(p, 'uStage'), 0)
    this.setColorUniforms(p, adj, spatialOn)
    this.setMaskUniforms(p, null, w, h)
    this.bindTex(p, 'uTex', this.lin!.tex, 0)
    this.drawTo(this.tone!, w, h)

    // blurs of tone output at half res
    if (spatialOn) {
      const bw = this.blurSmall!.width
      const bh = this.blurSmall!.height
      const pb = this.progs.blur
      const sSmall = Math.max(0.8, 1.6 * this.resScale)
      const sLarge = Math.max(4, (Math.min(w, h) / 90) )
      this.use(pb)
      // small: tone -> tmp (H) -> blurSmall (V)
      this.bindTex(pb, 'uTex', this.tone!.tex, 0)
      gl.uniform1f(this.loc(pb, 'uSigma'), sSmall)
      gl.uniform2f(this.loc(pb, 'uDir'), 1 / bw, 0)
      this.drawTo(this.blurTmp!, bw, bh)
      this.bindTex(pb, 'uTex', this.blurTmp!.tex, 0)
      gl.uniform2f(this.loc(pb, 'uDir'), 0, 1 / bh)
      this.drawTo(this.blurSmall!, bw, bh)
      // large
      this.bindTex(pb, 'uTex', this.tone!.tex, 0)
      gl.uniform1f(this.loc(pb, 'uSigma'), sLarge / 2)
      gl.uniform2f(this.loc(pb, 'uDir'), 1 / bw, 0)
      this.drawTo(this.blurTmp!, bw, bh)
      this.bindTex(pb, 'uTex', this.blurTmp!.tex, 0)
      gl.uniform2f(this.loc(pb, 'uDir'), 0, 1 / bh)
      this.drawTo(this.blurLarge!, bw, bh)
    }

    // color
    p = this.progs.color
    this.use(p)
    gl.uniform1i(this.loc(p, 'uStage'), 1)
    this.setColorUniforms(p, adj, spatialOn)
    this.setMaskUniforms(p, null, w, h)
    this.uploadCurve(adj)
    this.bindTex(p, 'uTex', this.tone!.tex, 0)
    this.bindTex(p, 'uBlurSmall', this.blurSmall!.tex, 1)
    this.bindTex(p, 'uBlurLarge', this.blurLarge!.tex, 2)
    this.bindTex(p, 'uCurveLut', this.curveTex, 3)
    this.drawTo(this.compA!, w, h)

    // masks: ping-pong compA <-> compB
    let cur = this.compA!
    let next = this.compB!
    for (const mask of state.masks) {
      if (!mask.enabled) continue
      const hasEffect = Object.values(mask.adjust).some((v) => v !== 0)
      if (!hasEffect) continue
      this.use(p)
      gl.uniform1i(this.loc(p, 'uStage'), 2)
      this.setColorUniforms(p, { ...ZERO_MASK_ADJ, ...mask.adjust }, spatialOn)
      this.setMaskUniforms(p, mask, w, h)
      this.bindTex(p, 'uTex', cur.tex, 0)
      this.bindTex(p, 'uBlurSmall', this.blurSmall!.tex, 1)
      this.bindTex(p, 'uBlurLarge', this.blurLarge!.tex, 2)
      this.bindTex(p, 'uCurveLut', this.curveTex, 3)
      this.drawTo(next, w, h)
      ;[cur, next] = [next, cur]
    }

    // detail
    const pd = this.progs.detail
    this.use(pd)
    this.bindTex(pd, 'uTex', cur.tex, 0)
    gl.uniform2f(this.loc(pd, 'uTexel'), 1 / w, 1 / h)
    gl.uniform4f(
      this.loc(pd, 'uSharpen'),
      spatialOn ? (adj.sharpenAmount / 100) * 1.4 : 0,
      Math.max(0.6, adj.sharpenRadius * this.resScale),
      adj.sharpenDetail / 100,
      adj.sharpenMasking / 100
    )
    gl.uniform2f(this.loc(pd, 'uNr'), spatialOn ? adj.nrLuma / 100 : 0, spatialOn ? adj.nrColor / 100 : 0)
    this.drawTo(this.detail!, w, h)
    return this.detail!
  }

  // display uv -> source uv matrix for crop/rotation/flip
  private cropMatrix(state: EditState): { m: number[]; outW: number; outH: number } {
    const c = state.crop
    const k = c.rotate90
    const ow = k % 2 === 1 ? this.height : this.width
    const oh = k % 2 === 1 ? this.width : this.height
    // crop rect in oriented uv space
    let m = mTranslate(c.x, c.y)
    m = mat3Mul(m, mScale(c.w, c.h))
    // straighten about crop center, aspect-corrected
    if (c.angle !== 0) {
      const cx = c.x + c.w / 2
      const cy = c.y + c.h / 2
      const rot = mat3Mul(
        mTranslate(cx, cy),
        mat3Mul(
          mScale(1 / ow, 1 / oh),
          mat3Mul(mRotate((c.angle * Math.PI) / 180), mat3Mul(mScale(ow, oh), mTranslate(-cx, -cy)))
        )
      )
      m = mat3Mul(rot, m)
    }
    // flips in oriented space
    if (c.flipH) m = mat3Mul(mat3Mul(mTranslate(1, 0), mScale(-1, 1)), m)
    if (c.flipV) m = mat3Mul(mat3Mul(mTranslate(0, 1), mScale(1, -1)), m)
    // oriented -> raw texture space
    let mo = M_IDENT
    if (k === 1) mo = [0, -1, 0, 1, 0, 0, 0, 1, 1] // r=(o.y, 1-o.x)
    else if (k === 2) mo = [-1, 0, 0, 0, -1, 0, 1, 1, 1]
    else if (k === 3) mo = [0, 1, 0, -1, 0, 0, 1, 0, 1]
    m = mat3Mul(mo, m)
    const outW = Math.max(1, Math.round(ow * c.w))
    const outH = Math.max(1, Math.round(oh * c.h))
    return { m, outW, outH }
  }

  private runFinal(
    state: EditState,
    composite: Fbo,
    target: Fbo | null,
    w: number,
    h: number,
    showClipping: boolean,
    grainOn: boolean
  ): void {
    const gl = this.gl
    const p = this.progs.final
    const { m } = this.cropMatrix(state)
    this.use(p)
    this.bindTex(p, 'uTex', composite.tex, 0)
    gl.uniformMatrix3fv(this.loc(p, 'uUvXform'), false, new Float32Array(m))
    const a = state.adj
    gl.uniform4f(
      this.loc(p, 'uVignette'),
      a.vignetteAmount / 100,
      a.vignetteMidpoint / 100,
      a.vignetteFeather / 100,
      a.vignetteRoundness / 100
    )
    gl.uniform3f(this.loc(p, 'uGrain'), grainOn ? a.grainAmount / 100 : 0, a.grainSize / 100, a.grainRoughness / 100)
    gl.uniform2f(this.loc(p, 'uOutSize'), w, h)
    gl.uniform1f(this.loc(p, 'uSeed'), 3.71)
    gl.uniform1i(this.loc(p, 'uShowClipping'), showClipping ? 1 : 0)
    this.drawTo(target, w, h)
  }

  // ---------- public rendering ----------

  render(state: EditState, opts: RenderOpts): void {
    if (!this.hasSource()) return
    const gl = this.gl
    const { outW, outH } = this.cropMatrix(state)

    // final buffers at crop aspect, sized to proxy
    if (!this.final || this.final.width !== outW || this.final.height !== outH) {
      destroyFbo(gl, this.final)
      destroyFbo(gl, this.beforeFinal)
      this.final = createFbo(gl, outW, outH, gl.RGBA8)
      this.beforeFinal = createFbo(gl, outW, outH, gl.RGBA8)
    }

    const composite = this.runGraph(state, true)
    this.runFinal(state, composite, this.final, outW, outH, opts.showClipping, true)

    if (opts.mode !== 'edit') {
      const beforeComposite = this.runGraph(opts.beforeState, true)
      this.runFinal(opts.beforeState, beforeComposite, this.beforeFinal, outW, outH, false, true)
    }

    // blit to canvas (y-flip happens via split shader sampling)
    const ps = this.progs.split
    this.use(ps)
    this.bindTex(ps, 'uTex', (opts.mode === 'before' ? this.beforeFinal : this.final)!.tex, 0)
    this.bindTex(ps, 'uBefore', this.beforeFinal!.tex, 1)
    gl.uniform1f(this.loc(ps, 'uSplitX'), opts.mode === 'split' ? opts.splitX : -1)
    this.drawTo(null, this.canvas.width, this.canvas.height)
  }

  outputSize(state: EditState): { w: number; h: number } {
    const { outW, outH } = this.cropMatrix(state)
    return { w: outW, h: outH }
  }

  histogram(state: EditState): { r: Uint32Array; g: Uint32Array; b: Uint32Array; l: Uint32Array } | null {
    if (!this.hasSource() || !this.detail) return null
    const gl = this.gl
    const { outW, outH } = this.cropMatrix(state)
    const hw = 200
    const hh = Math.max(1, Math.round((outH / outW) * hw))
    if (!this.hist || this.hist.width !== hw || this.hist.height !== hh) {
      destroyFbo(gl, this.hist)
      this.hist = createFbo(gl, hw, hh, gl.RGBA8)
    }
    // detail FBO still holds the current composite
    this.runFinal(state, this.detail, this.hist, hw, hh, false, false)
    const px = new Uint8Array(hw * hh * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hist.fbo)
    gl.readPixels(0, 0, hw, hh, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    const r = new Uint32Array(256)
    const g = new Uint32Array(256)
    const b = new Uint32Array(256)
    const l = new Uint32Array(256)
    for (let i = 0; i < px.length; i += 4) {
      r[px[i]]++
      g[px[i + 1]]++
      b[px[i + 2]]++
      l[Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2])]++
    }
    return { r, g, b, l }
  }

  // linear RGB at a source-space uv (for the WB eyedropper)
  pickLinear(u: number, v: number): [number, number, number] | null {
    if (!this.lin) return null
    const gl = this.gl
    const x = Math.max(0, Math.min(this.width - 1, Math.round(u * this.width)))
    const y = Math.max(0, Math.min(this.height - 1, Math.round(v * this.height)))
    const out = new Float32Array(4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lin.fbo)
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.FLOAT, out)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return [out[0], out[1], out[2]]
  }

  // Render a small preview of `state` and return a data URL (preset thumbs).
  thumbnail(state: EditState, maxSize: number): string | null {
    if (!this.hasSource() || !this.detail) return null
    const gl = this.gl
    const { outW, outH } = this.cropMatrix(state)
    const s = maxSize / Math.max(outW, outH)
    const tw = Math.max(1, Math.round(outW * s))
    const th = Math.max(1, Math.round(outH * s))
    const fbo = createFbo(gl, tw, th, gl.RGBA8)
    const composite = this.runGraph(state, true)
    this.runFinal(state, composite, fbo, tw, th, false, true)
    const px = new Uint8Array(tw * th * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fbo)
    gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    destroyFbo(gl, fbo)
    const cnv = document.createElement('canvas')
    cnv.width = tw
    cnv.height = th
    const ctx = cnv.getContext('2d')!
    ctx.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), tw, th), 0, 0)
    return cnv.toDataURL('image/jpeg', 0.85)
  }

  // Full pipeline at export resolution. Swaps in the full-res source, renders,
  // reads back, then the caller should re-setSource the proxy.
  exportPixels(full: SourceImage, state: EditState): { data: Uint8Array; width: number; height: number } {
    this.setSource(full)
    const { outW, outH } = this.cropMatrix(state)
    const gl = this.gl
    const composite = this.runGraph(state, true)
    const fbo = createFbo(gl, outW, outH, gl.RGBA8)
    this.runFinal(state, composite, fbo, outW, outH, false, true)
    const px = new Uint8Array(outW * outH * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fbo)
    gl.readPixels(0, 0, outW, outH, gl.RGBA, gl.UNSIGNED_BYTE, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    destroyFbo(gl, fbo)
    return { data: px, width: outW, height: outH }
  }

  // Bake the color transform (WB, exposure, tone, contrast, curves, HSL,
  // vib/sat, grading — NO spatial ops) into a .cube 3D LUT.
  bakeCube(state: EditState, size = 33, title = 'graderoom grade'): string {
    const gl = this.gl
    const n = size
    // lattice as an n*n x n strip: x = r + b*n, y = g
    const w = n * n
    const h = n
    const latticeData = new Float32Array(w * h * 4)
    for (let b = 0; b < n; b++) {
      for (let g = 0; g < n; g++) {
        for (let r = 0; r < n; r++) {
          const x = b * n + r
          const y = g
          const i = (y * w + x) * 4
          latticeData[i] = r / (n - 1)
          latticeData[i + 1] = g / (n - 1)
          latticeData[i + 2] = b / (n - 1)
          latticeData[i + 3] = 1
        }
      }
    }
    const latticeTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, latticeTex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.HALF_FLOAT, toHalf(latticeData))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

    const linFbo = createFbo(gl, w, h, gl.RGBA16F)
    const toneFbo = createFbo(gl, w, h, gl.RGBA16F)
    const outFbo = createFbo(gl, w, h, gl.RGBA16F)

    // linearize lattice (lattice values are sRGB-encoded input space)
    let p = this.progs.linearize
    this.use(p)
    this.bindTex(p, 'uTex', latticeTex, 0)
    this.drawTo(linFbo, w, h)

    // tone stage
    p = this.progs.color
    this.use(p)
    gl.uniform1i(this.loc(p, 'uStage'), 0)
    this.setColorUniforms(p, state.adj, false)
    this.setMaskUniforms(p, null, w, h)
    this.bindTex(p, 'uTex', linFbo.tex, 0)
    this.drawTo(toneFbo, w, h)

    // color stage (uSpatialOn=0 excludes texture/clarity; dehaze keeps its
    // global veil component so the LUT matches the look as closely as a LUT can)
    this.use(p)
    gl.uniform1i(this.loc(p, 'uStage'), 1)
    this.setColorUniforms(p, state.adj, false)
    this.setMaskUniforms(p, null, w, h)
    this.uploadCurve(state.adj)
    this.bindTex(p, 'uTex', toneFbo.tex, 0)
    this.bindTex(p, 'uBlurSmall', this.dummyMask, 1)
    this.bindTex(p, 'uBlurLarge', this.dummyMask, 2)
    this.bindTex(p, 'uCurveLut', this.curveTex, 3)
    this.drawTo(outFbo, w, h)

    const px = new Float32Array(w * h * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, px)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    gl.deleteTexture(latticeTex)
    destroyFbo(gl, linFbo)
    destroyFbo(gl, toneFbo)
    destroyFbo(gl, outFbo)

    let out = `TITLE "${title}"\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\nLUT_3D_SIZE ${n}\n`
    const lines: string[] = []
    // .cube ordering: r fastest, then g, then b
    for (let b = 0; b < n; b++) {
      for (let g = 0; g < n; g++) {
        for (let r = 0; r < n; r++) {
          const x = b * n + r
          const y = g
          const i = (y * w + x) * 4
          lines.push(
            `${Math.max(0, Math.min(1, px[i])).toFixed(6)} ${Math.max(0, Math.min(1, px[i + 1])).toFixed(6)} ${Math.max(0, Math.min(1, px[i + 2])).toFixed(6)}`
          )
        }
      }
    }
    return out + lines.join('\n') + '\n'
  }

  resizeCanvas(w: number, h: number): void {
    this.canvas.width = Math.max(1, w)
    this.canvas.height = Math.max(1, h)
  }
}
