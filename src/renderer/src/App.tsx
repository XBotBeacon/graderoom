import React, { useEffect, useState } from 'react'
import { useStore } from './state/store'
import { TopBar } from './components/TopBar'
import { Viewer } from './components/Viewer'
import { Filmstrip } from './components/Filmstrip'
import { Histogram } from './components/Histogram'
import { EditPanels } from './components/EditPanels'
import { PresetsPanel } from './components/PresetsPanel'
import { MasksPanel } from './components/MasksPanel'
import { AiPanel } from './components/Dialogs'

type Tab = 'edit' | 'presets' | 'masks' | 'ai'

export default function App(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('edit')
  const undo = useStore((s) => s.undo)
  const redo = useStore((s) => s.redo)
  const setViewMode = useStore((s) => s.setViewMode)

  // global shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      const mod = e.metaKey || e.ctrlKey
      const inInput = (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text'
      if (inInput) return
      if (mod && e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if (mod && (e.key === 'Z' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault()
        redo()
      } else if (e.key === '\\') {
        setViewMode(useStore.getState().viewMode === 'before' ? 'edit' : 'before')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, setViewMode])

  return (
    <div className="app">
      <TopBar />
      <div className="main">
        <Viewer />
        <div className="sidebar">
          <Histogram />
          <div className="sidebar-tabs">
            <button className={tab === 'edit' ? 'active' : ''} onClick={() => setTab('edit')}>Edit</button>
            <button className={tab === 'presets' ? 'active' : ''} onClick={() => setTab('presets')}>Presets</button>
            <button className={tab === 'masks' ? 'active' : ''} onClick={() => setTab('masks')}>Masks</button>
            <button className={tab === 'ai' ? 'active' : ''} onClick={() => setTab('ai')}>AI</button>
          </div>
          <div className="sidebar-body">
            {tab === 'edit' && <EditPanels />}
            {tab === 'presets' && <PresetsPanel />}
            {tab === 'masks' && <MasksPanel />}
            {tab === 'ai' && <AiPanel />}
          </div>
        </div>
      </div>
      <Filmstrip />
    </div>
  )
}
