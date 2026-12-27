import React, { useEffect, useState } from 'react'
import { useStore } from '../state/store'
import { bridge } from '../bridge'
import { engine } from '../engineHost'
import { EditState, defaultEditState, SECTION_KEYS } from '../state/types'

// ---------- Export ----------

export function ExportDialog({ onClose }: { onClose(): void }): React.JSX.Element {
  const currentPath = useStore((s) => s.currentPath)
  const selectedPaths = useStore((s) => s.selectedPaths)
  const setStatus = useStore((s) => s.setStatus)
  const setBusy = useStore((s) => s.setBusy)

  const [format, setFormat] = useState<'jpeg' | 'png' | 'webp' | 'tiff'>('jpeg')
  const [quality, setQuality] = useState(88)
  const [resizeMode, setResizeMode] = useState<'none' | 'longEdge' | 'percent'>('none')
  const [longEdge, setLongEdge] = useState(2048)
  const [percent, setPercent] = useState(50)
  const [outputSharpen, setOutputSharpen] = useState(30)
  const [keepMetadata, setKeepMetadata] = useState(false)
  const [wmEnabled, setWmEnabled] = useState(false)
  const [wmText, setWmText] = useState('')
  const [wmPosition, setWmPosition] = useState<'br' | 'bl' | 'tr' | 'tl' | 'center'>('br')
  const [wmOpacity, setWmOpacity] = useState(60)
  const [batch, setBatch] = useState(false)

  const targets = batch && selectedPaths.length > 0 ? selectedPaths : currentPath ? [currentPath] : []

  async function run(): Promise<void> {
    if (!targets.length) return
    onClose()
    setBusy(true)
    let folder: string | null = null
    if (targets.length > 1) {
      folder = await bridge.pickFolder()
      if (!folder) {
        setBusy(false)
        return
      }
    }
    try {
      let done = 0
      for (const srcPath of targets) {
        setStatus(`Exporting ${++done}/${targets.length}: ${srcPath.split(/[\\/]/).pop()}`)
        const state =
          srcPath === useStore.getState().currentPath
            ? useStore.getState().edit
            : (((await bridge.loadState(srcPath)) as EditState | null) ?? defaultEditState())
        const defName = await bridge.exportDefaultName(srcPath, format)
        let outPath: string | null
        if (folder) {
          outPath = folder + (folder.includes('\\') ? '\\' : '/') + defName
        } else {
          outPath = await bridge.savePath(defName, [format === 'jpeg' ? 'jpg' : format])
          if (!outPath) break
        }
        const opts = {
          outPath,
          format,
          quality,
          resizeMode,
          longEdge,
          percent,
          outputSharpen,
          keepMetadata,
          srcPath,
          watermark: wmEnabled
            ? { kind: 'text', text: wmText || 'graderoom', position: wmPosition, opacity: wmOpacity / 100, scale: 0.22 }
            : undefined
        }
        await engine.exportCurrent(state, opts, srcPath)
      }
      setStatus(`Exported ${done} photo${done === 1 ? '' : 's'} ✓`)
    } catch (e) {
      setStatus('Export failed: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Export</h3>
        <div className="row">
          <label>Format</label>
          <select value={format} onChange={(e) => setFormat(e.target.value as never)}>
            <option value="jpeg">JPEG</option>
            <option value="png">PNG</option>
            <option value="webp">WebP</option>
            <option value="tiff">TIFF</option>
          </select>
          {(format === 'jpeg' || format === 'webp') && (
            <>
              <label style={{ width: 60 }}>Quality</label>
              <input type="number" min={1} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} style={{ width: 64 }} />
            </>
          )}
        </div>
        <div className="row">
          <label>Resize</label>
          <select value={resizeMode} onChange={(e) => setResizeMode(e.target.value as never)}>
            <option value="none">Full size</option>
            <option value="longEdge">Long edge (px)</option>
            <option value="percent">Percent</option>
          </select>
          {resizeMode === 'longEdge' && <input type="number" value={longEdge} onChange={(e) => setLongEdge(+e.target.value)} style={{ width: 90 }} />}
          {resizeMode === 'percent' && <input type="number" value={percent} onChange={(e) => setPercent(+e.target.value)} style={{ width: 70 }} />}
        </div>
        <div className="row">
          <label>Output sharpening</label>
          <input type="range" min={0} max={100} value={outputSharpen} onChange={(e) => setOutputSharpen(+e.target.value)} style={{ flex: 1 }} />
          <span className="val">{outputSharpen}</span>
        </div>
        <div className="row">
          <label>Metadata</label>
          <label style={{ width: 'auto' }}>
            <input type="checkbox" checked={keepMetadata} onChange={(e) => setKeepMetadata(e.target.checked)} /> keep camera EXIF (off = strip)
          </label>
        </div>
        <div className="row">
          <label>Watermark</label>
          <label style={{ width: 'auto' }}>
            <input type="checkbox" checked={wmEnabled} onChange={(e) => setWmEnabled(e.target.checked)} /> text
          </label>
          {wmEnabled && (
            <>
              <input type="text" placeholder="@yourhandle" value={wmText} onChange={(e) => setWmText(e.target.value)} style={{ flex: 1 }} />
              <select value={wmPosition} onChange={(e) => setWmPosition(e.target.value as never)}>
                <option value="br">Bottom right</option>
                <option value="bl">Bottom left</option>
                <option value="tr">Top right</option>
                <option value="tl">Top left</option>
                <option value="center">Center</option>
              </select>
            </>
          )}
        </div>
        {wmEnabled && (
          <div className="row">
            <label>WM opacity</label>
            <input type="range" min={5} max={100} value={wmOpacity} onChange={(e) => setWmOpacity(+e.target.value)} style={{ flex: 1 }} />
            <span className="val">{wmOpacity}%</span>
          </div>
        )}
        {selectedPaths.length > 1 && (
          <div className="row">
            <label>Batch</label>
            <label style={{ width: 'auto' }}>
              <input type="checkbox" checked={batch} onChange={(e) => setBatch(e.target.checked)} /> export {selectedPaths.length} selected photos (each with its own saved edits)
            </label>
          </div>
        )}
        <div className="note">Exports render the full pipeline at full resolution in sRGB, then encode with libvips.</div>
        <div className="actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => void run()} disabled={!targets.length}>
            Export {targets.length > 1 ? `${targets.length} photos` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- Copy / Sync ----------

export function SyncDialog({ onClose }: { onClose(): void }): React.JSX.Element {
  const sections = ['White balance', 'Tone', 'Presence', 'Curve', 'Color mixer', 'Color grading', 'Detail', 'Effects', 'Masks', 'Crop']
  const [checked, setChecked] = useState<Record<string, boolean>>(Object.fromEntries(sections.map((s) => [s, !['Masks', 'Crop'].includes(s)])))
  const copySettings = useStore((s) => s.copySettings)
  const pasteSettings = useStore((s) => s.pasteSettings)
  const clipboard = useStore((s) => s.clipboard)
  const selectedPaths = useStore((s) => s.selectedPaths)
  const currentPath = useStore((s) => s.currentPath)

  const pasteTargets = selectedPaths.filter((p) => p !== currentPath)

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Copy / Sync settings</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginBottom: 10 }}>
          {sections.map((s) => (
            <label key={s} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={!!checked[s]} onChange={(e) => setChecked({ ...checked, [s]: e.target.checked })} />
              {s}
              {SECTION_KEYS[s] ? '' : ''}
            </label>
          ))}
        </div>
        <div className="note">
          1. Copy takes the checked sections from the current photo. 2. Cmd/Ctrl-click photos in the filmstrip to select
          them. 3. Sync writes the copied settings onto every selected photo.
        </div>
        <div className="actions">
          <button onClick={onClose}>Close</button>
          <button
            onClick={() => {
              copySettings(sections.filter((s) => checked[s]))
            }}
          >
            Copy from current
          </button>
          <button
            className="primary"
            disabled={!clipboard || !pasteTargets.length}
            title={!clipboard ? 'Copy first' : !pasteTargets.length ? 'Select target photos in the filmstrip' : ''}
            onClick={() => {
              void pasteSettings(pasteTargets)
              onClose()
            }}
          >
            Sync to {pasteTargets.length} selected
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- Settings (AI token etc.) ----------

export function SettingsDialog({ onClose }: { onClose(): void }): React.JSX.Element {
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [platform, setPlatform] = useState('')
  const [verifyReport, setVerifyReport] = useState<Record<string, string> | null>(null)

  useEffect(() => {
    void bridge.loadSettings().then(setSettings)
    void bridge.platform().then((p) => setPlatform(`${p.platform} ${p.arch}`))
  }, [])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <h3>Settings</h3>
        <div className="row">
          <label>Replicate API token</label>
          <input
            type="password"
            placeholder="r8_..."
            value={settings.replicateToken || ''}
            onChange={(e) => setSettings({ ...settings, replicateToken: e.target.value })}
            style={{ flex: 1 }}
          />
        </div>
        <div className="note">
          AI helpers (subject mask, denoise, upscale) call the hosted Replicate API and are the only features that send
          your image off this machine — and only when you click them. Everything else is fully local. Get a token at
          replicate.com.
        </div>
        <div className="row">
          <label>Mask model</label>
          <input type="text" value={settings.maskModel || ''} onChange={(e) => setSettings({ ...settings, maskModel: e.target.value })} style={{ flex: 1 }} />
        </div>
        <div className="row">
          <label>Upscale model</label>
          <input type="text" value={settings.upscaleModel || ''} onChange={(e) => setSettings({ ...settings, upscaleModel: e.target.value })} style={{ flex: 1 }} />
        </div>
        <div className="row">
          <label>Denoise model</label>
          <input type="text" value={settings.denoiseModel || ''} onChange={(e) => setSettings({ ...settings, denoiseModel: e.target.value })} style={{ flex: 1 }} />
        </div>
        <div className="row">
          <label>Platform</label>
          <span className="small">{platform}</span>
          {bridge.isElectron && (
            <button
              className="icon-btn"
              onClick={() => {
                void window.gr!.verify().then(setVerifyReport)
              }}
            >
              Verify decoders
            </button>
          )}
        </div>
        {verifyReport && (
          <div className="note">
            {Object.entries(verifyReport).map(([k, v]) => (
              <div key={k}>
                <b>{k}</b>: {v}
              </div>
            ))}
          </div>
        )}
        <div className="actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              void bridge.saveSettings(settings).then(onClose)
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------- AI panel (upscale / denoise produce new files) ----------

export function AiPanel(): React.JSX.Element {
  const currentPath = useStore((s) => s.currentPath)
  const setStatus = useStore((s) => s.setStatus)
  const setBusy = useStore((s) => s.setBusy)
  const busy = useStore((s) => s.busy)
  const addImages = useStore((s) => s.addImages)

  async function run(kind: 'denoise' | 'upscale2' | 'upscale4'): Promise<void> {
    if (!currentPath) return
    setBusy(true)
    setStatus('AI: ' + kind + ' running (hosted)…')
    try {
      const out =
        kind === 'denoise'
          ? await bridge.aiDenoise(currentPath)
          : await bridge.aiUpscale(currentPath, kind === 'upscale4' ? 4 : 2)
      await addImages([out])
      setStatus('AI done → ' + out.split(/[\\/]/).pop() + ' added to the filmstrip')
    } catch (e) {
      setStatus('AI failed: ' + (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="note" style={{ margin: '0 0 10px' }}>
        Optional hosted AI helpers. They upload the current photo to Replicate when clicked — never automatically. The
        result comes back as a new file next to the original. Set your API token in Settings (gear icon). Core editing
        never requires these.
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button disabled={busy || !currentPath || !bridge.isElectron} onClick={() => void run('denoise')}>
          Denoise
        </button>
        <button disabled={busy || !currentPath || !bridge.isElectron} onClick={() => void run('upscale2')}>
          Upscale 2×
        </button>
        <button disabled={busy || !currentPath || !bridge.isElectron} onClick={() => void run('upscale4')}>
          Upscale 4×
        </button>
      </div>
      <div className="small" style={{ marginTop: 10 }}>
        The AI subject mask lives in the Masks tab — it becomes a regular mask carrying local adjustments.
      </div>
    </div>
  )
}
