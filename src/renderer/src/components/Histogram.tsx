import React, { useEffect, useRef } from 'react'
import { engine } from '../engineHost'
import { useStore } from '../state/store'

export function Histogram(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const showClipping = useStore((s) => s.showClipping)
  const setShowClipping = useStore((s) => s.setShowClipping)

  useEffect(() => {
    engine.onHistogram = (h) => {
      const cnv = canvasRef.current
      if (!cnv || !h) return
      const ctx = cnv.getContext('2d')!
      const W = (cnv.width = cnv.clientWidth * 2)
      const H = (cnv.height = 168)
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = '#111'
      ctx.fillRect(0, 0, W, H)
      const channels: { bins: Uint32Array; color: string }[] = [
        { bins: h.r, color: 'rgba(226,80,80,0.55)' },
        { bins: h.g, color: 'rgba(90,205,90,0.55)' },
        { bins: h.b, color: 'rgba(90,120,230,0.55)' },
        { bins: h.l, color: 'rgba(220,220,220,0.35)' }
      ]
      let max = 0
      for (const c of channels) for (let i = 1; i < 255; i++) max = Math.max(max, c.bins[i])
      if (!max) return
      ctx.globalCompositeOperation = 'lighter'
      for (const c of channels) {
        ctx.fillStyle = c.color
        ctx.beginPath()
        ctx.moveTo(0, H)
        for (let i = 0; i < 256; i++) {
          const v = Math.min(1, c.bins[i] / max)
          ctx.lineTo((i / 255) * W, H - Math.pow(v, 0.5) * (H - 6))
        }
        ctx.lineTo(W, H)
        ctx.closePath()
        ctx.fill()
      }
      ctx.globalCompositeOperation = 'source-over'
    }
    return () => {
      engine.onHistogram = null
    }
  }, [])

  return (
    <div className="histogram">
      <canvas ref={canvasRef} />
      <div className="hist-toggles">
        <label>
          <input type="checkbox" checked={showClipping} onChange={(e) => setShowClipping(e.target.checked)} />
          Show clipping (red = blown, blue = crushed)
        </label>
      </div>
    </div>
  )
}
