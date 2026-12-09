# `window.ScrimUI` (Surface Client API)

Every sandboxed Scrim Surface `<iframe>` receives a frozen global `window.ScrimUI` object communicating over an isolated `MessagePort`. All data delivered to `ScrimUI` is **strictly replica-safe and fog-of-war filtered**.

## Methods Summary

| Method | Signature | Description |
| --- | --- | --- |
| `ScrimUI.tables.get` | `(table: string, key: string) => Json \| undefined` | Read a replicated key from a SyncTable |
| `ScrimUI.tables.all` | `(table: string) => Record<string, Json>` | Shallow copy of all visible keys in a SyncTable |
| `ScrimUI.tables.subscribe` | `(table: string, fn: (table, data) => void) => () => void` | Subscribe to table updates (fires immediately if already populated) |
| `ScrimUI.send` | `(event: string, payload?: Json) => void` | Send an authenticated UI event to server `ui.on(event, ...)` |
| `ScrimUI.on` | `(event: string, fn: (payload) => void) => () => void` | Listen for events sent by `ui.send` / `sendTeam` / `broadcast` |
| `ScrimUI.onFrame` | `(fn: (hud, self, match, roster) => void) => () => void` | Subscribe to per-frame synchronized HUD & replica snapshots |
| `ScrimUI.hud()` | `() => SurfaceHudSnapshot \| null` | Latest full tactical HUD snapshot |
| `ScrimUI.radarMap()` | `() => SurfaceRadarMap \| null` | Static map geometry grid for canvas radar rendering (sent once on init) |
| `ScrimUI.keys()` | `() => Record<string, string>` | Player's actual rebound key labels (e.g. `{ move: "WASD", use: "E", reload: "R", scoreboard: "TAB" }`) |
| `ScrimUI.self()` | `() => SelfSnapshot \| null` | Local soldier snapshot (`id`, `name`, `team`, `alive`, `hp`, `hpMax`, `armour`, `x`, `y`, `aim`, `money`, `kills`, `deaths`, `held`) |
| `ScrimUI.match()` | `() => MatchSnapshot` | `{ mode, map, phase, round, time, scores }` |
| `ScrimUI.roster()` | `() => RosterEntry[]` | Public/visible player roster (`id`, `name`, `team`, `alive`, `kills`, `deaths`, `assists`, `ping`, `isBot`) |
| `ScrimUI.worldToScreen` | `(x: number, y: number, z?: number) => { x, y, visible }` | Project 3D world metres onto viewport CSS pixels |
| `ScrimUI.assetUrl` | `(relPath: string) => string \| null` | Resolve a `blob:` URL for a bundled asset inside `ui/` (e.g. `"icons/star.png"`) |
| `ScrimUI.setInteractive` | `(on: boolean) => void` | Lock/unlock full pointer & keyboard capture for modal screens (`Esc` always releases) |
| `ScrimUI.setHitRegions` | `(rects: { x, y, w, h }[]) => void` | Manually register interactive click regions in addition to `[data-interactive]` elements |

## `SurfaceHudSnapshot` (`ScrimUI.hud()`)

Everything Scrim's standard HUD renders is available to every custom Surface UI:

```ts
interface SurfaceHudSnapshot {
  alive: boolean;
  spectating: boolean;
  hp: number;
  hpMax: number;
  hpFill: number;          // 0..1
  armour: number;
  armourFill: number;      // 0..1
  crouch: number;          // 0..1
  mending: boolean;
  glare: number;           // 0..1 flashbang whiteout
  weapon: string;
  weaponName: string;
  weaponMode: string;      // e.g. "AUTO", "SEMI", "SUPPRESSED"
  hasAmmo: boolean;
  ammoState: string;
  magText: string;
  reserveText: string;
  reload: number;          // 0..1 reload progress
  heat: number;            // 0..1 weapon heat
  overheated: boolean;
  spin: number;
  slots: SurfaceSlotItem[];
  statuses: { id: string; label: string; color: string; left: number; stacks: number }[];
  worn: { key: string; label: string; on: boolean; battery: number; flat: boolean }[];
  hull: { name: string; seat: string; hull: number; state: string; lights: boolean | null; engine: boolean } | null;
  hint: string;            // Contextual [E] interact prompt
  channel: { label: string; progress: number } | null;
  respawn: { seconds: number; progress: number; canSkip: boolean; killerName: string; killerSource: string; killerColor: string | null } | null;
  matchTitle: string;
  matchGoal: string;
  phase: string;
  round: number;
  timeLeft: number | null;
  urgent: boolean;
  ffa: boolean;
  teams: { index: number; id: string; name: string; color: string; score: number; mine: boolean; lead: boolean; alive: number; total: number }[];
  banner: { eyebrow: string; title: string; color: string | null; outcome: "win" | "loss" | "draw"; detail: string; next: number | null } | null;
  objectives: { id: number; x: number; y: number; z: number; label: string; color: string; shape: string; state: string; team: number; carrier: number }[];
  feed: SurfaceFeedItem[];
  radar: {
    enabled: boolean;
    zoom: number;
    playerX: number;
    playerY: number;
    playerAim: number;
    glare: number;
    friends: { x: number; y: number; color: string }[];
    enemies: { x: number; y: number; color: string }[];  // Fog-of-war filtered!
    ghosts: { x: number; y: number; fade: number; color: string }[];
    pings: { x: number; y: number; fade: number; color: string }[];
  };
  scoreboardOpen: boolean;
  hide: string[];          // Active hidden sections from match.setHud / scrim.json
}
```

## `SurfaceRadarMap` (`ScrimUI.radarMap()`)

```ts
interface SurfaceRadarMap {
  w: number;      // Map width in metres
  h: number;      // Map height in metres
  cols: number;   // Tile columns
  rows: number;   // Tile rows
  tiles: string;  // Row-major string: "0" open, "1" low cover, "2" wall/tall, "3" water
}
```

## Sandbox Security & CSP

Every Surface iframe runs under:

```text
default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; font-src blob: data:; connect-src 'none';
```

- External `http://` / `https://` requests, cookies, storage, and parent DOM access are strictly blocked.
- Include `[hidden] { display: none !important; }` in your CSS when using `el.hidden = true` on flex/grid containers.
