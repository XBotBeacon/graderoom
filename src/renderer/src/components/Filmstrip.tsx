import React from 'react'
import { useStore } from '../state/store'

export function Filmstrip(): React.JSX.Element {
  const images = useStore((s) => s.images)
  const currentPath = useStore((s) => s.currentPath)
  const selectedPaths = useStore((s) => s.selectedPaths)
  const selectImage = useStore((s) => s.selectImage)
  const toggleSelected = useStore((s) => s.toggleSelected)

  if (!images.length) return <></>
  return (
    <div className="filmstrip">
      {images.map((img) => (
        <div
          key={img.path}
          className={
            'film-thumb' +
            (img.path === currentPath ? ' current' : '') +
            (selectedPaths.includes(img.path) ? ' selected' : '')
          }
          title={img.name + ' (Cmd/Ctrl-click to multi-select)'}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey) {
              toggleSelected(img.path, true)
            } else {
              toggleSelected(img.path, false)
              void selectImage(img.path)
            }
          }}
        >
          {img.thumb ? <img src={img.thumb} alt={img.name} /> : <span>{img.name}</span>}
        </div>
      ))}
    </div>
  )
}
