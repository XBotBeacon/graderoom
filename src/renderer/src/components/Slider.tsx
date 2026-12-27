import React from 'react'

interface Props {
  label: string
  value: number
  min: number
  max: number
  step?: number
  decimals?: number
  defaultValue?: number
  onChange(v: number): void
  onCommit?(): void
}

// Standard adjustment slider: live drag updates, history commit on release,
// double-click label to reset.
export function Slider({ label, value, min, max, step = 1, decimals, defaultValue = 0, onChange, onCommit }: Props): React.JSX.Element {
  const d = decimals ?? (step < 1 ? 2 : 0)
  return (
    <div className="slider-row">
      <label
        title="Double-click to reset"
        onDoubleClick={() => {
          onChange(defaultValue)
          onCommit?.()
        }}
      >
        {label}
      </label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onPointerUp={() => onCommit?.()}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') onCommit?.()
        }}
      />
      <span className="val">{value.toFixed(d)}</span>
    </div>
  )
}

export function Section({
  title,
  children,
  defaultOpen = true,
  right
}: {
  title: string
  children: React.ReactNode
  defaultOpen?: boolean
  right?: React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = React.useState(defaultOpen)
  return (
    <div className="section">
      <div className="section-head" onClick={() => setOpen(!open)}>
        <span>{title}</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
          {right}
          <span className="chev" onClick={() => setOpen(!open)}>
            {open ? '▼' : '▶'}
          </span>
        </span>
      </div>
      {open && <div className="section-body">{children}</div>}
    </div>
  )
}
