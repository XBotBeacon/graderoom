import React, { useRef, useState } from 'react'
import { CurvePoint } from '../state/types'
import { evalCurve } from '../engine/curveLut'

const W = 260
const H = 200

interface Props {
  points: CurvePoint[]
  color: string
  onChange(points: CurvePoint[]): void
  onCommit(): void
}

export function CurveEditor({ points, color, onChange, onCommit }: Props): React.JSX.Element {
  const svgRef = useRef<SVGSVGElement>(null)
  const [dragIdx, setDragIdx] = useState<number>(-1)

  const xs = new Float32Array(101)
  for (let i = 0; i <= 100; i++) xs[i] = i / 100
  const ys = evalCurve(points, xs)
  let path = ''
  for (let i = 0; i <= 100; i++) {
    const x = xs[i] * W
    const y = (1 - Math.max(0, Math.min(1, ys[i]))) * H
    path += (i === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1)
  }

  function toUv(e: React.PointerEvent): { x: number; y: number } {
    const rect = svgRef.current!.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height))
    }
  }

  function onDown(e: React.PointerEvent): void {
    const uv = toUv(e)
    // grab an existing point?
    let best = -1
    let bestD = 0.05
    points.forEach((p, i) => {
      const d = Math.hypot(p.x - uv.x, p.y - uv.y)
      if (d < bestD) {
        best = i
        bestD = d
      }
    })
    if (best >= 0) {
      setDragIdx(best)
    } else {
      const next = [...points, uv].sort((a, b) => a.x - b.x)
      onChange(next)
      setDragIdx(next.findIndex((p) => p === uv))
    }
    ;(e.target as Element).setPointerCapture(e.pointerId)
  }

  function onMove(e: React.PointerEvent): void {
    if (dragIdx < 0) return
    const uv = toUv(e)
    const next = points.map((p, i) => (i === dragIdx ? uv : p))
    // keep x within neighbors so the curve stays a function
    if (dragIdx > 0) next[dragIdx].x = Math.max(next[dragIdx - 1].x + 0.01, next[dragIdx].x)
    if (dragIdx < next.length - 1) next[dragIdx].x = Math.min(next[dragIdx + 1].x - 0.01, next[dragIdx].x)
    onChange(next)
  }

  function onUp(): void {
    if (dragIdx >= 0) onCommit()
    setDragIdx(-1)
  }

  function onDouble(e: React.MouseEvent): void {
    // double-click a point to delete (endpoints stay)
    const rect = svgRef.current!.getBoundingClientRect()
    const ux = (e.clientX - rect.left) / rect.width
    const uy = 1 - (e.clientY - rect.top) / rect.height
    const idx = points.findIndex((p) => Math.hypot(p.x - ux, p.y - uy) < 0.05)
    if (idx > 0 && idx < points.length - 1) {
      onChange(points.filter((_, i) => i !== idx))
      onCommit()
    }
  }

  return (
    <svg
      ref={svgRef}
      width="100%"
      viewBox={`0 0 ${W} ${H}`}
      style={{ background: '#111', borderRadius: 6, touchAction: 'none', cursor: 'crosshair' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onDoubleClick={onDouble}
    >
      {[0.25, 0.5, 0.75].map((g) => (
        <React.Fragment key={g}>
          <line x1={g * W} y1={0} x2={g * W} y2={H} stroke="#2a2a2a" />
          <line x1={0} y1={g * H} x2={W} y2={g * H} stroke="#2a2a2a" />
        </React.Fragment>
      ))}
      <line x1={0} y1={H} x2={W} y2={0} stroke="#333" strokeDasharray="3 3" />
      <path d={path} stroke={color} strokeWidth={1.8} fill="none" />
      {points.map((p, i) => (
        <circle key={i} cx={p.x * W} cy={(1 - p.y) * H} r={4.5} fill={dragIdx === i ? '#fff' : color} stroke="#000" />
      ))}
    </svg>
  )
}
