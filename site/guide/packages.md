# Packages & `scrim.json`

A Scrim game package is a self-contained folder containing a validated `scrim.json` manifest plus any combination of server scripts, custom maps, static JSON data, shaders, audio/image assets, and Scrim Surface UI files.

## Folder Structure

```text
my-game/
├── scrim.json                  # Required package manifest
├── scripts/
│   ├── game.ts                 # Server-only entry script (never sent to clients)
│   └── helpers.ts              # Additional scripts or modules
├── maps/
│   └── arena.scrimmap.json     # Optional custom map authored in Map Editor
├── data/
│   ├── items.json              # Custom weapon/item variants
│   ├── models.json             # Custom 3D SDF models & PBR materials
│   ├── vfx.json                # Multi-layer VFX recipes
│   ├── teams.json              # Team name/color overrides
│   └── attributes.json         # Gameplay attribute tables
├── shaders/
│   └── noir.frag               # Custom WebGL2 post-processing fragment shader
├── assets/
│   ├── icon.png                # Package icon
│   ├── cover.png               # Package banner
│   └── sounds/
│       └── horn.ogg            # Custom sound clips
└── ui/
    ├── index.html              # Sandboxed Scrim Surface UI entry
    ├── hud.css                 # Stylesheets
    └── hud.js                  # Client UI script using window.ScrimUI
```

## Manifest Example

```json
{
  "id": "relic-rush",
  "title": "Relic Rush",
  "blurb": "Steal the opponent's relic across a neon courtyard with custom railguns and noir shaders.",
  "version": "1.0.0",
  "author": "Scrim Studio",
  "teams": ["raiders", "taskforce"],
  "relations": "versus",
  "map": "dust-yard",
  "defaultHour": 21.5,
  "defaultWeather": "mist",
  "bots": [4, 4],
  "maxPlayers": 16,
  "rules": {
    "infiniteAmmo": false,
    "friendlyFire": false
  },
  "modeOptions": {
    "scoreLimit": 5,
    "timeLimit": 480,
    "intermission": 10
  },
  "scripts": ["scripts/game.ts"],
  "data": {
    "items": "data/items.json",
    "models": "data/models.json",
    "vfx": "data/vfx.json"
  },
  "ui": {
    "entry": "ui/index.html",
    "hud": "replace",
    "hideHud": ["keys"],
    "crosshair": true
  }
}
```

## Standalone vs. `baseMode`

- **Standalone (Recommended — SDK v1.16+)**: Omit `"baseMode"`. Your package runs on the blank `"scripted"` runtime and configures teams via `"teams"` (`["raiders", "taskforce"]`, `["everyone"]`, etc.) and `"relations"` (`"versus"` or `"ffa"`).
- **Extending a Legacy Mode (Optional)**: Set `"baseMode": "tdm"` (or `"dm"`, `"strike"`, `"heist"`, etc.) if you want to mod an existing mode's native rules on top.

## Path & Security Rules

Scrim validates every path inside `scrim.json` at load time:

- All paths must be relative to the package root (no `..`, leading `/`, backslashes, or drive letters).
- `scripts/**` and `*.ts` / `*.js` files outside `ui/` are **strictly server-only** and automatically excluded from client `.scrimpack` bundles.
- Shaders must live directly under `shaders/*.frag`.
- UI files must live under `ui/` with safe web extensions (`.html`, `.css`, `.js`, `.svg`, `.png`, `.webp`, `.jpg`, `.woff2`, `.json`).
- Development files (`tsconfig.json`, `scrim.d.ts`) are ignored when packing `.scrimpack`.

See the complete [scrim.json Schema Reference](/reference/manifest) for every field and validation limit.
