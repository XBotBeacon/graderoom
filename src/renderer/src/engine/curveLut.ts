// Bake tone-curve control points (plus the parametric region sliders) into
// 256-entry LUTs sampled by the color shader.
import { CurvePoint } from '../state/types'

// Monotone cubic Hermite (Fritsch–Carlson) — no overshoot between points,
// which is exactly what you want for a tone curve.
export function evalCurve(points: CurvePoint[], xs: Float32Array): Float32Array {
  const pts = [...points].sort((a, b) => a.x - b.x)
  const n = pts.length
  const out = new Float32Array(xs.length)
  if (n === 0) {
    out.set(xs)
    return out
  }
  if (n === 1) {
    out.fill(pts[0].y)
    return out
  }
  const dx: number[] = []
  const dy: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(Math.max(1e-6, pts[i + 1].x - pts[i].x))
    dy.push(pts[i + 1].y - pts[i].y)
    m.push(dy[i] / dx[i])
  }
  const t: number[] = [m[0]]
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) t.push(0)
    else t.push((m[i - 1] + m[i]) / 2)
  }
  t.push(m[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0
      t[i + 1] = 0
    } else {
      const a = t[i] / m[i]
      const b = t[i + 1] / m[i]
      const s = a * a + b * b
      if (s > 9) {
        const tau = 3 / Math.sqrt(s)
        t[i] = tau * a * m[i]
        t[i + 1] = tau * b * m[i]
      }
    }
  }
  for (let k = 0; k < xs.length; k++) {
    const x = xs[k]
    if (x <= pts[0].x) {
      out[k] = pts[0].y
      continue
    }
    if (x >= pts[n - 1].x) {
      out[k] = pts[n - 1].y
      continue
    }
    let i = 0
    while (i < n - 2 && x > pts[i + 1].x) i++
    const h = dx[i]
    const s = (x - pts[i].x) / h
    const s2 = s * s
    const s3 = s2 * s
    const h00 = 2 * s3 - 3 * s2 + 1
    const h10 = s3 - 2 * s2 + s
    const h01 = -2 * s3 + 3 * s2
    const h11 = s3 - s2
    out[k] = h00 * pts[i].y + h10 * h * t[i] + h01 * pts[i + 1].y + h11 * h * t[i + 1]
  }
  return out
}

// Parametric region offsets applied on top of the point curve.
function parametricOffset(x: number, hi: number, li: number, da: number, sh: number): number {
  const w = (c: number, width: number): number => {
    const d = Math.abs(x - c) / width
    return Math.max(0, 1 - d * d) // smooth bump
  }
  return (
    (sh / 100) * 0.18 * w(0.125, 0.3) +
    (da / 100) * 0.18 * w(0.375, 0.35) +
    (li / 100) * 0.18 * w(0.625, 0.35) +
    (hi / 100) * 0.18 * w(0.875, 0.3)
  )
}

export interface CurveLutInput {
  master: CurvePoint[]
  r: CurvePoint[]
  g: CurvePoint[]
  b: CurvePoint[]
  paramHighlights: number
  paramLights: number
  paramDarks: number
  paramShadows: number
}

// Returns 256 RGBA texels: rgb = per-channel curves, a = master curve.
export function bakeCurveLut(c: CurveLutInput): Float32Array {
  const xs = new Float32Array(256)
  for (let i = 0; i < 256; i++) xs[i] = i / 255
  const master = evalCurve(c.master, xs)
  const r = evalCurve(c.r, xs)
  const g = evalCurve(c.g, xs)
  const b = evalCurve(c.b, xs)
  const out = new Float32Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const p = parametricOffset(xs[i], c.paramHighlights, c.paramLights, c.paramDarks, c.paramShadows)
    out[i * 4 + 0] = Math.min(1, Math.max(0, r[i]))
    out[i * 4 + 1] = Math.min(1, Math.max(0, g[i]))
    out[i * 4 + 2] = Math.min(1, Math.max(0, b[i]))
    out[i * 4 + 3] = Math.min(1, Math.max(0, master[i] + p))
  }
  return out
}
