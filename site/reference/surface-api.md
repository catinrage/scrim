# `window.ScrimUI` (Surface Client API) Reference

Every custom UI (`ui/index.html`) — including Scrim's own 100% Surface Standard HUD (`std/hud`) — runs inside a hardened `<iframe sandbox="allow-scripts">` with strict CSP (`default-src 'none'; connect-src 'none'`). It communicates with the game host exclusively through the frozen global `window.ScrimUI` over a private `MessagePort`.

---

## Methods Overview

| Method | Signature | Description |
| --- | --- | --- |
| `ScrimUI.tables.get(table, key)` | `<T>(table: string, key: string) => T \| undefined` | Reads one replicated key from `table` (precedence: owner > team > public). |
| `ScrimUI.tables.all(table)` | `(table: string) => Record<string, Json>` | Returns a shallow copy of all currently visible keys in `table`. |
| `ScrimUI.tables.subscribe(table, fn)` | `(table: string, fn: (table: string, data: Record<string, Json>) => void) => Unsubscribe` | Invoked immediately if `table` already has data, and on every server update. |
| `ScrimUI.send(event, payload?)` | `(event: string, payload?: Json) => void` | Sends a typed JSON event (`<= 4 KB`, rate-limited) to the server's `ui.on(event, ...)`. |
| `ScrimUI.on(event, fn)` | `<T>(event: string, fn: (payload: T) => void) => Unsubscribe` | Listens for server-sent events from `ui.send`, `ui.sendTeam`, or `ui.broadcast`. |
| `ScrimUI.self()` | `() => SelfSnapshot \| null` | Replica-safe snapshot of the local soldier (`null` while spectating). |
| `ScrimUI.match()` | `() => MatchSnapshot` | Current `{ mode, map, phase, round, time, scores }`. |
| `ScrimUI.roster()` | `() => readonly RosterEntry[]` | Replica-safe scoreboard & visible roster (**fog-of-war safe**: hidden enemies omit `x`/`y`). |
| `ScrimUI.hud()` | `() => SurfaceHudSnapshot \| null` | Full replica-safe tactical HUD snapshot (vitals, weapon/ammo/slots, killfeed, objectives, radar frame, banners, channel rings, respawn timer). |
| `ScrimUI.radarMap()` | `() => SurfaceRadarMap \| null` | Compact static map geometry sent once on init for drawing custom canvas minimaps. |
| `ScrimUI.keys()` | `() => Record<string, string>` | Map of keybind labels honoring the player's custom rebinds (e.g. `{ C: "C", R: "R", Tab: "Tab" }`). |
| `ScrimUI.onFrame(fn)` | `(fn: (hud, self, match, roster) => void) => Unsubscribe` | Runs once per animation frame with the latest HUD, self, match, and roster snapshots. |
| `ScrimUI.worldToScreen(x, y, z?)` | `(x: number, y: number, z?: number) => { x: number; y: number; visible: boolean }` | Projects a 3D world position (metres) into viewport CSS pixels using the live camera. |
| `ScrimUI.assetUrl(relPath)` | `(relPath: string) => string \| null` | Resolves a local `ui/` asset path (e.g. `"icons/coin.svg"`) to its sandboxed `blob:` URL. |
| `ScrimUI.setInteractive(on)` | `(on: boolean) => void` | Captures full pointer & keyboard focus for modals/menus (`Escape` always releases to Pause). |
| `ScrimUI.setHitRegions(rects)` | `(rects: readonly { x, y, w, h }[]) => void` | Registers manual clickable screen rects while empty space passes mouse clicks straight to the game. Any DOM element with `data-interactive` is tracked automatically! |

---

## Snapshot Schemas

### `SelfSnapshot` (`ScrimUI.self()`)

| Field | Type | Description |
| --- | --- | --- |
| `id`, `name`, `team` | `number`, `string`, `number` | Local soldier identity. |
| `alive` | `boolean` | Living status. |
| `hp`, `hpMax`, `armour` | `number` | Health and kevlar points. |
| `x`, `y`, `angle` | `number` | World coordinates (m) and aim angle (rad). |
| `held` | `string \| null` | Held item ID or `null`. |
| `ammo`, `reserve` | `number` | Loaded magazine and reserve counts. |
| `money`, `kills`, `deaths` | `number` | Economy & score counters. |

### `RosterEntry` (`ScrimUI.roster()`)

| Field | Type | Description |
| --- | --- | --- |
| `id`, `name`, `team`, `alive` | `number`, `string`, `number`, `boolean` | Soldier identity and status. |
| `kills`, `deaths`, `assists`, `ping?` | `number` | Scoreboard statistics. |
| `x?`, `y?` | `number \| undefined` | **Strictly fog-of-war filtered**: ONLY populated for teammates and enemies currently in sight. |

### `SurfaceHudSnapshot` (`ScrimUI.hud()`)

| Category | Fields |
| --- | --- |
| **Vitals & Stance** | `alive`, `spectating`, `hp`, `hpMax`, `hpFill` (`0..1`), `armour`, `armourFill` (`0..1`), `crouch` (`0..1`), `mending`, `glare` |
| **Weapon & Loadout** | `weapon`, `weaponName`, `weaponMode`, `hasAmmo`, `ammoState`, `magText`, `reserveText`, `reload` (`-1` or `0..1`), `heat` (`-1` or `0..1`), `overheated`, `spin`, `slots: SurfaceSlotItem[]` |
| **Statuses, Gear & Vehicle** | `statuses[]` (`id`, `label`, `color`, `left`, `stacks`), `worn[]` (`key`, `label`, `on`, `battery`, `flat`), `hull` (`name`, `seat`, `hull`, `state`, `lights`, `engine` or `null`) |
| **Prompts & Timers** | `hint`, `channel` (`{ label, progress }` or `null`), `respawn` (`{ seconds, progress, canSkip, killerName, killerSource, killerColor }` or `null`) |
| **Match Bar & Teams** | `matchTitle`, `matchGoal`, `phase`, `round`, `timeLeft` (`number \| null`), `urgent`, `ffa`, `teams: SurfaceTeamSummary[]`, `banner: SurfaceBanner \| null`, `statusChips: string[]` |
| **Objectives (Fog-Safe)** | `objectives: SurfaceObjectiveItem[]` — `{ id, x, y, z, label, color, shape, state, team, carrier }` for `everywhere` or visible `world.spawnEntity` objects |
| **Killfeed & Radar** | `feed: SurfaceFeedItem[]`, `radar: SurfaceRadarFrame` (`enabled`, `zoom`, `playerX`, `playerY`, `playerAim`, `glare`, `friends[]`, `enemies[]`, `ghosts[]`, `pings[]`) |
| **UI State & Config** | `scoreboardOpen`, `keysFade`, `sandboxKey`, `briefKey`, `config: { mode, hide, crosshair }` |

### `SurfaceRadarMap` (`ScrimUI.radarMap()`)

| Field | Type | Description |
| --- | --- | --- |
| `w`, `h` | `number` | Full map dimensions in metres. |
| `cols`, `rows` | `number` | Downsampled grid dimensions (up to `128 × 128`). |
| `tiles` | `string` | Row-major character grid: `"0"` open floor, `"1"` low cover, `"2"` wall/tall, `"3"` water. |

---

## Standard Library SyncTable Protocols (`std/hud`)

If you fork or replace the Standard HUD, these SyncTables are published automatically by `"scrim/std"` helpers:

- **`std_shop` (`key: "state"`)** — Published per-player by `runEconomy()`:
  `{ open: boolean, money: number, canBuy: boolean, offers: { id, name, category, price, owned }[] }`.
  Send `ScrimUI.send("std:buy", { id })` to purchase or `ScrimUI.send("std:shopClose", null)` to close.
- **`std_storm` (`key: "zone"`)** — Published publicly by `runStormZone()`:
  `{ phase, active, shrinking, x, y, radius, targetX, targetY, targetRadius, dps, nextChangeAt }`.
- **`std_waves` (`key: "state"`)** — Published publicly by `runWaveSurvival()`:
  `{ phase, wave, maxWaves, aliveEnemies, totalEnemies, prepLeft }`.
