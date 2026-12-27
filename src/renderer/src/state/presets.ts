// Built-in automotive presets (Appendix A). Values are Lightroom-scale
// starting recipes, tuned visually on a gray-car reference. A preset stores a
// partial Adjustments patch; strength blends numeric values (and curve point
// y-offsets) between the pre-apply state and the preset target.
import { Adjustments, CurvePoint, defaultAdjustments } from './types'

export interface Preset {
  id: string
  name: string
  group: string
  builtin: boolean
  patch: Partial<Adjustments>
}

function hsl(
  bands: Partial<Record<'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta', { h?: number; s?: number; l?: number }>>
): Adjustments['hsl'] {
  const order = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const
  return order.map((name) => {
    const b = bands[name] || {}
    return { h: b.h ?? 0, s: b.s ?? 0, l: b.l ?? 0 }
  })
}

const gentleS: CurvePoint[] = [
  { x: 0, y: 0.06 },
  { x: 0.25, y: 0.235 },
  { x: 0.5, y: 0.5 },
  { x: 0.75, y: 0.775 },
  { x: 1, y: 1 }
]

const matteCurve: CurvePoint[] = [
  { x: 0, y: 0.12 },
  { x: 0.3, y: 0.33 },
  { x: 0.72, y: 0.73 },
  { x: 1, y: 0.965 }
]

export const BUILTIN_PRESETS: Preset[] = [
  {
    id: 'brooklyn-concrete',
    name: 'Brooklyn Concrete',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: -8,
      tint: 3,
      exposure: -0.1,
      contrast: 15,
      highlights: -30,
      shadows: 20,
      whites: 8,
      blacks: -18,
      texture: 12,
      clarity: 8,
      dehaze: 6,
      vibrance: 8,
      saturation: -6,
      curveMaster: gentleS,
      hsl: hsl({
        blue: { s: 6, l: -10 },
        aqua: { h: -5 },
        orange: { s: -8 },
        red: { l: -5 }
      }),
      gradeShadows: { h: 210, s: 15, l: 0 },
      gradeMidtones: { h: 200, s: 5, l: 0 },
      gradeHighlights: { h: 45, s: 8, l: 0 },
      gradeBalance: -10,
      vignetteAmount: -12,
      grainAmount: 8
    }
  },
  {
    id: 'golden-hour-chrome',
    name: 'Golden Hour Chrome',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: 12,
      tint: 4,
      exposure: 0.1,
      contrast: 12,
      highlights: -25,
      shadows: 25,
      whites: 10,
      blacks: -12,
      texture: 8,
      clarity: 5,
      dehaze: 4,
      vibrance: 14,
      saturation: 0,
      hsl: hsl({
        orange: { s: 10, l: 5 },
        yellow: { l: 8 },
        blue: { s: 8, l: -8 },
        aqua: { s: 6 }
      }),
      gradeShadows: { h: 195, s: 18, l: 0 },
      gradeMidtones: { h: 35, s: 6, l: 0 },
      gradeHighlights: { h: 40, s: 15, l: 0 },
      gradeBalance: 5,
      vignetteAmount: -10,
      grainAmount: 6
    }
  },
  {
    id: 'blue-hour-moody',
    name: 'Blue Hour Moody',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: -14,
      tint: 6,
      exposure: -0.15,
      contrast: 18,
      highlights: -20,
      shadows: 15,
      whites: 0,
      blacks: -25,
      texture: 10,
      clarity: 10,
      dehaze: 8,
      vibrance: 6,
      saturation: -8,
      hsl: hsl({
        blue: { s: 12, l: -12 },
        aqua: { s: 8 },
        purple: { s: 6 },
        orange: { s: -12 },
        red: { l: -8 }
      }),
      gradeShadows: { h: 220, s: 22, l: 0 },
      gradeMidtones: { h: 210, s: 8, l: 0 },
      gradeHighlights: { h: 50, s: 6, l: 0 },
      gradeBalance: -15,
      vignetteAmount: -15,
      grainAmount: 10
    }
  },
  {
    id: 'neon-nights',
    name: 'Neon Nights',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: -6,
      tint: -8,
      exposure: 0,
      contrast: 20,
      highlights: -15,
      shadows: 10,
      whites: 5,
      blacks: -30,
      texture: 6,
      clarity: 12,
      dehaze: 6,
      vibrance: 18,
      saturation: 4,
      hsl: hsl({
        blue: { s: 14 },
        aqua: { s: 14 },
        magenta: { s: 12 },
        purple: { s: 12 },
        orange: { l: 6 }
      }),
      gradeShadows: { h: 260, s: 20, l: 0 },
      gradeHighlights: { h: 190, s: 15, l: 0 },
      gradeBalance: -5,
      vignetteAmount: -18,
      grainAmount: 12
    }
  },
  {
    id: 'clean-commercial',
    name: 'Clean Commercial',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: 0,
      tint: 0,
      exposure: 0.05,
      contrast: 10,
      highlights: -15,
      shadows: 10,
      whites: 12,
      blacks: -8,
      texture: 10,
      clarity: 6,
      dehaze: 4,
      vibrance: 10,
      saturation: 0,
      hsl: hsl({ blue: { l: -6 } }),
      gradeShadows: { h: 220, s: 5, l: 0 },
      gradeHighlights: { h: 45, s: 4, l: 0 },
      gradeBalance: 0,
      vignetteAmount: -6,
      grainAmount: 0
    }
  },
  {
    id: 'matte-editorial',
    name: 'Matte Editorial',
    group: 'Automotive',
    builtin: true,
    patch: {
      temp: 4,
      tint: 2,
      exposure: 0,
      contrast: -6,
      highlights: -20,
      shadows: 18,
      whites: -6,
      blacks: 12,
      curveMaster: matteCurve,
      texture: 6,
      clarity: -4,
      dehaze: 0,
      vibrance: 4,
      saturation: -12,
      hsl: hsl({
        orange: { s: -8 },
        green: { s: -10 },
        blue: { s: -6 }
      }),
      gradeShadows: { h: 180, s: 10, l: 0 },
      gradeHighlights: { h: 50, s: 8, l: 0 },
      gradeBalance: 0,
      vignetteAmount: -8,
      grainAmount: 16
    }
  },
  {
    id: 'mono-street',
    name: 'Mono Street',
    group: 'Automotive',
    builtin: true,
    patch: {
      saturation: -100,
      contrast: 25,
      highlights: -20,
      shadows: 15,
      whites: 10,
      blacks: -20,
      texture: 14,
      clarity: 14,
      // With saturation at -100, HSL luminance acts as the B&W mix:
      // darken sky (blue), keep red/orange panels bright.
      hsl: hsl({
        blue: { l: -20 },
        aqua: { l: -10 },
        red: { l: 6 },
        orange: { l: 8 }
      }),
      vignetteAmount: -14,
      grainAmount: 12
    }
  }
]

// Apply `patch` over `base` at `strength` (0..1). Numbers lerp; curves lerp
// their deviation from identity; HSL/grade objects lerp field-wise.
export function applyPresetWithStrength(
  base: Adjustments,
  patch: Partial<Adjustments>,
  strength: number
): Adjustments {
  const s = Math.max(0, Math.min(1, strength))
  const out: Adjustments = JSON.parse(JSON.stringify(base))
  const defaults = defaultAdjustments()

  for (const key of Object.keys(patch) as (keyof Adjustments)[]) {
    const target = patch[key]
    if (target === undefined) continue
    const cur = base[key]
    if (typeof target === 'number' && typeof cur === 'number') {
      ;(out[key] as number) = cur + (target - cur) * s
    } else if (key === 'hsl') {
      const t = target as Adjustments['hsl']
      const c = base.hsl
      out.hsl = t.map((band, i) => ({
        h: c[i].h + (band.h - c[i].h) * s,
        s: c[i].s + (band.s - c[i].s) * s,
        l: c[i].l + (band.l - c[i].l) * s
      }))
    } else if (key === 'gradeShadows' || key === 'gradeMidtones' || key === 'gradeHighlights') {
      const t = target as Adjustments['gradeShadows']
      const c = base[key]
      // hue snaps to target (blending hues across the wheel looks wrong);
      // saturation/luminance scale with strength
      out[key] = { h: t.h, s: c.s + (t.s - c.s) * s, l: c.l + (t.l - c.l) * s }
    } else if (key.startsWith('curve')) {
      // Blend curve toward target by scaling point deviation from identity
      const t = target as Adjustments['curveMaster']
      out[key as 'curveMaster'] = t.map((p) => ({ x: p.x, y: p.x + (p.y - p.x) * s }))
    } else {
      ;(out[key] as unknown) = JSON.parse(JSON.stringify(target))
    }
  }
  // keep defaults sane for anything a preset intentionally resets
  void defaults
  return out
}
