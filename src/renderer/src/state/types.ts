// The non-destructive edit model. All slider ranges follow Lightroom
// conventions: -100..+100 unless noted. Exposure is EV (-5..+5).

export interface CurvePoint {
  x: number // 0..1
  y: number // 0..1
}

export interface HslBand {
  h: number // hue shift -100..100
  s: number // saturation -100..100
  l: number // luminance -100..100
}

export interface GradeZone {
  h: number // hue 0..360
  s: number // saturation 0..100
  l: number // luminance -100..100
}

export const HSL_BAND_NAMES = [
  'Red',
  'Orange',
  'Yellow',
  'Green',
  'Aqua',
  'Blue',
  'Purple',
  'Magenta'
] as const

export interface Adjustments {
  temp: number
  tint: number
  exposure: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  texture: number
  clarity: number
  dehaze: number
  vibrance: number
  saturation: number
  curveMaster: CurvePoint[]
  curveR: CurvePoint[]
  curveG: CurvePoint[]
  curveB: CurvePoint[]
  paramHighlights: number
  paramLights: number
  paramDarks: number
  paramShadows: number
  hsl: HslBand[] // 8 bands, order matches HSL_BAND_NAMES
  gradeShadows: GradeZone
  gradeMidtones: GradeZone
  gradeHighlights: GradeZone
  gradeBlending: number // 0..100
  gradeBalance: number // -100..100
  sharpenAmount: number // 0..100
  sharpenRadius: number // 0.5..3
  sharpenDetail: number // 0..100
  sharpenMasking: number // 0..100
  nrLuma: number // 0..100
  nrColor: number // 0..100
  vignetteAmount: number // -100..100
  vignetteMidpoint: number // 0..100
  vignetteFeather: number // 0..100
  vignetteRoundness: number // -100..100
  grainAmount: number // 0..100
  grainSize: number // 0..100
  grainRoughness: number // 0..100
}

// Local adjustments carried by each mask (the LR local-adjustment set).
export interface MaskAdjustments {
  temp: number
  tint: number
  exposure: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  texture: number
  clarity: number
  dehaze: number
  vibrance: number
  saturation: number
}

export type MaskType = 'radial' | 'linear' | 'ai'

export interface MaskParams {
  // radial (normalized to image dims)
  cx: number
  cy: number
  rx: number
  ry: number
  angle: number // degrees
  feather: number // 0..100
  // linear gradient: full effect at (x0,y0) fading to none at (x1,y1)
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Mask {
  id: string
  name: string
  type: MaskType
  invert: boolean
  enabled: boolean
  params: MaskParams
  adjust: MaskAdjustments
}

export interface CropState {
  x: number // normalized crop rect within the (rotated) image
  y: number
  w: number
  h: number
  angle: number // straighten -45..45 degrees
  rotate90: 0 | 1 | 2 | 3
  flipH: boolean
  flipV: boolean
  aspect: string | null
}

export interface EditState {
  adj: Adjustments
  masks: Mask[]
  crop: CropState
}

export const IDENTITY_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 }
]

export function defaultAdjustments(): Adjustments {
  return {
    temp: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    texture: 0,
    clarity: 0,
    dehaze: 0,
    vibrance: 0,
    saturation: 0,
    curveMaster: IDENTITY_CURVE.map((p) => ({ ...p })),
    curveR: IDENTITY_CURVE.map((p) => ({ ...p })),
    curveG: IDENTITY_CURVE.map((p) => ({ ...p })),
    curveB: IDENTITY_CURVE.map((p) => ({ ...p })),
    paramHighlights: 0,
    paramLights: 0,
    paramDarks: 0,
    paramShadows: 0,
    hsl: Array.from({ length: 8 }, () => ({ h: 0, s: 0, l: 0 })),
    gradeShadows: { h: 0, s: 0, l: 0 },
    gradeMidtones: { h: 0, s: 0, l: 0 },
    gradeHighlights: { h: 0, s: 0, l: 0 },
    gradeBlending: 50,
    gradeBalance: 0,
    sharpenAmount: 25,
    sharpenRadius: 1,
    sharpenDetail: 25,
    sharpenMasking: 0,
    nrLuma: 0,
    nrColor: 25,
    vignetteAmount: 0,
    vignetteMidpoint: 50,
    vignetteFeather: 50,
    vignetteRoundness: 0,
    grainAmount: 0,
    grainSize: 25,
    grainRoughness: 50
  }
}

export function defaultMaskAdjustments(): MaskAdjustments {
  return {
    temp: 0,
    tint: 0,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    texture: 0,
    clarity: 0,
    dehaze: 0,
    vibrance: 0,
    saturation: 0
  }
}

export function defaultCrop(): CropState {
  return { x: 0, y: 0, w: 1, h: 1, angle: 0, rotate90: 0, flipH: false, flipV: false, aspect: null }
}

export function defaultEditState(): EditState {
  return { adj: defaultAdjustments(), masks: [], crop: defaultCrop() }
}

// Sections used by copy/paste/sync and by preset definitions.
export const SECTION_KEYS: Record<string, (keyof Adjustments)[]> = {
  'White balance': ['temp', 'tint'],
  Tone: ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'],
  Presence: ['texture', 'clarity', 'dehaze', 'vibrance', 'saturation'],
  Curve: ['curveMaster', 'curveR', 'curveG', 'curveB', 'paramHighlights', 'paramLights', 'paramDarks', 'paramShadows'],
  'Color mixer': ['hsl'],
  'Color grading': ['gradeShadows', 'gradeMidtones', 'gradeHighlights', 'gradeBlending', 'gradeBalance'],
  Detail: ['sharpenAmount', 'sharpenRadius', 'sharpenDetail', 'sharpenMasking', 'nrLuma', 'nrColor'],
  Effects: ['vignetteAmount', 'vignetteMidpoint', 'vignetteFeather', 'vignetteRoundness', 'grainAmount', 'grainSize', 'grainRoughness']
}

export function cloneEditState(s: EditState): EditState {
  return JSON.parse(JSON.stringify(s))
}
