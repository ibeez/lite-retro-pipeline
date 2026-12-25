# lite-retro-pipeline

A lightweight, zero-dependency **1974 4-drum offset press** motion & poster engine in plain HTML/JS + WebGL1, paired with a deterministic headless-Chrome MP4/PNG exporter.

Everything renders onto warm cotton paper (`#F5F2EC`) with four multiply-overprinted spot ink drums (coral, sky blue, seafoam-stone, press slate — never `#000000`), engraved diagonal printlines + micro-ASCII shadows, physical drum misregistration, and fixed, predictable press defaults.

## What's Inside

- **`lib/press.js`** — 4-drum cotton-paper press simulation, 6 fixed paper/ink stocks, beat-reactive drum slip physics, press proof crop/registration chrome, and 1-click PNG plate snapshots.
- **`lib/gl3d.js`** — Zero-dependency WebGL1 hardware Z-buffer 3D lithograph renderer (`sphere`, `dome`, `torus`, `cylinder`, `cone`, `pyramid`, `box`, `arch`, `boid`) with depth pre-pass occlusion, smooth 3-tone shading, printlines/micro-ASCII fragments (`hybrid`, `printlines`, `ascii`), and planar floor shadows.
- **`lib/stage2d.js`** — 2D press stage (`circle`, `semicircle`, `wedge`, `rect`, `pill`, `ring`, `polygon`, `stripes`, `gridDots`, `cross`, `barChart`), 2D parallax camera, Swiss/IBM kinetic typography, Technical Schematic Kit (`circuit` with traveling pulses, `node`, `oscilloscope`, `plot`, `dial`), and coupled 2D BOIDS.
- **`lib/boids.js`** — Coupled 3D Reynolds BOIDS flock with obstacle avoidance and beat-scatter shockwaves.
- **`lib/plaques.js`** — 12 rounded-corner Ron Cobb / NASA semiotic badges with paper-knockout icons, flat 2D datums, and transparent PNG diagram glazing.
- **`lib/ascii.js`** — IBM Menlo teleprinter readout blocks (with optional beat-synced reveal) and word-filled ASCII shapes.
- **`lib/footage.js`** — Offset-printed video plate (2-ink halftone OR 4-drum Menlo ASCII rotoscope).
- **`lib/engine.js`** — Declarative `RetroEngine.mount(spec)` runtime, interactive preview toolbar, and deterministic headless-Chrome export loop.
- **`tools/render.py`** — CLI for live preview, deterministic H.264 MP4 export, high-res PNG posters, spectral-flux beat detection, and footage stitching.
- **`tools/score.py`** — Optional pure-numpy procedural reel scorer (walking upright bass, syncopated piano vamp, marimba/bell, and frame-locked percussive cues).
- **`examples/`** — Four ready-to-open pieces:
  - `examples/gallery.html` — Live Specimen Wall
  - `examples/demo-3d.html` — Solid 3D + coupled BOIDS reel
  - `examples/demo-2d.html` — 2D Kandinsky press + Technical Schematic Kit reel
  - `examples/demo-poster.html` — 8.5×11 Letter print poster

## Quick Start

### 1. Preview right in Chrome (no build step, no server required)

Double-click any file in `examples/`, or open from your terminal:

```bash
open -a "Google Chrome" examples/gallery.html
open -a "Google Chrome" examples/demo-3d.html
open -a "Google Chrome" examples/demo-2d.html
open -a "Google Chrome" examples/demo-poster.html
```

Use the bottom toolbar to toggle **Format** (`square`, `reel`, `vertical`, `wide`, `poster`, `spread`), **Layout** (`full` / `sheet`), **Shade** (`hybrid`, `printlines`, `ascii`), **Stock** (6 fixed paper stocks), **Smooth 30/60 vs 12fps Press**, **Slip**, **Beat Kick**, or **Snap Plate** to download a PNG straight from the browser.

### 2. Export deterministic MP4s and high-res PNG posters

Requires **Google Chrome** (or Chromium, override via `RETRO_CHROME=/path/to/chrome`) and **ffmpeg** (`brew install ffmpeg`).

```bash
# Serve locally and open in your default browser
python3 tools/render.py preview examples/demo-3d.html

# Export a 10s 30fps H.264 MP4 reel
python3 tools/render.py export examples/demo-3d.html \
  --out demo-3d.mp4 --format reel --duration 10

# Stepped 12fps print-sheet cadence packed into 30fps CFR MP4
python3 tools/render.py export examples/demo-2d.html \
  --out demo-2d.mp4 --format reel --duration 10 --sheet-fps 12

# Export a crisp 1650x2100 (8.5x11) PNG poster
python3 tools/render.py poster examples/demo-poster.html \
  --out poster.png --format poster
```

Optional audio & beat sync (`pip install numpy` for `beats` and `score.py`):

```bash
# Compute kick/snare beat timestamps from any audio file
python3 tools/render.py beats track.mp3 --out beats.json

# Export MP4 with audio track muxed in
python3 tools/render.py export examples/demo-3d.html \
  --out demo-3d.mp4 --format reel --duration 10 --audio track.mp3 --audio-start 0
```

## Writing Your Own Piece

Drop a new `.html` file anywhere inside the repo (or copy one from `examples/`), include the scripts you need, and call `RetroEngine.mount({...})`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>My Piece</title>
  <script src="../lib/press.js"></script>
  <script src="../lib/gl3d.js"></script>
  <script src="../lib/engine.js"></script>
</head>
<body>
<script>
RetroEngine.mount({
  slug: "my-piece",
  specLabel: "PLATE 01 · STUDY",
  format: "square",       // square | reel | vertical | wide | poster | spread
  shading: "hybrid",      // hybrid | printlines | ascii
  variantIdx: 0,          // 0..5 fixed paper stocks
  duration: 8.0,
  misreg: 1.7,
  shapes: (t) => [
    { type: "sphere", r: 2.0, pos: [0, 3.0, 0], drum: "red" },
    { type: "torus",  majorR: 3.4, minorR: 0.36, pos: [0, 3.0, 0], rot: [0.6, t * 0.6, 0], drum: "blue" },
  ],
});
</script>
</body>
</html>
```

### Spec Options Cheat Sheet

| Option | Purpose |
|---|---|
| `format` | `"square"` (1080×1080), `"reel"` (1080×1350), `"vertical"` (1080×1920), `"wide"` (1920×1080), `"poster"` (1650×2100), `"spread"` (2550×1650) |
| `layout` | `"full"` (full-bleed plate) or `"sheet"` (centered square frame) |
| `shading` | `"hybrid"` (printlines + micro-ASCII shadows), `"printlines"`, or `"ascii"` |
| `variantIdx` | Fixed paper/ink stock `0`..`5` (`Cotton Press`, `Warm Sand`, `1974 Bell Labs`, `Warm Archival`, `Cool Drafting`, `Sun-Faded Proof`) |
| `misreg` | Physical drum slip in px (default `1.7`) |
| `smooth` / `sheetFps` | `true` for fluid 30/60fps with 10fps paper tooth, or `false` + `sheetFps: 12` for stepped sheets |
| `static` / `posterTime` | Set `static: true` for print posters |
| `shapes` / `camera` / `boids` | WebGL 3D solids (`sphere`, `dome`, `torus`, `cylinder`, `cone`, `pyramid`, `box`, `arch`), orbit/custom camera, and coupled 3D BOIDS |
| `shapes2d` / `schematics` / `type2d` / `boids2d` / `camera2d` | 2D press primitives, circuits/nodes/oscilloscopes/plots/dials, Swiss kinetic type, and 2D BOIDS |
| `datums` / `plaques` / `ascii` / `plates` / `footage` | 2D background datums, semiotic plaques, teleprinter blocks, glazed PNG overlays, and offset-printed video |
| `customDraw(ctx, info)` | Escape hatch to draw directly onto the canvas |
| `chrome` / `sheetCounter` / `footer` | Toggle proof chrome (`true`), `SHEET #` counter (`true`), or pass an optional custom `footer: "your-credit"` string (blank by default) |

## License

MIT
