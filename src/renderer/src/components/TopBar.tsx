import React, { useState } from 'react'
import { useStore } from '../state/store'
import { bridge } from '../bridge'
import { engine } from '../engineHost'
import { ExportDialog, SyncDialog, SettingsDialog } from './Dialogs'

export function TopBar(): React.JSX.Element {
  const addImages = useStore((s) => s.addImages)
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const resetEdit = useStore((s) => s.resetEdit)
  const viewMode = useStore((s) => s.viewMode)
  const setViewMode = useStore((s) => s.setViewMode)
  const status = useStore((s) => s.status)
  const busy = useStore((s) => s.busy)
  const currentPath = useStore((s) => s.currentPath)
  const setStatus = useStore((s) => s.setStatus)

  const [showExport, setShowExport] = useState(false)
  const [showSync, setShowSync] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  async function openFiles(): Promise<void> {
    const files = await bridge.openFiles()
    if (files.length) await addImages(files)
  }

  async function openFolder(): Promise<void> {
    const { files } = await bridge.openFolder()
    if (files.length) await addImages(files)
  }

  async function exportLut(): Promise<void> {
    if (!currentPath) return
    const state = useStore.getState().edit
    const name = (currentPath.split(/[\\/]/).pop() || 'grade').replace(/\.[^.]+$/, '')
    try {
      const cube = engine.bakeCube(state, name)
      const out = await bridge.saveLut(cube, name + '.cube')
      if (out) {
        setStatus(
          `LUT saved → ${out}. Note: a LUT captures color/tone only (WB, tone, curve, HSL, grading) — not clarity/texture/grain/vignette/masks.`
        )
      }
    } catch (e) {
      setStatus('LUT export failed: ' + (e as Error).message)
    }
  }

  return (
    <div className="topbar">
      <button onClick={() => void openFolder()}>Open folder</button>
      <button onClick={() => void openFiles()}>Open photos</button>
      <span style={{ width: 8 }} />
      <button onClick={undo} title="Cmd/Ctrl+Z">↩ Undo</button>
      <button onClick={redo} title="Shift+Cmd/Ctrl+Z">↪ Redo</button>
      <button onClick={resetEdit} title="Reset all edits on this photo">Reset</button>
      <span style={{ width: 8 }} />
      <button className={viewMode === 'before' ? 'active' : ''} title="Hold to compare with original" onClick={() => setViewMode(viewMode === 'before' ? 'edit' : 'before')}>
        Before
      </button>
      <button className={viewMode === 'split' ? 'active' : ''} title="Split view — drag the divider in the photo" onClick={() => setViewMode(viewMode === 'split' ? 'edit' : 'split')}>
        Split
      </button>
      <span style={{ width: 8 }} />
      <button onClick={() => setShowSync(true)} disabled={!currentPath}>Copy / Sync…</button>
      <button onClick={() => void exportLut()} disabled={!currentPath} title="Bake the color grade into a .cube 3D LUT (33³) for video">
        Export LUT
      </button>
      <button className="primary" onClick={() => setShowExport(true)} disabled={!currentPath}>
        Export…
      </button>
      <div className="spacer" />
      <span className="status">{busy ? '⏳ ' : ''}{status}</span>
      <button className="icon-btn" title="Settings" onClick={() => setShowSettings(true)}>⚙</button>
      {showExport && <ExportDialog onClose={() => setShowExport(false)} />}
      {showSync && <SyncDialog onClose={() => setShowSync(false)} />}
      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}
    </div>
  )
}
