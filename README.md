# LILIUM

**Procedural 3D botanical sculpture rendered through a real-time WebGL2 GPU ASCII pipeline.**

Built by [ryo-builds](https://github.com/ryo-builds) · **Live Demo:** [ryo-builds.github.io/lilium](https://ryo-builds.github.io/lilium/)

```text
                        . : + * % @ % * + : .
                    . : ~ = x # & @ & # x = ~ : .
                      ' . ; + x X # X x + ; . '
                          . : + * x * + : .
                             \  | |  /
                              \ | | /
                        _ . - ~ | | ~ - . _
                     . '      / | | \      ' .
                             /  | |  \
                                | |
    lilium // 18 procedural stems · glsl es 3.00 · zero dependencies
```

---

## Overview

**Lilium** is not a pre-rendered loop or a flat luminance filter slapped onto a video. Every frame constructs and animates an 18-flower *Lilium* bouquet in true 3D space on the GPU, shades it with subsurface scattering and studio rim lighting into a Multiple Render Target (MRT) framebuffer, and translates the scene into crisp, directional monospace typography in a single fullscreen fragment pass.

Zero external libraries. Zero build tools. Five plain-text files totaling ~110 KB.

### Key Capabilities

- **Analytical Bud-to-Bloom Kinematics:** Six-tepal corollas (three outer sepals staggered ahead of three inner petals) unpeel from sealed ovoid buds into reflexed Oriental stars via 10-step arc-length-preserving midpoint integration in the vertex shader.
- **Botanical Anatomy:** Cubic Bezier pedicels, golden-angle spiral cauline leaves with transverse V-fold geometry, basal sword foliage, curved stamen filaments, cross-mounted bilobed pollen anthers, a central style with a three-lobed stigma, and cellular papillae freckling.
- **Synchronized Wind Field:** Identical harmonic wind displacement runs across CPU anchor matrices and GPU vertex shaders so flower receptacles and cauline leaves stay welded to swaying stem tips.
- **Edge-Aware GPU ASCII Compositor:** Combines a 16-character perceptual luminance ramp (`.,:;-~+=*xX%#&@`) with 6 directional contour and spark glyphs (`| / - \ * +`), screen-space 3D depth crevice occlusion, ordered 2x2 Bayer micro-dithering, and optical phosphor bloom.
- **Three Inspection Modes:** Switch live between pure `ascii`, `hybrid` (ASCII composited over dimmed 3D shading), and raw `botanical` 3D geometry.

---

## Rendering Pipeline

```mermaid
flowchart LR
    subgraph CPU["CPU Choreography (botany.js + engine.js)"]
        RNG["Mulberry32 PRNG (Seed 20261127)"] --> ARR["18 Bezier Stems, 92 Leaves, 260 Motes"]
        ARR --> MAT["Orthonormal Head Matrices + Orbit Camera"]
    end

    subgraph PASS1["Pass 1: Offscreen WebGL2 MRT FBO"]
        MAT --> VS["Parametric Vertex Shaders (Unfurling + Wind)"]
        VS --> FS["Botanical Fragment Shaders (Key/Rim + SSS)"]
        FS --> C0["Attachment 0: Linear RGB + Coverage"]
        FS --> C1["Attachment 1: View Normal, Depth, Material ID"]
    end

    subgraph PASS2["Pass 2: Edge-Aware ASCII Shader"]
        C0 --> SUB["3x3 Sub-Cell Supersampler + Phosphor Bloom"]
        C1 --> OCC["Depth Crevice Occlusion + Sobel Gradient"]
        ATLAS["2x Oversampled Monospace Glyph Atlas"] --> COMP["Directional Stroke vs. Bayer Ramp Selector"]
        SUB --> COMP
        OCC --> COMP
        COMP --> OUT["Final Viewport Frame"]
    end
```

---

## Quick Start

Because the project uses standard classic scripts (`defer`) and generates its glyph texture atlas procedurally at runtime, there is **no bundler, package manager, or build step**, and no CORS restriction on local textures.

### 1. Run Online

Open the live GitHub Pages deployment directly in any WebGL2-capable desktop or mobile browser:

**[https://ryo-builds.github.io/lilium/](https://ryo-builds.github.io/lilium/)**

### 2. Run Locally

Clone the repository:

```bash
git clone https://github.com/ryo-builds/lilium.git
cd lilium
```

**Direct launch (fastest):**
Open `index.html` directly in Chrome, Edge, Firefox, or Safari:

```powershell
# Windows PowerShell
Start-Process .\index.html
```

```bash
# macOS
open index.html

# Linux
xdg-open index.html
```

**Optional local static server:**
If you prefer serving over `localhost` during shader or geometry edits:

```bash
# Python 3
python -m http.server 8080

# Node.js (no install required)
npx serve .
```

Then visit `http://localhost:8080`.

---

## Controls & Shortcuts

### Pointer & Touch

| Input | Action |
| :--- | :--- |
| **Left-drag / Single-finger drag** | Orbit 360 degrees around the bouquet (pauses auto-turntable) |
| **Pointer hover** | Shifts studio key-light angle across petals |
| **Scroll wheel / Two-finger pinch** | Smooth dolly zoom in and out |
| **Double-click** | Reset camera framing and resume gentle turntable orbit |
| **Bottom timeline scrubber** | Scrub directly between emerging stems (`0%`) and full bloom (`100%`) |

### Keyboard

| Key | Action |
| :--- | :--- |
| `Space` | Pause or resume growth and wind simulation |
| `R` | Replay the full 7.2-second emergence and bloom choreography from `0%` |
| `1` – `4` | Select cultivar palette directly (`heirloom`, `casablanca`, `stargazer`, `nocturne`) |
| `G` | Cycle ASCII character grid density (`fine` -> `medium` -> `macro`) |
| `V` | Cycle render view (`ascii` -> `hybrid` -> `botanical`) |
| `H` | Hide or restore all HUD chrome for clean fullscreen capture |
| `Arrow Keys` | Orbit camera yaw and pitch |
| `+` / `-` | Zoom camera in or out |

---

## Palettes, Grids & View Modes

### Curated Cultivar Palettes

| Key | Palette | Botanical Profile |
| :--- | :--- | :--- |
| `1` | `heirloom` | Mixed Stargazer crimson, Sorbonne rose, Casablanca ivory, saffron gold, ruby, and coral |
| `2` | `casablanca` | Pure Oriental white tepals paired with blush-pink accents and chartreuse nectar stars |
| `3` | `stargazer` | Deep magenta-crimson blades edged in crisp white margins with dense dark papillae spots |
| `4` | `nocturne` | Moonlit slate-ivory and silver-jade cultivars with pale gold anthers over cool foliage |

### Grid Densities & Render Modes

- **Grid presets (`G`):** `fine` (`5x9` CSS px), `medium` (`7x12` CSS px), and `macro` (`10x17` CSS px), automatically scaled for device pixel ratio (up to `2x` DPR) and narrow portrait viewports.
- **View modes (`V`):**
  - `ascii` — Pure monochrome-grid glyph masks tinted with soft-knee tone-mapped botanical pigment.
  - `hybrid` — Crisp ASCII characters layered above a darkened silhouette of the underlying 3D render.
  - `botanical` — Raw 3D procedural geometry and GLSL lighting before ASCII quantization.

---

## Project Structure & Customization

```text
lilium/
├── index.html   # Minimal viewport stage, accessible HUD controls, metadata
├── styles.css   # Obsidian dark UI styling, idle chrome fade, responsive layout
├── botany.js    # Mulberry32 PRNG, 9 cultivars, 4 palettes, Bezier stems, VAO builders
├── shaders.js   # GLSL ES 3.00 vertex/fragment shaders + edge-aware ASCII compositor
├── engine.js    # WebGL2 MRT pipeline, 2x glyph atlas generator, orbit camera, input loop
└── LICENSE      # MIT License
```

### Tweaking Parameters

- **Change bouquet arrangement seed:** Edit `createRng(20261127)` inside `buildBouquetArrangement()` in `botany.js` to regenerate stem curves, basal leaf rings, and spiral phyllotaxis angles.
- **Add or tune cultivars:** Modify `CULTIVARS` and `PALETTES` in `botany.js` (`throat`, `mid`, `edge`, `spot`, `anther`, `spotDensity`, and `reflex` curl intensity).
- **Customize ASCII character sets:** Edit `RAMP_GLYPHS` or `EDGE_GLYPHS` near the top of `engine.js`. The 2D canvas glyph atlas automatically resizes and re-uploads on startup.
- **Adjust bloom speed:** Change `durationSec: 7.2` inside `state` in `engine.js`.

---

## Accessibility & Performance Notes

- **Reduced Motion:** Honors `prefers-reduced-motion: reduce` at startup and live via `matchMedia` — skipping introductory motion to `100%` bloom, disabling auto-orbit, and attenuating wind sway.
- **Zero-Allocation Render Loop:** Typed-array matrices and flower state slots are preallocated once at initialization; the render loop pauses automatically when the browser tab is backgrounded (`visibilitychange`) or when paused with a settled camera.
- **Requirements:** Any modern browser with **WebGL2** (`#version 300 es`) support. Displays a clean fallback notice if WebGL2 is unavailable.

---

## License

Released under the [MIT License](./LICENSE). Created by [ryo-builds](https://github.com/ryo-builds).
