# `scrim.json` Manifest Schema

Every Scrim game package has a `scrim.json` manifest at its root (max `64 KB`, strict JSON with prototype-pollution protection).

## Full Field Reference

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `title` | `string` (1..48 chars) | **Yes** | Display title shown in menus and server browsers |
| `id` | `string` (`/^[a-z0-9][a-z0-9._-]{0,63}$/`) | No | Package identifier (defaults to sanitized folder name) |
| `blurb` | `string` (<= 160 chars) | No | Short one-line description |
| `version` | `string` (<= 24 chars) | No | Semver string (default `"1.0.0"`) |
| `author` | `string` (<= 48 chars) | No | Author or studio name |
| `baseMode` | `string` | No | Underlying mode id — **omit to run on the blank `"scripted"` runtime** |
| `teams` | `string[]` (1..8 team ids) | No | Team definitions in play (e.g. `["raiders", "taskforce"]`, `["everyone"]`) |
| `relations` | `"versus" \| "ffa"` | No | Initial team hostility matrix (`"ffa"` makes everyone hostile to all) |
| `map` | `string` | No | Built-in map id (`"dust-yard"`, `"dust-valley"`, etc.) or package map path (`"maps/arena.scrimmap.json"`) |
| `defaultHour` | `number` (`0..24`) | No | Opening time of day |
| `defaultWeather` | `WeatherKind` | No | `"clear"`, `"windy"`, `"mist"`, `"rain"`, `"storm"`, `"snow"`, `"blizzard"` |
| `bots` | `number[]` (sum <= 64) | No | Default bot seats per team (e.g. `[4, 4]`) |
| `maxPlayers` | `integer` (`1..64`) | No | Maximum concurrent players |
| `rules` | `Partial<SimRules>` | No | Initial sim rule overrides (`infiniteAmmo`, `friendlyFire`, `building`, `tools`, `fogOfWar`, etc.) |
| `modeOptions` | `Record<string, number>` (<= 32) | No | Default numeric knobs read via `match.option(key)` (`scoreLimit`, `timeLimit`, `intermission`, `rounds`, etc.) |
| `scripts` | `string \| string[]` (<= 16) | No* | **Server-only** `.ts` / `.js` entry files (strictly stripped from client `.scrimpack`) |
| `data` | `PackageDataRefs` | No | `{ attributes?, teams?, items?, models?, vfx? }` — relative `.json` paths |
| `assets` | `PackageAssetRefs` | No | `{ icon?, cover?, sounds?: Record<key, path> }` — `.png`/`.webp`/`.jpg` and `.mp3`/`.ogg`/`.wav` (<= 64 sounds) |
| `ui` | `PackageUiRefs` | No | `{ entry?, hud?, hideHud?, crosshair? }` — Scrim Surface UI configuration |

::: info At Least One Component Required
A package must declare at least one of: `scripts`, `baseMode`, a custom `.scrimmap.json` `map`, `data`, `rules`, or `ui`.
:::

## `ui` Block Reference

```json
"ui": {
  "entry": "ui/index.html",
  "hud": "replace",
  "hideHud": ["radar", "keys"],
  "crosshair": false
}
```

- **`entry`**: HTML entry path inside `ui/` (optional when using `hud: "default"` or `"none"`).
- **`hud`**: `"default"` | `"replace"` | `"overlay"` | `"none"`.
- **`hideHud`**: Up to 16 section names (`"matchbar"`, `"vitals"`, `"arms"`, `"radar"`, `"killfeed"`, `"scoreboard"`, `"keys"`, `"hint"`, `"channel"`, `"respawn"`, `"banner"`).
- **`crosshair`**: `true` (show zero-latency native cursor crosshair) or `false` (hide crosshair).

## Launching Packages

| Context | Command / URL |
| --- | --- |
| Browser / Dev server (first-party game) | `http://localhost:4433/?game=ctf&limit=5` |
| Dedicated server (first-party game) | `bun run server --port=4477 --game=ctf --bots=3v3` |
| Dedicated server (custom folder package) | `bun run server --port=4477 --addon=my-game` |
| Desktop client (local folder package) | Place in `%APPDATA%\Scrim\addons\my-game\` and launch from **Play → Custom** |
