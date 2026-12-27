import React, { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { engine, solveWhiteBalance } from '../engineHost'

// Maps a point in canvas-display space to source-texture uv (inverting the
// crop transform is overkill for the overlay; masks are placed in source uv,
// so we map through the same matrix the shader uses).
export function Viewer(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [displaySize, setDisplaySize] = useState({ w: 0, h: 0 })

  const edit = useStore((s) => s.edit)
  const viewMode = useStore((s) => s.viewMode)
  const splitX = useStore((s) => s.splitX)
  const setSplitX = useStore((s) => s.setSplitX)
  const showClipping = useStore((s) => s.showClipping)
  const currentPath = useStore((s) => s.currentPath)
  const activeMaskId = useStore((s) => s.activeMaskId)
  const updateMask = useStore((s) => s.updateMask)
  const wbPickerActive = useStore((s) => s.wbPickerActive)
  const setWbPicker = useStore((s) => s.setWbPicker)
  const setAdj = useStore((s) => s.setAdj)
  const commitHistory = useStore((s) => s.commitHistory)
  const setCrop = useStore((s) => s.setCrop)

  const drag = useRef<{ kind: string; startX: number; startY: number; orig?: unknown } | null>(null)

  // attach pipeline once
  useEffect(() => {
    if (canvasRef.current) engine.attach(canvasRef.current)
  }, [])

  // load image when path changes
  useEffect(() => {
    if (!currentPath) return
    let cancelled = false
    void engine.loadImage(currentPath).then(() => {
      if (cancelled) return
      const src = engine.sourceSize()
      ;(window as unknown as { __grSourceSize?: { w: number; h: number } }).__grSourceSize = src
      fit()
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath])

  // push state to engine on every relevant change
  useEffect(() => {
    engine.setRenderState(edit, { mode: viewMode, splitX, showClipping })
  }, [edit, viewMode, splitX, showClipping])

  // fit canvas into the wrapper at the crop's aspect ratio
  function fit(): void {
    const wrap = wrapRef.current
    if (!wrap) return
    const out = engine.outputSize(useStore.getState().edit)
    if (!out.w) return
    const pad = 24
    const availW = wrap.clientWidth - pad
    const availH = wrap.clientHeight - pad
    const s = Math.min(availW / out.w, availH / out.h, 1.5)
    const w = Math.max(1, Math.floor(out.w * s))
    const h = Math.max(1, Math.floor(out.h * s))
    setDisplaySize({ w, h })
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    engine.resizeCanvas(Math.round(w * dpr), Math.round(h * dpr))
  }

  useEffect(() => {
    fit()
    const obs = new ResizeObserver(() => fit())
    if (wrapRef.current) obs.observe(wrapRef.current)
    return () => obs.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit.crop, currentPath])

  // ---------- overlay drawing (mask handles) ----------
  useEffect(() => {
    const ov = overlayRef.current
    if (!ov) return
    ov.width = displaySize.w
    ov.height = displaySize.h
    const ctx = ov.getContext('2d')!
    ctx.clearRect(0, 0, ov.width, ov.height)
    const mask = edit.masks.find((m) => m.id === activeMaskId)
    if (!mask) return
    const toDisp = sourceUvToDisplay
    ctx.strokeStyle = '#4a90d9'
    ctx.fillStyle = '#4a90d9'
    ctx.lineWidth = 1.5
    if (mask.type === 'radial') {
      const c = toDisp(mask.params.cx, mask.params.cy)
      const rx = mask.params.rx * scaleX()
      const ry = mask.params.ry * scaleY()
      ctx.beginPath()
      ctx.ellipse(c.x, c.y, rx, ry, (mask.params.angle * Math.PI) / 180, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(c.x, c.y, 4, 0, Math.PI * 2)
      ctx.fill()
      // radius handle on the +x axis
      const rad = (mask.params.angle * Math.PI) / 180
      const hx = c.x + rx * Math.cos(rad)
      const hy = c.y + rx * Math.sin(rad)
      ctx.beginPath()
      ctx.arc(hx, hy, 4, 0, Math.PI * 2)
      ctx.fill()
    } else if (mask.type === 'linear') {
      const p0 = toDisp(mask.params.x0, mask.params.y0)
      const p1 = toDisp(mask.params.x1, mask.params.y1)
      ctx.beginPath()
      ctx.moveTo(p0.x, p0.y)
      ctx.lineTo(p1.x, p1.y)
      ctx.stroke()
      for (const p of [p0, p1]) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2)
        ctx.fill()
      }
      // perpendicular guide lines through each endpoint
      const dx = p1.x - p0.x
      const dy = p1.y - p0.y
      const len = Math.hypot(dx, dy) || 1
      const px = -dy / len
      const py = dx / len
      ctx.setLineDash([4, 4])
      for (const p of [p0, p1]) {
        ctx.beginPath()
        ctx.moveTo(p.x - px * 2000, p.y - py * 2000)
        ctx.lineTo(p.x + px * 2000, p.y + py * 2000)
        ctx.stroke()
      }
      ctx.setLineDash([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit.masks, activeMaskId, displaySize])

  // For the overlay we assume no straighten/rotate90 while placing masks
  // (masks live in source uv; the display shows the cropped region).
  function scaleX(): number {
    return displaySize.w / Math.max(edit.crop.w, 1e-5)
  }
  function scaleY(): number {
    return displaySize.h / Math.max(edit.crop.h, 1e-5)
  }
  function sourceUvToDisplay(u: number, v: number): { x: number; y: number } {
    return { x: (u - edit.crop.x) * scaleX(), y: (v - edit.crop.y) * scaleY() }
  }
  function displayToSourceUv(x: number, y: number): { u: number; v: number } {
    return { u: edit.crop.x + x / scaleX(), v: edit.crop.y + y / scaleY() }
  }

  // ---------- pointer interactions ----------
  function canvasPos(e: React.PointerEvent): { x: number; y: number } {
    const rect = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  function onPointerDown(e: React.PointerEvent): void {
    const pos = canvasPos(e)
    const state = useStore.getState()

    if (wbPickerActive) {
      const { u, v } = displayToSourceUv(pos.x, pos.y)
      const rgb = engine.pickLinear(u, v)
      if (rgb) {
        const wb = solveWhiteBalance(rgb)
        setAdj({ temp: wb.temp, tint: wb.tint })
        commitHistory()
      }
      setWbPicker(false)
      return
    }

    if (viewMode === 'split') {
      drag.current = { kind: 'split', startX: pos.x, startY: pos.y }
      ;(e.target as Element).setPointerCapture(e.pointerId)
      return
    }

    const mask = state.edit.masks.find((m) => m.id === state.activeMaskId)
    if (mask && mask.type !== 'ai') {
      // decide which handle
      if (mask.type === 'radial') {
        const c = sourceUvToDisplay(mask.params.cx, mask.params.cy)
        const rad = (mask.params.angle * Math.PI) / 180
        const hx = c.x + mask.params.rx * scaleX() * Math.cos(rad)
        const hy = c.y + mask.params.rx * scaleX() * Math.sin(rad)
        if (Math.hypot(pos.x - hx, pos.y - hy) < 12) {
          drag.current = { kind: 'radial-size', startX: pos.x, startY: pos.y, orig: { ...mask.params } }
        } else {
          drag.current = { kind: 'radial-move', startX: pos.x, startY: pos.y, orig: { ...mask.params } }
        }
      } else {
        const p0 = sourceUvToDisplay(mask.params.x0, mask.params.y0)
        const p1 = sourceUvToDisplay(mask.params.x1, mask.params.y1)
        if (Math.hypot(pos.x - p0.x, pos.y - p0.y) < 12) drag.current = { kind: 'linear-p0', startX: pos.x, startY: pos.y, orig: { ...mask.params } }
        else if (Math.hypot(pos.x - p1.x, pos.y - p1.y) < 12) drag.current = { kind: 'linear-p1', startX: pos.x, startY: pos.y, orig: { ...mask.params } }
        else drag.current = { kind: 'linear-move', startX: pos.x, startY: pos.y, orig: { ...mask.params } }
      }
      ;(e.target as Element).setPointerCapture(e.pointerId)
      return
    }

    // crop pan when cropped
    if (state.edit.crop.w < 1 || state.edit.crop.h < 1) {
      drag.current = { kind: 'crop-pan', startX: pos.x, startY: pos.y, orig: { ...state.edit.crop } }
      ;(e.target as Element).setPointerCapture(e.pointerId)
    }
  }

  function onPointerMove(e: React.PointerEvent): void {
    if (!drag.current) return
    const pos = canvasPos(e)
    const d = drag.current
    const state = useStore.getState()
    const dxUv = (pos.x - d.startX) / scaleX()
    const dyUv = (pos.y - d.startY) / scaleY()

    if (d.kind === 'split') {
      setSplitX(pos.x / displaySize.w)
      return
    }
    if (d.kind === 'crop-pan') {
      const o = d.orig as typeof state.edit.crop
      const nx = Math.max(0, Math.min(1 - o.w, o.x - dxUv))
      const ny = Math.max(0, Math.min(1 - o.h, o.y - dyUv))
      setCrop({ ...o, x: nx, y: ny })
      return
    }
    const mask = state.edit.masks.find((m) => m.id === state.activeMaskId)
    if (!mask) return
    const o = d.orig as typeof mask.params
    if (d.kind === 'radial-move') {
      updateMask(mask.id, { params: { ...o, cx: o.cx + dxUv, cy: o.cy + dyUv } } as never)
    } else if (d.kind === 'radial-size') {
      const c = sourceUvToDisplay(o.cx, o.cy)
      const distPx = Math.hypot(pos.x - c.x, pos.y - c.y)
      const angle = (Math.atan2(pos.y - c.y, pos.x - c.x) * 180) / Math.PI
      const rx = Math.max(0.02, distPx / scaleX())
      updateMask(mask.id, { params: { ...o, rx, ry: Math.max(0.02, (o.ry / Math.max(o.rx, 1e-4)) * rx), angle } } as never)
    } else if (d.kind === 'linear-p0') {
      updateMask(mask.id, { params: { ...o, x0: o.x0 + dxUv, y0: o.y0 + dyUv } } as never)
    } else if (d.kind === 'linear-p1') {
      updateMask(mask.id, { params: { ...o, x1: o.x1 + dxUv, y1: o.y1 + dyUv } } as never)
    } else if (d.kind === 'linear-move') {
      updateMask(mask.id, { params: { ...o, x0: o.x0 + dxUv, y0: o.y0 + dyUv, x1: o.x1 + dxUv, y1: o.y1 + dyUv } } as never)
    }
  }

  function onPointerUp(): void {
    if (drag.current && drag.current.kind !== 'split') commitHistory()
    drag.current = null
  }

  return (
    <div className="viewer-wrap" ref={wrapRef}>
      {!currentPath && <div className="viewer-hint">Open a folder or photos to start editing</div>}
      {wbPickerActive && <div className="viewer-hint">Click a neutral gray or white area</div>}
      <canvas
        ref={canvasRef}
        className="viewer-canvas"
        style={{ width: displaySize.w, height: displaySize.h, cursor: wbPickerActive ? 'crosshair' : 'default', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      />
      <canvas
        ref={overlayRef}
        className="viewer-overlay"
        style={{ width: displaySize.w, height: displaySize.h }}
      />
    </div>
  )
}
