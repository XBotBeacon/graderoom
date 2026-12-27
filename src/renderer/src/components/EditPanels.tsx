import React, { useState } from 'react'
import { useStore } from '../state/store'
import { Adjustments, HSL_BAND_NAMES, CurvePoint, defaultCrop, IDENTITY_CURVE } from '../state/types'
import { Slider, Section } from './Slider'
import { CurveEditor } from './CurveEditor'

function useAdj(): {
  adj: Adjustments
  set: (patch: Partial<Adjustments>) => void
  commit: () => void
} {
  const adj = useStore((s) => s.edit.adj)
  const setAdj = useStore((s) => s.setAdj)
  const commitHistory = useStore((s) => s.commitHistory)
  return { adj, set: (patch) => setAdj(patch), commit: () => commitHistory() }
}

function WhiteBalancePanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  const wbPickerActive = useStore((s) => s.wbPickerActive)
  const setWbPicker = useStore((s) => s.setWbPicker)
  return (
    <Section
      title="White balance"
      right={
        <button
          className={'icon-btn' + (wbPickerActive ? ' active' : '')}
          title="Neutral eyedropper — click a gray/white area in the photo"
          onClick={() => setWbPicker(!wbPickerActive)}
        >
          💧
        </button>
      }
    >
      <Slider label="Temp" value={adj.temp} min={-100} max={100} onChange={(v) => set({ temp: v })} onCommit={commit} />
      <Slider label="Tint" value={adj.tint} min={-100} max={100} onChange={(v) => set({ tint: v })} onCommit={commit} />
    </Section>
  )
}

function TonePanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  return (
    <Section title="Tone">
      <Slider label="Exposure" value={adj.exposure} min={-5} max={5} step={0.05} onChange={(v) => set({ exposure: v })} onCommit={commit} />
      <Slider label="Contrast" value={adj.contrast} min={-100} max={100} onChange={(v) => set({ contrast: v })} onCommit={commit} />
      <Slider label="Highlights" value={adj.highlights} min={-100} max={100} onChange={(v) => set({ highlights: v })} onCommit={commit} />
      <Slider label="Shadows" value={adj.shadows} min={-100} max={100} onChange={(v) => set({ shadows: v })} onCommit={commit} />
      <Slider label="Whites" value={adj.whites} min={-100} max={100} onChange={(v) => set({ whites: v })} onCommit={commit} />
      <Slider label="Blacks" value={adj.blacks} min={-100} max={100} onChange={(v) => set({ blacks: v })} onCommit={commit} />
    </Section>
  )
}

function PresencePanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  return (
    <Section title="Presence">
      <Slider label="Texture" value={adj.texture} min={-100} max={100} onChange={(v) => set({ texture: v })} onCommit={commit} />
      <Slider label="Clarity" value={adj.clarity} min={-100} max={100} onChange={(v) => set({ clarity: v })} onCommit={commit} />
      <Slider label="Dehaze" value={adj.dehaze} min={-100} max={100} onChange={(v) => set({ dehaze: v })} onCommit={commit} />
      <Slider label="Vibrance" value={adj.vibrance} min={-100} max={100} onChange={(v) => set({ vibrance: v })} onCommit={commit} />
      <Slider label="Saturation" value={adj.saturation} min={-100} max={100} onChange={(v) => set({ saturation: v })} onCommit={commit} />
    </Section>
  )
}

const CURVE_CHANNELS = [
  { key: 'curveMaster', label: 'RGB', color: '#e8e8e8' },
  { key: 'curveR', label: 'R', color: '#e06a6a' },
  { key: 'curveG', label: 'G', color: '#6ad06a' },
  { key: 'curveB', label: 'B', color: '#6a8ae0' }
] as const

function CurvePanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  const [channel, setChannel] = useState<(typeof CURVE_CHANNELS)[number]['key']>('curveMaster')
  const [mode, setMode] = useState<'points' | 'parametric'>('points')
  const ch = CURVE_CHANNELS.find((c) => c.key === channel)!
  return (
    <Section title="Tone curve" defaultOpen={false}>
      <div className="curve-tabs">
        <button className={mode === 'points' ? 'active' : ''} onClick={() => setMode('points')}>Point</button>
        <button className={mode === 'parametric' ? 'active' : ''} onClick={() => setMode('parametric')}>Parametric</button>
        {mode === 'points' && (
          <>
            <span style={{ flex: 1 }} />
            {CURVE_CHANNELS.map((c) => (
              <button key={c.key} className={channel === c.key ? 'active' : ''} style={{ color: channel === c.key ? '#fff' : c.color }} onClick={() => setChannel(c.key)}>
                {c.label}
              </button>
            ))}
          </>
        )}
      </div>
      {mode === 'points' ? (
        <>
          <CurveEditor
            points={adj[channel] as CurvePoint[]}
            color={ch.color}
            onChange={(points) => set({ [channel]: points } as Partial<Adjustments>)}
            onCommit={commit}
          />
          <button
            className="icon-btn"
            style={{ marginTop: 6 }}
            onClick={() => {
              set({ [channel]: IDENTITY_CURVE.map((p) => ({ ...p })) } as Partial<Adjustments>)
              commit()
            }}
          >
            Reset channel
          </button>
        </>
      ) : (
        <>
          <Slider label="Highlights" value={adj.paramHighlights} min={-100} max={100} onChange={(v) => set({ paramHighlights: v })} onCommit={commit} />
          <Slider label="Lights" value={adj.paramLights} min={-100} max={100} onChange={(v) => set({ paramLights: v })} onCommit={commit} />
          <Slider label="Darks" value={adj.paramDarks} min={-100} max={100} onChange={(v) => set({ paramDarks: v })} onCommit={commit} />
          <Slider label="Shadows" value={adj.paramShadows} min={-100} max={100} onChange={(v) => set({ paramShadows: v })} onCommit={commit} />
        </>
      )}
    </Section>
  )
}

const BAND_COLORS = ['#e05555', '#e08a3c', '#e0cf3c', '#5fc95f', '#3ccfcf', '#4a7de0', '#9a5fe0', '#e05fb8']

function HslPanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  const [band, setBand] = useState(0)
  const b = adj.hsl[band]
  function update(field: 'h' | 's' | 'l', v: number): void {
    const hsl = adj.hsl.map((x, i) => (i === band ? { ...x, [field]: v } : x))
    set({ hsl })
  }
  const isBw = adj.saturation <= -100
  return (
    <Section title="Color mixer" defaultOpen={false}>
      <div style={{ display: 'flex', gap: 3, marginBottom: 8, flexWrap: 'wrap' }}>
        {HSL_BAND_NAMES.map((name, i) => (
          <button
            key={name}
            title={name}
            onClick={() => setBand(i)}
            style={{
              width: 26,
              height: 20,
              padding: 0,
              background: BAND_COLORS[i],
              border: band === i ? '2px solid #fff' : '2px solid transparent',
              borderRadius: 4
            }}
          />
        ))}
      </div>
      <div className="small" style={{ marginBottom: 4 }}>
        {HSL_BAND_NAMES[band]}
        {isBw && ' — B&W mix: Luminance controls the gray rendering'}
      </div>
      <Slider label="Hue" value={b.h} min={-100} max={100} onChange={(v) => update('h', v)} onCommit={commit} />
      <Slider label="Saturation" value={b.s} min={-100} max={100} onChange={(v) => update('s', v)} onCommit={commit} />
      <Slider label="Luminance" value={b.l} min={-100} max={100} onChange={(v) => update('l', v)} onCommit={commit} />
    </Section>
  )
}

function GradeZoneControls({ zone, title }: { zone: 'gradeShadows' | 'gradeMidtones' | 'gradeHighlights'; title: string }): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  const z = adj[zone]
  const hueColor = `hsl(${z.h}, 70%, 55%)`
  return (
    <div style={{ marginBottom: 8 }}>
      <div className="small" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 10, height: 10, borderRadius: 5, background: z.s > 0 ? hueColor : '#444', display: 'inline-block' }} />
        {title}
      </div>
      <Slider label="Hue" value={z.h} min={0} max={360} onChange={(v) => set({ [zone]: { ...z, h: v } } as never)} onCommit={commit} />
      <Slider label="Saturation" value={z.s} min={0} max={100} onChange={(v) => set({ [zone]: { ...z, s: v } } as never)} onCommit={commit} />
      <Slider label="Luminance" value={z.l} min={-100} max={100} onChange={(v) => set({ [zone]: { ...z, l: v } } as never)} onCommit={commit} />
    </div>
  )
}

function GradingPanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  return (
    <Section title="Color grading" defaultOpen={false}>
      <GradeZoneControls zone="gradeShadows" title="Shadows" />
      <GradeZoneControls zone="gradeMidtones" title="Midtones" />
      <GradeZoneControls zone="gradeHighlights" title="Highlights" />
      <Slider label="Blending" value={adj.gradeBlending} min={0} max={100} defaultValue={50} onChange={(v) => set({ gradeBlending: v })} onCommit={commit} />
      <Slider label="Balance" value={adj.gradeBalance} min={-100} max={100} onChange={(v) => set({ gradeBalance: v })} onCommit={commit} />
    </Section>
  )
}

function DetailPanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  return (
    <Section title="Detail" defaultOpen={false}>
      <h4 className="group-title">Sharpening</h4>
      <Slider label="Amount" value={adj.sharpenAmount} min={0} max={100} defaultValue={25} onChange={(v) => set({ sharpenAmount: v })} onCommit={commit} />
      <Slider label="Radius" value={adj.sharpenRadius} min={0.5} max={3} step={0.1} defaultValue={1} onChange={(v) => set({ sharpenRadius: v })} onCommit={commit} />
      <Slider label="Detail" value={adj.sharpenDetail} min={0} max={100} defaultValue={25} onChange={(v) => set({ sharpenDetail: v })} onCommit={commit} />
      <Slider label="Masking" value={adj.sharpenMasking} min={0} max={100} onChange={(v) => set({ sharpenMasking: v })} onCommit={commit} />
      <h4 className="group-title">Noise reduction</h4>
      <Slider label="Luminance" value={adj.nrLuma} min={0} max={100} onChange={(v) => set({ nrLuma: v })} onCommit={commit} />
      <Slider label="Color" value={adj.nrColor} min={0} max={100} defaultValue={25} onChange={(v) => set({ nrColor: v })} onCommit={commit} />
    </Section>
  )
}

function EffectsPanel(): React.JSX.Element {
  const { adj, set, commit } = useAdj()
  return (
    <Section title="Effects" defaultOpen={false}>
      <h4 className="group-title">Vignette (post-crop)</h4>
      <Slider label="Amount" value={adj.vignetteAmount} min={-100} max={100} onChange={(v) => set({ vignetteAmount: v })} onCommit={commit} />
      <Slider label="Midpoint" value={adj.vignetteMidpoint} min={0} max={100} defaultValue={50} onChange={(v) => set({ vignetteMidpoint: v })} onCommit={commit} />
      <Slider label="Feather" value={adj.vignetteFeather} min={0} max={100} defaultValue={50} onChange={(v) => set({ vignetteFeather: v })} onCommit={commit} />
      <Slider label="Roundness" value={adj.vignetteRoundness} min={-100} max={100} onChange={(v) => set({ vignetteRoundness: v })} onCommit={commit} />
      <h4 className="group-title">Film grain</h4>
      <Slider label="Amount" value={adj.grainAmount} min={0} max={100} onChange={(v) => set({ grainAmount: v })} onCommit={commit} />
      <Slider label="Size" value={adj.grainSize} min={0} max={100} defaultValue={25} onChange={(v) => set({ grainSize: v })} onCommit={commit} />
      <Slider label="Roughness" value={adj.grainRoughness} min={0} max={100} defaultValue={50} onChange={(v) => set({ grainRoughness: v })} onCommit={commit} />
    </Section>
  )
}

const ASPECTS: { label: string; value: string | null; ratio: number | null }[] = [
  { label: 'Free', value: null, ratio: null },
  { label: 'Original', value: 'original', ratio: -1 },
  { label: '1:1', value: '1:1', ratio: 1 },
  { label: '4:5', value: '4:5', ratio: 4 / 5 },
  { label: '5:4', value: '5:4', ratio: 5 / 4 },
  { label: '16:9', value: '16:9', ratio: 16 / 9 },
  { label: '3:2', value: '3:2', ratio: 3 / 2 },
  { label: '2:3', value: '2:3', ratio: 2 / 3 }
]

function GeometryPanel(): React.JSX.Element {
  const crop = useStore((s) => s.edit.crop)
  const setCrop = useStore((s) => s.setCrop)
  const commitHistory = useStore((s) => s.commitHistory)

  function applyAspect(value: string | null, ratio: number | null): void {
    if (ratio === null) {
      setCrop({ ...crop, aspect: null }, true)
      return
    }
    // center-crop to the chosen aspect within the oriented image
    const src = (window as unknown as { __grSourceSize?: { w: number; h: number } }).__grSourceSize
    const iw = src?.w || 3
    const ih = src?.h || 2
    const oriented = crop.rotate90 % 2 === 1 ? ih / iw : iw / ih
    const r = ratio === -1 ? oriented : ratio
    let w = 1
    let h = 1
    if (r > oriented) h = oriented / r
    else w = r / oriented
    setCrop({ ...crop, aspect: value, x: (1 - w) / 2, y: (1 - h) / 2, w, h }, true)
  }

  return (
    <Section title="Crop & geometry" defaultOpen={false}>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
        {ASPECTS.map((a) => (
          <button key={a.label} className={'icon-btn' + (crop.aspect === a.value ? ' active' : '')} onClick={() => applyAspect(a.value, a.ratio)}>
            {a.label}
          </button>
        ))}
      </div>
      <div className="small" style={{ marginBottom: 6 }}>Drag the photo to reposition the crop.</div>
      <Slider label="Straighten" value={crop.angle} min={-45} max={45} step={0.1} onChange={(v) => setCrop({ ...crop, angle: v })} onCommit={commitHistory} />
      <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
        <button className="icon-btn" onClick={() => setCrop({ ...crop, rotate90: (((crop.rotate90 + 1) % 4) as 0 | 1 | 2 | 3) }, true)}>⟳ 90°</button>
        <button className={'icon-btn' + (crop.flipH ? ' active' : '')} onClick={() => setCrop({ ...crop, flipH: !crop.flipH }, true)}>Flip H</button>
        <button className={'icon-btn' + (crop.flipV ? ' active' : '')} onClick={() => setCrop({ ...crop, flipV: !crop.flipV }, true)}>Flip V</button>
        <button className="icon-btn" onClick={() => setCrop(defaultCrop(), true)}>Reset</button>
      </div>
    </Section>
  )
}

export function EditPanels(): React.JSX.Element {
  return (
    <div>
      <WhiteBalancePanel />
      <TonePanel />
      <PresencePanel />
      <CurvePanel />
      <HslPanel />
      <GradingPanel />
      <DetailPanel />
      <EffectsPanel />
      <GeometryPanel />
    </div>
  )
}
