# Example: PRISM Visual & Surface Showcase

The shipped `examples/packages/prism-showcase/` package demonstrates every client-facing visual & UI pillar working together inside a single `.scrimpack`:

- **Custom 3D SDF Weapons** (`data/models.json` + `data/items.json`): *Prism Katana*, *Void Railgun*, and *Solar Prism Cannon* with spinning rings, pulsing cores, and animated recoil slides.
- **Custom Multi-Layer VFX & Dynamic Lights** (`data/vfx.json` + `vfx.*`): neon shockwaves, beam tethers, and colored point lights.
- **3 Live GLSL Post-Processing Shaders** (`shaders/`):
  - `cel-noir.frag` — High-contrast comic ink outlines with selective crimson/cyan color pop
  - `sonar-pulse.frag` — Sweeping radial holographic sonar wave with 4-tap edge detection
  - `vhs-crt.frag` — Curved glass barrel distortion, chromatic aberration, tracking jitter, and phosphor scanlines
- **Full Scrim Surface Control Panel (`ui/`)**: Interactive toggle deck letting players live-switch shaders, post grades, custom weapons, and bot squad orders via `ScrimUI.send(...)` → `ui.on(...)`.

## Manifest (`examples/packages/prism-showcase/scrim.json`)

```json
{
  "id": "prism-showcase",
  "title": "PRISM // Visual & Surface Showcase",
  "version": "1.0.0",
  "map": "dust-yard",
  "bots": [4, 4],
  "defaultHour": 21.5,
  "defaultWeather": "clear",
  "rules": {
    "infiniteAmmo": true,
    "fogOfWar": false
  },
  "data": {
    "attributes": "data/attributes.json",
    "teams": "data/teams.json",
    "items": "data/items.json",
    "models": "data/models.json",
    "vfx": "data/vfx.json"
  },
  "ui": {
    "entry": "ui/index.html"
  },
  "scripts": ["scripts/main.ts"]
}
```

## Live Shader Switching Pattern

```ts
// scripts/main.ts
import { graphics, tables, ui } from "scrim";

const SHADERS = new Set(["cel-noir", "sonar-pulse", "vhs-crt"]);

ui.on("setShader", (who, payload) => {
  const id = typeof payload === "string" ? payload : "";
  if (id === "" || id === "off") {
    graphics.setShaderFor(who, null);
    tables.setFor(who, "prism", "shader", "off");
    return;
  }
  if (SHADERS.has(id)) {
    graphics.setShaderFor(who, id, { uPower: 1.0 });
    tables.setFor(who, "prism", "shader", id);
  }
});
```

Browse the full source in [`examples/packages/prism-showcase/`](https://github.com/catinrage/scrim/tree/main/examples/packages/prism-showcase).
