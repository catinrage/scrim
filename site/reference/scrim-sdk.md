# `scrim` Core Reference (`v1.19.0`)

Every server-side gameplay script imports its API from `"scrim"` (typed by `types/scrim.d.ts`). Scripts run inside a deterministic, sandboxed **QuickJS-NG WASM** runtime at a fixed **64 Hz** tick rate.

## Reference Modules

| Module Page | Covers |
| --- | --- |
| **Core Globals (this page)** | `tick`, `seconds`, `TICK_RATE`, `API_VERSION`, `scriptId`, `after`, `every`, `timer`, `dice`, `math`, `log`, `warn`, `say`, `sayTeam`, `announce`, `centerPrint`, `command`, `defineRule` |
| [Players & Bots](/reference/players-and-bots) | `player(id)`, `players.*`, `Player` class, `PlayerTune`, `ControlMode`, `bot.*` |
| [World & 3D Entities](/reference/world-and-entities) | `world.*`, `Entity` class, `spawnEntity`, `CustomEntitySpec`, `MapInfo`, `placements`, raycasts, pathfinding, tiles |
| [Match, Rules & Content](/reference/match-and-content) | `match.*`, `rules.*`, `items.*`, `actors.*`, `models.*` |
| [Events & Hooks Catalog](/reference/events-and-hooks) | All 23 `on()` events (`ScrimEvents`) and all 60+ `hook()` points (`TimedHooks`) with every field and cancellation rule |
| [Graphics, VFX & Audio](/reference/graphics-vfx-audio) | `graphics.*`, `PostOverride`, `AtmosphereOverride`, `CameraOverride`, `vfx.*`, `audio.play`, `effects.emit` |
| [Networking, UI & Storage](/reference/networking-and-storage) | `tables.*`, `ui.*`, `input.registerAction`, `screen.*`, `store`, `saved`, `show`, `database.*`, `fetch` |
| [Standard Library (`scrim/std`)](/reference/scrim-std) | `runScoreMatch`, `runRoundMatch`, `runEconomy`, `runStormZone`, `runWaveSurvival`, `kitLoadout`, `useDmSpawns` |
| [Surface Client API (`window.ScrimUI`)](/reference/surface-api) | Complete sandboxed iframe UI API and `SurfaceHudSnapshot` schemas |

---

## Core Constants & Clock

| Export | Type / Signature | Description |
| --- | --- | --- |
| `API_VERSION` | `const API_VERSION = "1.19.0"` | Semver version of the `"scrim"` SDK. Scripts written for `1.x` remain compatible on any `1.y` (`y >= x`). |
| `TICK_RATE` | `const TICK_RATE = 64` | Fixed simulation tick rate (64 ticks/second, `dt = 1/64 s`). |
| `tick()` | `() => number` | Current simulation tick counter (starts at `0`, monotonically increases, resets on match restart). |
| `seconds()` | `() => number` | Elapsed match time in seconds (`tick() / TICK_RATE`). Never use `Date.now()` or `performance.now()`. |
| `scriptId()` | `() => string` | This script's identifier (filename without extension). |

### Shared Primitives

| Type | Definition | Notes |
| --- | --- | --- |
| `Json` | `null \| boolean \| number \| string \| readonly Json[] \| { readonly [k: string]: Json }` | Plain JSON-serializable data used by `store`, `saved`, `tables`, `ui`, `data`, and timer args. |
| `Vec` | `{ readonly x: number; readonly y: number }` | 2D map coordinates in metres (`+x` east, `+y` south). |
| `Off` | `() => void` | Unsubscribe function returned by `on()`, `onAny()`, `hook()`, and `ui.on()`. |
| `Stamp` | `{ readonly tick: number; readonly seq: number }` | Exact simulation tick and per-tick sequence number passed as the 2nd argument to event listeners. |
| `Visibility` | `"public" \| "team" \| "owner" \| "presence" \| "server"` | Who receives replicated `store` / `player.data` / `entity.data` keys via `show(key, visibility)`. |
| `RuleValue` | `number \| boolean \| string` | Value type for built-in (`rules.*`) and custom (`defineRule`) rules. |

---

## Timers (`after`, `every`, `timer`)

All timers are **tick-based and deterministic** (persisted cleanly in snapshots and replays).

| Function | Signature | Parameters | Returns |
| --- | --- | --- | --- |
| `after` | `after(seconds, fnOrName, arg?)` | `seconds: number` — delay in sim seconds<br>`fnOrName: (() => void) \| string` — inline closure or registered timer name<br>`arg?: Json` — optional JSON payload passed to named timer | `Timer` (`{ id: number, cancel(): void }`) |
| `every` | `every(seconds, fnOrName, arg?)` | `seconds: number` — interval in sim seconds<br>`fnOrName: (() => void) \| string` — inline closure or registered timer name<br>`arg?: Json` — optional JSON payload passed to named timer | `Timer` (`{ id: number, cancel(): void }`) |
| `timer` | `timer(name, fn)` | `name: string` — unique timer handler name (register at module top level)<br>`fn: (arg: Json) => void` — callback invoked when `after(s, name, arg)` or `every(s, name, arg)` fires | `void` |

```ts
import { after, every, timer, announce } from "scrim";

// Named timer survives snapshot/replay cleanly with JSON payload
timer("supplyDrop", (arg) => {
  const wave = Number(arg ?? 1);
  announce(`Supply drop #${wave} inbound!`);
});

after(15, "supplyDrop", 1);

const heartbeat = every(1, () => {
  // Runs deterministically once per simulation second
});
// Later: heartbeat.cancel();
```

---

## Deterministic RNG (`dice`)

Every script receives its own seeded PRNG stream derived from `(matchSeed, scriptId)`. Never call `Math.random()`.

| Method | Signature | Description |
| --- | --- | --- |
| `dice.random()` | `() => number` | Uniform float in `[0, 1)`. |
| `dice.range(min, max)` | `(min: number, max: number) => number` | Uniform float in `[min, max)`. |
| `dice.int(min, max)` | `(min: number, max: number) => number` | Uniform integer in `[min, max]` (both ends inclusive). |
| `dice.chance(p)` | `(p: number) => boolean` | Returns `true` with probability `p` (`0..1`). |
| `dice.pick(list)` | `<T>(list: readonly T[]) => T \| undefined` | Random element from `list`, or `undefined` if empty. |
| `dice.shuffle(list)` | `<T>(list: readonly T[]) => T[]` | Returns a new deterministically shuffled copy of `list`. |

---

## Cross-Engine Deterministic Math (`math`)

Basic JS math (`Math.abs`, `Math.sqrt`, `Math.floor`, `Math.ceil`, `Math.round`, `Math.min`, `Math.max`) is IEEE-754 exact everywhere. Transcendentals differ across JS engines — always use `math.*` instead of `Math.sin`/`Math.cos`/`Math.pow`/`**`.

| Method | Signature | Description |
| --- | --- | --- |
| `math.sin(x)` / `math.cos(x)` / `math.tan(x)` | `(x: number) => number` | Deterministic trig functions (radians). |
| `math.asin(x)` / `math.acos(x)` / `math.atan(x)` | `(x: number) => number` | Deterministic inverse trig functions. |
| `math.atan2(y, x)` | `(y: number, x: number) => number` | Two-argument arctangent (`0` east, `π/2` south). |
| `math.exp(x)` / `math.log(x)` | `(x: number) => number` | Deterministic exponential `e^x` and natural log `ln(x)`. |
| `math.pow(x, y)` / `math.cbrt(x)` | `(x: number, y: number) => number` | Deterministic power `x^y` and cube root. |
| `math.hypot(x, y)` | `(x: number, y: number) => number` | 2D Euclidean length `√(x² + y²)`. |
| `math.hypot3(x, y, z)` | `(x: number, y: number, z: number) => number` | 3D Euclidean length `√(x² + y² + z²)`. |

---

## Messaging, Logging & Commands

| Function | Signature | Parameters | Description |
| --- | --- | --- | --- |
| `log` | `log(...words: unknown[]) => void` | Variadic values | Prints to server log and operator console prefixed with `[scriptId]`. |
| `warn` | `warn(...words: unknown[]) => void` | Variadic values | Prints a warning to server log and operator console. |
| `say` | `say(text: string) => void` | `text` — chat line | Sends a server chat line to every connected player. |
| `sayTeam` | `sayTeam(team: number, text: string) => void` | `team` — team index (`0`, `1`, …)<br>`text` — chat line | Sends a server chat line only to players on `team`. |
| `announce` | `announce(text: string) => void` | `text` — feed line | Posts a headline event line to the HUD kill/event feed for everyone. |
| `centerPrint` | `centerPrint(text: string, team?: number) => void` | `text` — banner message<br>`team` — optional team filter | Displays a brief center-screen callout to everyone (or only `team`). |
| `command` | `command(name: string, fn: CommandFn, help?: string) => void` | `name` — `"!word"` or `"/word"` for player chat commands; `"word"` (`[a-z0-9_.]`) for server console / RCON commands<br>`fn: (who: Player \| null, args: string[]) => string \| void` (`who` is `null` for server console; returned string replies privately to caller)<br>`help` — optional `help` line | Registers a chat or console command (call at module top level). |

```ts
import { command, say } from "scrim";

command("!roll", (who, args) => {
  if (!who) return "Players only.";
  const sides = Math.max(2, Math.min(100, Number(args[0]) || 6));
  const result = dice.int(1, sides);
  say(`${who.name} rolled a ${result} (d${sides})`);
}, "Roll a die: !roll [sides]");
```

---

## Custom Script Rules (`defineRule`)

`defineRule` creates a typed console / `server.cfg` rule whose value is stored in match state and replayed deterministically. Call at module top level.

```ts
export function defineRule<T extends RuleValue>(name: string, spec: RuleSpec<T>): ScriptRule<T>;
```

| `RuleSpec<T>` Field | Type | Description |
| --- | --- | --- |
| `value` | `T` (`number \| boolean \| string`) | Default value unless overridden by console or `server.cfg`. |
| `help` | `string?` | One-line description shown by console `help`. |
| `min` | `number?` | Minimum numeric clamp (for numeric rules). |
| `max` | `number?` | Maximum numeric clamp (for numeric rules). |

| `ScriptRule<T>` Member | Type | Description |
| --- | --- | --- |
| `name` | `readonly string` | Rule identifier (lowercase letters, digits, `_`, `.`). |
| `value` | `readonly T` | Current rule value. |
| `set(value: T)` | `(value: T) => boolean` | Programmatically update rule (returns `false` on type mismatch). |
| `onChange(fn)` | `(fn: (value: T) => void) => void` | Invoked whenever the rule changes via console, `server.cfg`, or `.set()`. |
