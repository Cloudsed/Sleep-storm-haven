# Storm Haven — 孤屿 · 雨夜

> *The world is loud. Rain washes it quiet.*

[中文文档](./README.md) · MIT License · Single-File Offline Web App · Three.js (WebGL2) + Web Audio API

![Upper Terrace — Glass Skylight & Corrugated Tin Roof](./preview/03-terrace.png)

**Storm Haven** is a first-person, real-time 3D rain-ambience & sleep sanctuary built with **Three.js** and the **Web Audio API**.  
Step onto a weathered wooden stilt cabin over a dark ocean, walk across a swaying rope bridge to a banana-leaf shelter and dry coastal sea cave, or climb up to the open second-floor terrace to compare rain hitting a **glass skylight** vs. a **corrugated tin roof** — all running locally in a single self-contained HTML file with zero external runtime requests.

---

## Screenshots

| Upper Terrace (Glass & Tin Pavilions) | Inside the Hearth |
| :---: | :---: |
| ![Upper Terrace](./preview/03-terrace.png) | ![Hearth](./preview/02-hearth.png) |

| Banana-Leaf Shelter & Rope Bridge | Tidal Shelter (Under-Deck Sandy Cove) |
| :---: | :---: |
| ![The Refuge](./preview/04-refuge.png) | ![Tidal Shelter](./preview/08-underdeck.png) |

| Woven Canopy (Stilt Cabin Panorama) | Woven Canopy (Cliffside Sea View) |
| :---: | :---: |
| ![Woven Canopy Cabin View](./preview/09-burlap.png) | ![Woven Canopy Sea View](./preview/09b-burlap-sea.png) |

| Reef Raft Cove (Inside Raft Sea View) | Reef Raft Cove (Looking Back at Cabin) |
| :---: | :---: |
| ![Reef Raft Sea View](./preview/10-raft-sea.png) | ![Reef Raft Cabin View](./preview/10b-raft-cabin.png) |

| Porch Umbrella | After the Rain & Sleep Mixer (`P`) |
| :---: | :---: |
| ![Umbrella](./preview/05-umbrella.png) | ![Dawn & Mixer](./preview/07-mixer.png) |

---

## Highlights

- **10 Interactive Weather & Location Scenes** (`1`–`0`):
  1. **Arrival (`夜雨孤岛`)** — Weathered stilt cabin, warm porch lantern, stormy waves & distant pulsing coastal lighthouse.
  2. **Hearth (`炉火之内`)** — Crackling wood stove, rain-streaked glass windows (press `E` to push them open and let the storm in).
  3. **Under the Umbrella (`伞下听潮`)** — Seated beneath the big porch umbrella watching Gerstner swells and foam-washed skerries.
  4. **The Abyss (`深渊之邻`)** — Deep night storm, distant thunder, and a subtle presence beneath the waves.
  5. **After the Rain (`雨霁`)** — Clearing sunrise skies, layered misty coastal mountain ridges, and silky sunlit water.
  6. **The Refuge (`岩下叶棚`)** — Cross the swaying rope bridge to a 3-tier sea-cliff refuge with banana-leaf thatch, movable stools, wind chimes, and a dry candlelit cave.
  7. **Upper Terrace (`二楼听雨台`)** — Climb the exterior wooden staircase to an open second-floor deck featuring both a **Glass Skylight Pavilion** and a **Corrugated Tin Roof Pavilion**.
  8. **Tidal Shelter (`桩下沙湾`)** — Descend the coastal wooden staircase from the west deck gate down to a dry sandy beach beneath the stilt cabin, backed by protective basalt rocks and overlooking open rain-lashed sea waves.
  9. **Woven Canopy (`麻布观雨台`)** — Walk straight out of the banana-leaf shelter along a widened boardwalk & staircase up to the expanded 2nd-floor boulder terrace with a stretched coarse burlap cloth canopy, low wooden railings, central tea table & warm lantern, and twin panoramic seats (one overlooking the entire lit stilt cabin, one facing the wide open stormy sea).
  10. **Reef Raft Cove (`礁湾木筏`)** — Descend the 2-flight driftwood staircase from the banana-leaf shelter down to a fine-sand cove ringed by dark half-submerged volcanic reefs, where an artisanal hand-lashed log & bamboo fishing raft with wooden-pole canvas rain canopy, knotted fishnet, bamboo fish trap, rod, bucket, and warm hanging lantern is moored to a boulder (walk aboard via gangplank with 3 selectable seats: shore shelter, raft sea view, and raft cabin view).
- **Spatial Material-Aware Rain Acoustics**:
  - **Reef Raft Cove Mix**: Layered real CC0 canvas + tarpaulin rain-awning impacts + close reef/sea-surface water rain splatter, dynamically balanced between shore shelter, seaward reef view, and bay cabin view.
  - **Woven Burlap Canopy Mix**: Real CC0 woven-cloth rain overhead (lead) + wet basalt boulder raindrop splatters (secondary) + quiet distant sea surf.
  - **Under-Deck Tidal Cove Mix**: Open-ocean & shallow shoreline water-splatter rain (lead) + overhead wooden deck planks + 4-tap diffused coastal basalt rock echo.
  - Distinct pure-broadband acoustics for cabin roof, glass skylight, corrugated tin, banana leaves, porch umbrella, handheld umbrella (`G`, gated by real 3D rain occlusion so it stays silent under roofs/indoors), and sea cave drips.
- **Built for Sleep & Low-Power Background Listening**:
  - **Soundscape & Sleep Drawer (`P`)**: 6 curated sleep presets + 7 independent stems (Rain, Surface Impacts, Warmth/Tone, Sea & Wind, Hearth Fire, Distant Thunder, Spatial Reverb).
  - **Auto-Fade Sleep Timer**: 15 / 30 / 45 / 60 / 90 minutes with a gentle 60-second audio + visual fade-out.
  - **Night Dim Mode (`N`)**: Dims screen brightness for dark bedrooms.
  - **Background Audio-Only Mode (0% GPU)**: Switching away from the window, minimizing, or locking the screen halts 3D WebGL rendering completely while keeping native Web Audio and the sleep timer running smoothly.
  - **Pre-warmed Boot Progress Bar**: Async texture staging, GPU shader warmup, and off-gesture audio buffer pre-baking deliver instant, stutter-free entry.

---

## Quick Start

### Option 1: Single-File Offline Build (No Install)
Download the latest archive from [Releases](../../releases) and double-click `StormHaven.html` in Chrome or Edge.

### Option 2: Run / Build from Source
```bash
pnpm install
pnpm dev            # Local dev server at http://127.0.0.1:5173
pnpm build          # Standard build -> dist/
pnpm build:single   # Single-file offline bundle -> dist-single/index.html
```

---

## Controls

| Key | Action |
| --- | --- |
| `W A S D` | Walk across the porch, coastal beach stairs, sandy cove, upper terrace, rope bridge, cliffs & cave |
| `Mouse / Drag` | Look around (`Esc` releases pointer lock) |
| `Space` / `C` | Jump / Crouch |
| `E` | Sit / Stand, open/close windows, carry stools, toggle lantern, chime, collect shells |
| `U` | Open / close the large porch umbrella |
| `G` | Open / close your handheld personal umbrella (only plays rain hits when exposed) |
| `P` | Toggle Soundscape Mixer & Sleep Timer drawer |
| `N` | Toggle Night Dim Mode |
| `F` / `Shift+F` | Toggle Flashlight / Fullscreen |
| `L` | Toggle cabin oil lamp |
| `1` – `0` | Switch between the 10 scenes |
| `H` | Hide / show HUD |
| `M` | Mute / unmute audio |
| `Hold Alt` | Temporarily show cursor to click UI |

---

## Swapping in Your Own Real Rain Recordings

Use the included helper script (`ffmpeg` required) to trim, high-pass, loudness-normalize, and inline your own `.wav` / `.mp3` / `.flac` field recordings into `src/audio/cc0-samples.js`:

```bash
node scripts/replace-custom-audio.mjs --tin ./my-tin.wav --glass ./my-glass.wav
pnpm build && pnpm build:single
```

---

## Credits (CC0 1.0 Public Domain Assets)

All 3D geometry, GLSL shaders, procedural textures, and core soundscapes are generated at runtime. A small set of CC0 1.0 field textures are inlined offline:
- **BigSoundBank (CC0 1.0)**: Rain Under an Umbrella (`2679`, Pierre SIBANARCO), Rain on Plastic Tarpaulin (`1292`, Joseph SARDIN), Rain on Stone/Concrete (`1289`, Joseph SARDIN).
- **Freesound (CC0 1.0)**: Rain Medium on Leaves Soft Splatty (`451154`, kyles), Heavy Rain on Skylight Window (`718977`, clement.bernardeau), Rain on Tin Shed Roof (`771981`, Sassaby), Rain on Tin Roof (`521773`, MrFossy), Rain on Canvas Tent (`317452`, timsc).
- **Poly Haven (CC0 1.0)**: Coastal Rock PBR detail maps (`coast_sand_rocks_02`, Rob Tuytel).

---

## License

Released under the [MIT License](./LICENSE).
