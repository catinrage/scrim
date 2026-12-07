# PRISM // Visual & Surface Showcase

A full-stack reference custom game package on **Dust Yard** exercising every tier of Scrim's modding platform:

- **Scrim Surface (`ui/`)**: sandboxed HTML/CSS/TS tactical HUD with live 60 fps Canvas 2D radar, energy spectrum, FPS sparkline, 3D world-projected floating player/pylon tags & damage numbers, SyncTables inspector, and a 4-tab **PRISM Director Deck**.
- **3D Post-Processing, Atmosphere & Camera (`scripts/main.ts`)**: 9 live per-player vision presets (Cyberpunk, Sin City Noir grayscale, PS1 Pixelate, Toxic Vision, Thermal, Prism Acid, and 3 live GLSL shader presets) plus 12 real-time sliders including Camera Zoom, Camera Roll, and Shader Strength.
- **Custom GLSL Post Shaders (`shaders/*.frag`)**: `cel-noir.frag` (Sobel ink outlines + cel quantization), `sonar-pulse.frag` (expanding world-pulse tactical scan), and `vhs-crt.frag` (curved CRT glass, phosphor mask, VHS chromatic drift) — all statically validated by Scrim's shader validator.
- **Custom VFX & Persistent World Lights/Beams/Decals (`data/vfx.json`)**: multi-layer particle bursts, shockwaves, flashes, decals, crackling neon beams, and pulsing 3D point lights around Dust Yard.
- **Custom 3D SDF Weapons & Items (`data/models.json`, `data/items.json`)**: three procedural 3D SDF weapons (*Solar Prism Cannon*, *Void Railgun*, *Prism Katana*) packed dynamically into the WebGL2 model atlas, plus live bot squad command (`bot.*`).

## Try It

Copy this folder into your Scrim addons directory (`%APPDATA%\Scrim\addons\prism-showcase` on Windows, `~/.config/Scrim/addons/prism-showcase` on Linux), or open it directly in **Scrim Tools** / launch a headless server with:

```bash
bun run server --addon=examples/packages/prism-showcase --port=4477
```
