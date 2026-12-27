import React, { useEffect, useState } from 'react'
import { useStore } from '../state/store'
import { BUILTIN_PRESETS, Preset, applyPresetWithStrength } from '../state/presets'
import { engine } from '../engineHost'
import { cloneEditState } from '../state/types'

export function PresetsPanel(): React.JSX.Element {
  const userPresets = useStore((s) => s.userPresets)
  const currentPath = useStore((s) => s.currentPath)
  const beginPresetPreview = useStore((s) => s.beginPresetPreview)
  const previewPreset = useStore((s) => s.previewPreset)
  const cancelPresetPreview = useStore((s) => s.cancelPresetPreview)
  const commitPreset = useStore((s) => s.commitPreset)
  const saveUserPreset = useStore((s) => s.saveUserPreset)
  const deleteUserPreset = useStore((s) => s.deleteUserPreset)
  const loadUserPresets = useStore((s) => s.loadUserPresets)
  const setStatus = useStore((s) => s.setStatus)

  const [strength, setStrength] = useState(100)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')

  useEffect(() => {
    void loadUserPresets()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const all = [...BUILTIN_PRESETS, ...userPresets]

  // regenerate thumbnails when the image changes
  useEffect(() => {
    if (!currentPath) return
    let cancelled = false
    const t = setTimeout(() => {
      const out: Record<string, string> = {}
      const base = cloneEditState(useStore.getState().presetBase ?? useStore.getState().edit)
      for (const p of all) {
        const adj = applyPresetWithStrength(base.adj, p.patch, 1)
        const url = engine.thumbnail({ ...base, adj }, 144)
        if (url) out[p.id] = url
        if (cancelled) return
      }
      if (!cancelled) setThumbs(out)
    }, 600)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath, userPresets.length])

  function onPick(p: Preset): void {
    beginPresetPreview()
    setActiveId(p.id)
    previewPreset(p, strength / 100)
  }

  function onStrength(v: number): void {
    setStrength(v)
    const p = all.find((x) => x.id === activeId)
    if (p) previewPreset(p, v / 100)
  }

  function onApply(): void {
    const p = all.find((x) => x.id === activeId)
    if (!p) return
    commitPreset(p, strength / 100)
    setStatus(`Applied "${p.name}" at ${strength}% — all sliders remain editable`)
    setActiveId(null)
  }

  function onCancel(): void {
    cancelPresetPreview()
    setActiveId(null)
  }

  function exportPresets(): void {
    const data = JSON.stringify(userPresets.length ? userPresets : BUILTIN_PRESETS, null, 2)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
    a.download = 'graderoom-presets.json'
    a.click()
  }

  function importPresets(): void {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json'
    input.onchange = async () => {
      const f = input.files?.[0]
      if (!f) return
      try {
        const arr = JSON.parse(await f.text()) as Preset[]
        for (const p of arr) {
          if (p && p.patch && p.name) {
            useStore.setState({
              userPresets: [
                ...useStore.getState().userPresets,
                { ...p, id: 'user-' + Math.random().toString(36).slice(2, 8), builtin: false, group: p.group || 'Imported' }
              ]
            })
          }
        }
        const { userPresets: up } = useStore.getState()
        const { bridge } = await import('../bridge')
        await bridge.savePresets(up)
        setStatus(`Imported ${arr.length} preset(s)`)
      } catch (e) {
        setStatus('Import failed: ' + (e as Error).message)
      }
    }
    input.click()
  }

  const groups = [...new Set(all.map((p) => p.group))]

  return (
    <div>
      {activeId && (
        <div style={{ position: 'sticky', top: 0, background: 'var(--bg2)', paddingBottom: 8, zIndex: 5, borderBottom: '1px solid var(--border)', marginBottom: 8 }}>
          <div className="slider-row">
            <label>Strength</label>
            <input type="range" min={0} max={100} value={strength} onChange={(e) => onStrength(parseInt(e.target.value))} />
            <span className="val">{strength}%</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="primary" onClick={onApply}>Apply</button>
            <button onClick={onCancel}>Cancel</button>
          </div>
        </div>
      )}
      {groups.map((g) => (
        <div key={g}>
          <h4 className="group-title">{g}</h4>
          {all
            .filter((p) => p.group === g)
            .map((p) => (
              <div key={p.id} className={'preset-item' + (activeId === p.id ? ' active' : '')} onClick={() => onPick(p)}>
                {thumbs[p.id] ? <img src={thumbs[p.id]} alt="" /> : <div style={{ width: 72, height: 48, background: '#111', borderRadius: 4 }} />}
                <div className="meta">
                  <div className="name">{p.name}</div>
                  <div className="group">{p.builtin ? 'Built-in' : 'Custom'}</div>
                </div>
                {!p.builtin && (
                  <button
                    className="icon-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      void deleteUserPreset(p.id)
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
        </div>
      ))}
      <h4 className="group-title">Save current look</h4>
      <div style={{ display: 'flex', gap: 6 }}>
        <input type="text" placeholder="Preset name" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ flex: 1 }} />
        <button
          disabled={!newName.trim()}
          onClick={() => {
            void saveUserPreset(newName.trim())
            setNewName('')
          }}
        >
          Save
        </button>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button onClick={importPresets}>Import JSON</button>
        <button onClick={exportPresets}>Export JSON</button>
      </div>
    </div>
  )
}
