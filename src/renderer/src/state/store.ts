import { create } from 'zustand'
import {
  EditState,
  Adjustments,
  Mask,
  CropState,
  defaultEditState,
  defaultMaskAdjustments,
  cloneEditState,
  SECTION_KEYS
} from './types'
import { Preset, BUILTIN_PRESETS, applyPresetWithStrength } from './presets'
import { bridge } from '../bridge'

export interface ImageEntry {
  path: string
  name: string
  thumb?: string
}

export type ViewMode = 'edit' | 'before' | 'split'

interface History {
  stack: EditState[]
  idx: number
}

interface StoreState {
  images: ImageEntry[]
  currentPath: string | null
  selectedPaths: string[]
  edit: EditState
  histories: Record<string, History>
  viewMode: ViewMode
  splitX: number
  showClipping: boolean
  activeMaskId: string | null
  wbPickerActive: boolean
  userPresets: Preset[]
  clipboard: { state: EditState; sections: string[] } | null
  status: string
  busy: boolean
  // preset preview: state before the preview began (restored on cancel)
  presetBase: EditState | null

  setStatus(s: string): void
  setBusy(b: boolean): void
  addImages(paths: string[]): Promise<void>
  selectImage(path: string): Promise<void>
  toggleSelected(path: string, additive: boolean): void

  setAdj(patch: Partial<Adjustments>, commit?: boolean): void
  setMasks(masks: Mask[], commit?: boolean): void
  setCrop(crop: CropState, commit?: boolean): void
  replaceEdit(state: EditState, commit?: boolean): void
  commitHistory(): void
  undo(): void
  redo(): void
  resetEdit(): void

  addMask(type: Mask['type']): Mask
  updateMask(id: string, patch: Partial<Mask>, commit?: boolean): void
  removeMask(id: string): void
  setActiveMask(id: string | null): void

  beginPresetPreview(): void
  previewPreset(preset: Preset, strength: number): void
  cancelPresetPreview(): void
  commitPreset(preset: Preset, strength: number): void
  saveUserPreset(name: string): Promise<void>
  deleteUserPreset(id: string): Promise<void>
  loadUserPresets(): Promise<void>

  copySettings(sections: string[]): void
  pasteSettings(paths: string[]): Promise<void>

  setViewMode(m: ViewMode): void
  setSplitX(x: number): void
  setShowClipping(b: boolean): void
  setWbPicker(b: boolean): void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

function autosave(path: string | null, state: EditState): void {
  if (!path) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    void bridge.saveState(path, state)
  }, 400)
}

export const useStore = create<StoreState>((set, get) => ({
  images: [],
  currentPath: null,
  selectedPaths: [],
  edit: defaultEditState(),
  histories: {},
  viewMode: 'edit',
  splitX: 0.5,
  showClipping: false,
  activeMaskId: null,
  wbPickerActive: false,
  userPresets: [],
  clipboard: null,
  status: 'Open a folder or photos to start',
  busy: false,
  presetBase: null,

  setStatus: (s) => set({ status: s }),
  setBusy: (b) => set({ busy: b }),

  addImages: async (paths) => {
    const existing = new Set(get().images.map((i) => i.path))
    const fresh = paths.filter((p) => !existing.has(p))
    const entries: ImageEntry[] = fresh.map((p) => ({ path: p, name: p.split(/[\\/]/).pop() || p }))
    set({ images: [...get().images, ...entries] })
    if (!get().currentPath && entries.length) {
      await get().selectImage(entries[0].path)
    }
    // thumbnails in the background
    for (const e of entries) {
      bridge
        .thumb(e.path, 192)
        .then((thumb) => {
          set({ images: get().images.map((i) => (i.path === e.path ? { ...i, thumb } : i)) })
        })
        .catch(() => {})
    }
  },

  selectImage: async (path) => {
    const cur = get().currentPath
    if (cur === path) return
    set({ currentPath: path, activeMaskId: null, presetBase: null, status: 'Loading ' + path.split(/[\\/]/).pop() })
    const saved = (await bridge.loadState(path)) as EditState | null
    const state = saved ? { ...defaultEditState(), ...saved } : defaultEditState()
    const histories = get().histories
    if (!histories[path]) {
      histories[path] = { stack: [cloneEditState(state)], idx: 0 }
    }
    set({ edit: state, histories: { ...histories }, status: '' })
  },

  toggleSelected: (path, additive) => {
    const sel = new Set(get().selectedPaths)
    if (additive) {
      if (sel.has(path)) sel.delete(path)
      else sel.add(path)
    } else {
      sel.clear()
      sel.add(path)
    }
    set({ selectedPaths: [...sel] })
  },

  setAdj: (patch, commit) => {
    const edit = { ...get().edit, adj: { ...get().edit.adj, ...patch } }
    set({ edit })
    autosave(get().currentPath, edit)
    if (commit) get().commitHistory()
  },

  setMasks: (masks, commit) => {
    const edit = { ...get().edit, masks }
    set({ edit })
    autosave(get().currentPath, edit)
    if (commit) get().commitHistory()
  },

  setCrop: (crop, commit) => {
    const edit = { ...get().edit, crop }
    set({ edit })
    autosave(get().currentPath, edit)
    if (commit) get().commitHistory()
  },

  replaceEdit: (state, commit) => {
    set({ edit: state })
    autosave(get().currentPath, state)
    if (commit) get().commitHistory()
  },

  commitHistory: () => {
    const path = get().currentPath
    if (!path) return
    const histories = get().histories
    const h = histories[path] || { stack: [], idx: -1 }
    const snap = cloneEditState(get().edit)
    if (h.stack[h.idx] && JSON.stringify(h.stack[h.idx]) === JSON.stringify(snap)) return
    const stack = [...h.stack.slice(0, h.idx + 1), snap].slice(-100)
    histories[path] = { stack, idx: stack.length - 1 }
    set({ histories: { ...histories } })
  },

  undo: () => {
    const path = get().currentPath
    if (!path) return
    const h = get().histories[path]
    if (!h || h.idx <= 0) return
    h.idx--
    const state = cloneEditState(h.stack[h.idx])
    set({ edit: state, histories: { ...get().histories } })
    autosave(path, state)
  },

  redo: () => {
    const path = get().currentPath
    if (!path) return
    const h = get().histories[path]
    if (!h || h.idx >= h.stack.length - 1) return
    h.idx++
    const state = cloneEditState(h.stack[h.idx])
    set({ edit: state, histories: { ...get().histories } })
    autosave(path, state)
  },

  resetEdit: () => {
    const state = defaultEditState()
    set({ edit: state })
    autosave(get().currentPath, state)
    get().commitHistory()
  },

  addMask: (type) => {
    const id = 'm' + Math.random().toString(36).slice(2, 9)
    const mask: Mask = {
      id,
      name: (type === 'radial' ? 'Radial ' : type === 'linear' ? 'Linear ' : 'AI subject ') + (get().edit.masks.length + 1),
      type,
      invert: false,
      enabled: true,
      params: { cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.22, angle: 0, feather: 50, x0: 0.5, y0: 0.15, x1: 0.5, y1: 0.55 },
      adjust: defaultMaskAdjustments()
    }
    get().setMasks([...get().edit.masks, mask], true)
    set({ activeMaskId: id })
    return mask
  },

  updateMask: (id, patch, commit) => {
    const masks = get().edit.masks.map((m) => (m.id === id ? { ...m, ...patch, params: { ...m.params, ...(patch.params || {}) }, adjust: { ...m.adjust, ...(patch.adjust || {}) } } : m))
    get().setMasks(masks, commit)
  },

  removeMask: (id) => {
    get().setMasks(get().edit.masks.filter((m) => m.id !== id), true)
    if (get().activeMaskId === id) set({ activeMaskId: null })
  },

  setActiveMask: (id) => set({ activeMaskId: id }),

  beginPresetPreview: () => {
    if (!get().presetBase) set({ presetBase: cloneEditState(get().edit) })
  },

  previewPreset: (preset, strength) => {
    const base = get().presetBase || cloneEditState(get().edit)
    if (!get().presetBase) set({ presetBase: base })
    const adj = applyPresetWithStrength(base.adj, preset.patch, strength)
    set({ edit: { ...base, adj } })
  },

  cancelPresetPreview: () => {
    const base = get().presetBase
    if (base) set({ edit: base, presetBase: null })
  },

  commitPreset: (preset, strength) => {
    const base = get().presetBase || cloneEditState(get().edit)
    const adj = applyPresetWithStrength(base.adj, preset.patch, strength)
    const edit = { ...base, adj }
    set({ edit, presetBase: null })
    autosave(get().currentPath, edit)
    get().commitHistory()
  },

  saveUserPreset: async (name) => {
    const adj = get().edit.adj
    const preset: Preset = {
      id: 'user-' + Date.now().toString(36),
      name,
      group: 'My presets',
      builtin: false,
      patch: JSON.parse(JSON.stringify(adj))
    }
    const userPresets = [...get().userPresets, preset]
    set({ userPresets })
    await bridge.savePresets(userPresets)
  },

  deleteUserPreset: async (id) => {
    const userPresets = get().userPresets.filter((p) => p.id !== id)
    set({ userPresets })
    await bridge.savePresets(userPresets)
  },

  loadUserPresets: async () => {
    const raw = (await bridge.loadPresets()) as Preset[]
    set({ userPresets: Array.isArray(raw) ? raw : [] })
  },

  copySettings: (sections) => {
    set({ clipboard: { state: cloneEditState(get().edit), sections }, status: 'Settings copied (' + sections.join(', ') + ')' })
  },

  pasteSettings: async (paths) => {
    const clip = get().clipboard
    if (!clip) return
    const keys = clip.sections.flatMap((s) => SECTION_KEYS[s] || [])
    for (const path of paths) {
      const saved = ((await bridge.loadState(path)) as EditState | null) || defaultEditState()
      for (const k of keys) {
        ;(saved.adj as unknown as Record<string, unknown>)[k] = JSON.parse(JSON.stringify(clip.state.adj[k]))
      }
      if (clip.sections.includes('Masks')) saved.masks = cloneEditState(clip.state).masks
      if (clip.sections.includes('Crop')) saved.crop = { ...clip.state.crop }
      await bridge.saveState(path, saved)
      if (path === get().currentPath) {
        set({ edit: cloneEditState(saved) })
        get().commitHistory()
      }
    }
    set({ status: `Settings synced to ${paths.length} photo${paths.length === 1 ? '' : 's'}` })
  },

  setViewMode: (m) => set({ viewMode: m }),
  setSplitX: (x) => set({ splitX: Math.max(0.02, Math.min(0.98, x)) }),
  setShowClipping: (b) => set({ showClipping: b }),
  setWbPicker: (b) => set({ wbPickerActive: b })
}))

export function allPresets(): Preset[] {
  return [...BUILTIN_PRESETS, ...useStore.getState().userPresets]
}
