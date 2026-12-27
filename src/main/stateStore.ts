import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

function editsDir(): string {
  return path.join(app.getPath('userData'), 'edits')
}
function presetsFile(): string {
  return path.join(app.getPath('userData'), 'presets.json')
}
function settingsFile(): string {
  return path.join(app.getPath('userData'), 'settings.json')
}
// Per-OS temp cache for thumbnails/proxies; cleaned up on quit when oversized.
export function cacheDir(): string {
  return path.join(os.tmpdir(), 'graderoom-cache')
}

function keyFor(imagePath: string): string {
  return createHash('sha1').update(imagePath).digest('hex')
}

export async function saveEditState(imagePath: string, state: unknown): Promise<void> {
  await mkdir(editsDir(), { recursive: true })
  const file = path.join(editsDir(), keyFor(imagePath) + '.json')
  await writeFile(file, JSON.stringify({ imagePath, savedAt: Date.now(), state }))
}

export async function loadEditState(imagePath: string): Promise<unknown | null> {
  try {
    const file = path.join(editsDir(), keyFor(imagePath) + '.json')
    const raw = JSON.parse(await readFile(file, 'utf8'))
    return raw.state ?? null
  } catch {
    return null
  }
}

export async function loadUserPresets(): Promise<unknown[]> {
  try {
    return JSON.parse(await readFile(presetsFile(), 'utf8'))
  } catch {
    return []
  }
}

export async function saveUserPresets(presets: unknown[]): Promise<void> {
  await mkdir(path.dirname(presetsFile()), { recursive: true })
  await writeFile(presetsFile(), JSON.stringify(presets, null, 2))
}

export interface Settings {
  replicateToken?: string
  maskModel?: string
  upscaleModel?: string
  denoiseModel?: string
}

const DEFAULT_SETTINGS: Settings = {
  replicateToken: '',
  maskModel: '851-labs/background-remover',
  upscaleModel: 'nightmareai/real-esrgan',
  denoiseModel: 'megvii-research/nafnet'
}

export async function loadSettings(): Promise<Settings> {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(await readFile(settingsFile(), 'utf8')) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  await mkdir(path.dirname(settingsFile()), { recursive: true })
  await writeFile(settingsFile(), JSON.stringify(s, null, 2))
}

const CACHE_LIMIT_BYTES = 200 * 1024 * 1024

export async function ensureCacheDir(): Promise<string> {
  const dir = cacheDir()
  await mkdir(dir, { recursive: true })
  return dir
}

export async function cleanCache(): Promise<void> {
  try {
    const dir = cacheDir()
    const files = await readdir(dir)
    let total = 0
    const entries: { p: string; size: number; mtime: number }[] = []
    for (const f of files) {
      const p = path.join(dir, f)
      const s = await stat(p)
      total += s.size
      entries.push({ p, size: s.size, mtime: s.mtimeMs })
    }
    if (total <= CACHE_LIMIT_BYTES) return
    entries.sort((a, b) => a.mtime - b.mtime)
    for (const e of entries) {
      if (total <= CACHE_LIMIT_BYTES) break
      await rm(e.p, { force: true })
      total -= e.size
    }
  } catch {
    // cache cleanup is best-effort
  }
}
