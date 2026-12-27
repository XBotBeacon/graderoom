# graderoom

A local, privacy-first, non-destructive photo editor tuned for automotive
photography. Electron + React + TypeScript with a real GPU color pipeline
(WebGL2, half-float, linear-light) and a set of tasteful presets built for a
cool metallic gray car in the city.

Your media never leaves your machine **except** the optional AI helpers
(subject mask / denoise / upscale), which call the Replicate API only when you
explicitly click them and only after you add an API token.

---

## What's inside

**Quality foundation**
- WebGL2 pipeline in **RGBA16F** textures. Scene-referred math (white balance,
  exposure) is done in **linear light**; display-referred controls (tone
  regions, contrast, curves, HSL, grading) in sRGB-gamma, matching Lightroom's
  calibration. Output is sRGB with correct gamma + triangular dither, so the
  car's metallic gradients and skies don't band.
- **RAW is first-class** (16-bit): CR2, CR3, NEF, ARW, RAF, RW2, DNG via
  `libraw-wasm`. Also JPEG, PNG, WebP, TIFF (via `sharp`) and HEIC (via
  `heic-decode`).
- **Proxy editing**: you edit a downscaled proxy in real time; the full
  pipeline runs at full resolution only on export.

**Editing pipeline** (all real GPU ops, live)
- White balance (Temp/Tint + neutral eyedropper)
- Tone (Exposure EV, Contrast, Highlights, Shadows, Whites, Blacks)
- Presence (Texture, Clarity, Dehaze, Vibrance, Saturation) — clarity is
  halo-suppressed and gentle
- Tone curve: RGB master + per-channel R/G/B point curves (monotone cubic) and
  a parametric region mode
- Color mixer / HSL: 8 bands (Red…Magenta) × Hue/Sat/Lum
- Color grading: 3-way (Shadows/Midtones/Highlights) with Hue/Sat/Lum, Blending
  and Balance
- Detail: Sharpening (amount/radius/detail/masking) + Noise Reduction (luma/color)
- Effects: post-crop Vignette + Film Grain
- Geometry: crop with aspect presets (1:1, 4:5, 16:9, 3:2…), straighten,
  rotate, flip
- Local masks: **Radial** and **Linear gradient**, each carrying its own full
  local-adjustment set, plus an optional **AI subject** mask

**Workflow**
- Presets panel with the 7 built-in automotive looks, a per-preset **Strength**
  slider (0–100%), live thumbnails, save/organize custom presets, import/export
  JSON
- Copy / Paste / **Sync** selected sections between photos
- **Batch** apply + batch export
- Histogram with clipping warnings; **before/after** full + split
- Export JPEG/PNG/WebP/TIFF, resize (long-edge/percent), output sharpening,
  sRGB, keep/strip metadata, optional text watermark
- **LUT export**: bake the color grade into a 33³ `.cube` 3D LUT for video
- Undo/redo, per-image autosave, filmstrip

---

## Run it — macOS (development, now)

```bash
cd graderoom
npm install            # pulls macOS native binaries (sharp, etc.)
npm run verify-setup   # confirms decoders + prints platform
npm run dev            # launches the Electron app
```

`npm run dev:web` runs a browser-only build (no Electron) for quick UI/pipeline
work — RAW/HEIC/AI need the desktop app, but JPEG/PNG editing works in the browser.

### First edits
1. **Open folder** (or **Open photos**) and pick any folder of photos.
2. Click a photo in the filmstrip. It loads onto the GPU proxy.
3. **Presets tab** → click a look (e.g. *Brooklyn Concrete*), drag **Strength**,
   **Apply**. Every slider stays editable afterward.
4. **Edit tab** → fine-tune any slider. Double-click a slider label to reset it.
5. **Masks tab** → **+ Radial**, drag it over the car, push Exposure/Clarity to
   pop it.
6. Cmd-click more photos in the filmstrip → **Copy / Sync…** → copy sections
   from the current photo and sync them onto the selected ones.
7. **Export…** (enable Batch when multiple are selected) or **Export LUT**.

---

## Run it — Windows

The WebGL pipeline is identical across OSes. Only the **native decode modules**
are platform-specific, so re-install to fetch Windows binaries:

```bat
cd graderoom
npm install            REM re-fetches sharp/libraw-wasm Windows binaries
npm run verify-setup   REM should print "win32 x64" and "All decoders available"
npm run dev            REM run the app
npm run package:win    REM build an installer with electron-builder
```

Notes for Windows:
- If `verify-setup` reports a decoder `FAILED`, delete `node_modules` and the
  `package-lock.json`, then `npm install` again so the correct prebuilt binary
  is downloaded.
- `sharp` ships prebuilt Windows binaries; no build tools needed in the common case.
- `libraw-wasm` is WebAssembly (portable) and runs in the renderer process, so
  it needs no per-OS binary — but it still requires a working `npm install`.
- All paths use `path.join` / POSIX-safe handling and `.gitattributes` pins LF,
  so the repo behaves the same on both OSes. Proxy/thumbnail cache lives in the
  per-OS temp dir and is trimmed on quit.

---

## Optional AI helpers

Add a Replicate token in **⚙ Settings**. Then:
- **Masks tab → + AI subject** creates a mask from an automatic car/subject
  cut-out; it carries local adjustments like any other mask.
- **AI tab → Denoise / Upscale 2×/4×** write a new file next to the original.

These are the only features that send an image off your machine, and only on an
explicit click. Core editing never requires them. Default models are editable in
Settings (`851-labs/background-remover`, `nightmareai/real-esrgan`,
`megvii-research/nafnet`). Run AI on a rendered file (JPEG/PNG/HEIC), not RAW —
export the RAW first.

---

## Presets

Built-in, editable, all Strength-aware, tuned on a real gray-car sample so they
read as intended without over-processing:

| Preset | Intent |
|---|---|
| **Brooklyn Concrete** | Signature moody cool urban; cool shadows reveal metallic flake |
| **Golden Hour Chrome** | Warm sunset, teal & orange cinematic split |
| **Blue Hour Moody** | Deep cool twilight |
| **Neon Nights** | Night city, magenta–cyan, punchy |
| **Clean Commercial** | Bright, accurate dealership/ad look |
| **Matte Editorial** | Faded film, lifted blacks, grainy |
| **Mono Street** | Dramatic B&W with darkened sky |

A LUT captures **color/tone only** (WB, tone, curve, HSL, grading) — not
spatial effects (clarity, texture, grain, vignette, masks). The app says so in
the status bar when you export one.

---

## Architecture

```
src/main/        Electron main: file dialogs, sharp/HEIC decode, export, LUT save,
                 per-image edit persistence, AI (Replicate) calls, cache cleanup
src/preload/     Typed contextBridge (window.gr)
src/renderer/
  src/engine/    WebGL pipeline: gl helpers, shaders, curve LUT baker,
                 render graph (pipeline.ts), RAW decode (decodeRaw.ts, renderer-side)
  src/state/     Edit model (types), presets, zustand store (undo/history/sync)
  src/components/ React UI (panels, viewer, masks, presets, dialogs, histogram)
```

RAW is decoded in the **renderer** because `libraw-wasm` runs its decoder in a
browser Web Worker (unavailable in the Node main process); the main process just
serves the file bytes.

## Verified on macOS

- `npm run verify-setup` → `darwin arm64`, sharp (libvips 8.18.3), libraw-wasm,
  heic-decode all OK.
- Native HEIC decode of a real 3024×4032 sample confirmed.
- The full WebGL pipeline was driven against a real gray-car photo: all 7
  presets render (measured distinct, tasteful color shifts — cool presets go
  cool, Mono Street is a clean saturation-0 B&W), the Strength ramp is smooth, a
  radial mask composites, tone curves apply, the histogram computes, and a 33³
  `.cube` LUT (35937 entries) bakes with a valid header.
```

## Who wrote what

I designed graderoom: the feature set, the presets tuned on my own car photos, and what "good" looks like. I directed AI coding assistants (Claude and Codex), which wrote most of the TypeScript and shader code from my specs, and I tested every change. It's a work in progress.
