import React from 'react'
import { useStore } from '../state/store'
import { Slider } from './Slider'
import { MaskAdjustments } from '../state/types'
import { engine } from '../engineHost'
import { bridge } from '../bridge'

const LOCAL_SLIDERS: { key: keyof MaskAdjustments; label: string; min: number; max: number; step?: number }[] = [
  { key: 'temp', label: 'Temp', min: -100, max: 100 },
  { key: 'tint', label: 'Tint', min: -100, max: 100 },
  { key: 'exposure', label: 'Exposure', min: -4, max: 4, step: 0.05 },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
  { key: 'whites', label: 'Whites', min: -100, max: 100 },
  { key: 'blacks', label: 'Blacks', min: -100, max: 100 },
  { key: 'texture', label: 'Texture', min: -100, max: 100 },
  { key: 'clarity', label: 'Clarity', min: -100, max: 100 },
  { key: 'dehaze', label: 'Dehaze', min: -100, max: 100 },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100 },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100 }
]

export function MasksPanel(): React.JSX.Element {
  const masks = useStore((s) => s.edit.masks)
  const activeMaskId = useStore((s) => s.activeMaskId)
  const addMask = useStore((s) => s.addMask)
  const updateMask = useStore((s) => s.updateMask)
  const removeMask = useStore((s) => s.removeMask)
  const setActiveMask = useStore((s) => s.setActiveMask)
  const commitHistory = useStore((s) => s.commitHistory)
  const currentPath = useStore((s) => s.currentPath)
  const setStatus = useStore((s) => s.setStatus)
  const setBusy = useStore((s) => s.setBusy)
  const busy = useStore((s) => s.busy)

  const active = masks.find((m) => m.id === activeMaskId)

  async function addAiMask(): Promise<void> {
    if (!currentPath) return
    setBusy(true)
    setStatus('AI: detecting subject…')
    try {
      const res = await bridge.aiSubjectMask(currentPath)
      const mask = addMask('ai')
      // decode the grayscale PNG into raw bytes for the GPU
      const blob = new Blob([res.png], { type: 'image/png' })
      const bmp = await createImageBitmap(blob)
      const cnv = document.createElement('canvas')
      cnv.width = bmp.width
      cnv.height = bmp.height
      const ctx = cnv.getContext('2d')!
      ctx.drawImage(bmp, 0, 0)
      const img = ctx.getImageData(0, 0, bmp.width, bmp.height)
      const gray = new Uint8Array(bmp.width * bmp.height)
      for (let i = 0; i < gray.length; i++) gray[i] = img.data[i * 4]
      engine.setAiMask(mask.id, bmp.width, bmp.height, gray)
      setStatus('AI subject mask added — adjust its sliders below')
    } catch (e) {
      setStatus('AI mask failed: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
        <button onClick={() => addMask('radial')}>+ Radial</button>
        <button onClick={() => addMask('linear')}>+ Linear</button>
        <button onClick={() => void addAiMask()} disabled={busy || !bridge.isElectron} title={bridge.isElectron ? 'Uses your Replicate API token' : 'Desktop app only'}>
          + AI subject
        </button>
      </div>
      {masks.length === 0 && (
        <div className="small">
          Masks apply a full set of local adjustments. Radial: pop the car or darken surroundings. Linear: graduated
          sky/road. AI subject: automatic car cut-out (needs API token in Settings).
        </div>
      )}
      {masks.map((m) => (
        <div key={m.id} className={'mask-item' + (m.id === activeMaskId ? ' active' : '')} onClick={() => setActiveMask(m.id)}>
          <span className="grow">{m.name}</span>
          <label className="small" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={m.enabled} onChange={(e) => updateMask(m.id, { enabled: e.target.checked }, true)} /> on
          </label>
          <label className="small" onClick={(e) => e.stopPropagation()}>
            <input type="checkbox" checked={m.invert} onChange={(e) => updateMask(m.id, { invert: e.target.checked }, true)} /> invert
          </label>
          <button
            className="icon-btn"
            onClick={(e) => {
              e.stopPropagation()
              removeMask(m.id)
            }}
          >
            ✕
          </button>
        </div>
      ))}
      {active && (
        <div style={{ marginTop: 10 }}>
          <h4 className="group-title">{active.name} — drag it in the photo</h4>
          {active.type === 'radial' && (
            <Slider
              label="Feather"
              value={active.params.feather}
              min={0}
              max={100}
              defaultValue={50}
              onChange={(v) => updateMask(active.id, { params: { ...active.params, feather: v } } as never)}
              onCommit={commitHistory}
            />
          )}
          {LOCAL_SLIDERS.map((s) => (
            <Slider
              key={s.key}
              label={s.label}
              value={active.adjust[s.key]}
              min={s.min}
              max={s.max}
              step={s.step}
              onChange={(v) => updateMask(active.id, { adjust: { ...active.adjust, [s.key]: v } } as never)}
              onCommit={commitHistory}
            />
          ))}
        </div>
      )}
    </div>
  )
}
