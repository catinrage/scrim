# Match, Rules & Content Reference

Import `match`, `rules`, `items`, `actors`, and `models` from `"scrim"`.

```ts
import { match, rules, items, actors, models } from "scrim";
```

---

## `match` Lifecycle & Presentation

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `match.mode` | `string` | Active engine mode (`"scripted"` for standalone custom & first-party games). |
| `match.phase` | `string` | Current phase string (e.g. `"play"`, `"freeze"`, `"live"`, `"prep"`, `"roundOver"`, `"over"`). |
| `match.round` | `number` | Current round/wave number (starting at `1`; `0` for non-round games). |
| `match.frozen` | `boolean` | `true` when play is frozen (no movement, firing, or bot AI). |
| `match.over` | `boolean` | `true` once `match.end()` has ended the current match. |
| `match.hour` | `number \| undefined` | Current time-of-day hour (`0..24`), or `undefined` if map has no sky environment. |

### Methods

| Method | Signature | Description |
| --- | --- | --- |
| `match.state()` | `() => MatchStateInfo` | Returns full replicated match state (`phase`, `match`, `round`, `startedAt`, `endedAt`, `scoreLimit`, `timeLimit`, `intermission`, `winner`, `endedBy`, `frozen`, `botsThink`, `dropOnDeath`, `hurry`, `hudMode`, `hudHide`, `crosshair`, `title`, `goal`, `banner`, `ffa`). |
| `match.setState(patch)` | `(patch: MatchStatePatch) => boolean` | Atomically updates any subset of public match state fields replicated to the Surface HUD, results screen, and replays. |
| `match.teams()` | `() => TeamInfo[]` | Lists active teams: `{ index, id, name, score }`. |
| `match.score(team)` | `(team: number) => number` | Reads team `team`'s score. |
| `match.setScore(team, score)` | `(team: number, score: number) => boolean` | Sets team `team`'s score (passes through `beforeScoreChange`). |
| `match.clearScores()` | `() => boolean` | Resets all team scores and every player's kills, assists, and deaths to `0`. |
| `match.enemies(a, b)` | `(a: number, b: number) => boolean` | Returns `true` if team `a` is hostile to team `b` (in FFA, `match.enemies(0, 0)` is `true`). |
| `match.setRelation(a, b, rel)` | `(a: number, b: number, rel: "ally" \| "enemy" \| "neutral") => boolean` | Dynamically sets diplomacy between teams `a` and `b` (replayed deterministically). |
| `match.setHud(mode, opts?)` | `(mode: "default" \| "replace" \| "overlay" \| "none", opts?: { hide?: string[]; crosshair?: boolean }) => boolean` | Configures the Surface HUD mode, optionally hiding default sections (`"radar"`, `"arms"`, `"vitals"`, `"killfeed"`, `"scoreboard"`, `"matchbar"`, `"keys"`, `"hint"`, `"channel"`, `"respawn"`, `"banner"`) or toggling the native crosshair. |
| `match.setFrozen(on)` | `(on: boolean) => boolean` | Freezes or unfreezes all gameplay. |
| `match.setBotsThink(on)` | `(on: boolean) => boolean` | Pauses or resumes bot AI without freezing players (useful during prep/freeze). |
| `match.setDropOnDeath(on)` | `(on: boolean) => boolean` | Toggles whether dying soldiers fling their held weapon onto the ground. |
| `match.setHurry(on)` | `(on: boolean) => boolean` | Toggles whether dead players can press Space to skip respawn wait. |
| `match.setTimeOfDay(hour, moonlight?)` | `(hour: number, moonlight?: number) => boolean` | Sets map clock immediately (`0..24`) and optional moonlight intensity (`0..1`). |
| `match.cleanArena()` | `() => boolean` | Clears round-scoped world debris, projectiles, decals, and smoke while preserving players and script store. |
| `match.resetRound(respawnAll?)` | `(respawnAll?: boolean) => boolean` | Resets round-scoped world objects and optionally respawns every player with a fresh loadout. |
| `match.defaultKit()` | `() => string[]` | Returns Scrim's base tactical loadout item IDs from the content registry. |
| `match.option(name)` | `(name: string) => number \| undefined` | Reads a numeric option from `scrim.json` `modeOptions` or server launch flags (e.g. `scoreLimit`, `timeLimit`, `freezeTime`). |
| `match.emitMode(what, winner?, matchNum?)` | `(what: string, winner?: number, matchNum?: number) => boolean` | Emits a standard `mode` event (`"start"`, `"end"`, `"round"`) for victory audio, results screens, and replays. |
| `match.end(winner, reason?)` | `(team: number, reason?: string) => boolean` | Ends the match (`team = -1` for draw). Passes through `beforeMatchEnd`. |
| `match.startRound()` / `endRound(team, reason?)` / `nextRound()` | `() => boolean` | Legacy round-mode transition helpers for modes extending built-in round engines. |

---

## Built-In Match Rules (`rules`)

| Method | Signature | Description |
| --- | --- | --- |
| `rules.get(name)` | `(name: string) => RuleValue \| undefined` | Reads a match rule (e.g. `"friendlyFire"`, `"infiniteAmmo"`, `"building"`, `"fogOfWar"`, `"sharedVision"`, `"damageScale"`, `"respawnDelay"`, `"spawnProtection"`, `"offscreenDamage"`, `"botsAi"`). |
| `rules.set(name, value)` | `(name: string, value: RuleValue) => boolean` | Updates a match rule (clamped to its valid range; passes through `beforeRuleChange`). |
| `rules.all()` | `() => Readonly<Record<string, RuleValue>>` | Snapshot of all match rules and their current values. |

---

## Custom Items & Weapon Tuning (`items`)

| Method | Signature | Description |
| --- | --- | --- |
| `items.define(name, spec)` | `(name: string, spec: ItemSpec) => string` | Registers a data-only variant of any shipped item and returns its content-addressed ID (`"mod-..."`). |
| `items.list()` | `() => string[]` | Lists every registered item ID (shipped + script-defined). |
| `items.def(id)` | `(id: string) => Record<string, Json> \| null` | Returns the full plain-JSON definition of item `id` (`name`, `category`, `tags`, `weight`, `runSpeed`, `ammo`, `fire`, etc.). |
| `items.tune(id, t)` | `(id: string, t: ItemTune) => void` | Globally tunes item `id`: `{ damage?, spread?, price? }` (multipliers for `damage`/`spread`, absolute for `price`; `null` resets a field). |
| `items.tuneFor(playerId, id, t)` | `(playerId: number, id: string, t: ItemTune) => void` | Overrides tuning for one specific player. |
| `items.tuning(id, playerId?)` | `(id: string, playerId?: number) => ItemTune` | Reads effective tuning for item `id` (optionally for `playerId`). |

#### `ItemSpec` Fields (`items.define`)

| Field | Type | Description |
| --- | --- | --- |
| `extends` | `string` | Shipped item ID to inherit base behaviour from (e.g. `"ak47"`, `"awp"`, `"glock-18"`). |
| `name` | `string` | Display name shown in HUD and killfeed. |
| `look` | `string?` | Optional shipped item ID to inherit 3D model, icon, and sound recipes from (defaults to `extends`). |
| `damage`, `rpm`, `magazine`, `reserve`, `reloadTime`, `drawTime`, `weight`, `runSpeed` | `number?` | Numeric stat overrides. |

---

## Custom Actors (`actors`) & 3D Models (`models`)

| Method | Signature | Description |
| --- | --- | --- |
| `actors.define(name, spec)` | `(name: string, spec: ActorSpec) => string` | Defines a custom character/creature archetype and returns its ID (use with `players.spawn()` or `player.become()`). |
| `actors.list()` | `() => string[]` | Lists all registered actor IDs (including `"soldier"`, `"hollow"`, and script-defined actors). |
| `models.list()` | `() => string[]` | Lists all registered custom 3D SDF model IDs loaded from `data/models.json`. |
| `models.exists(id)` | `(id: string) => boolean` | Returns `true` if custom 3D SDF model `id` is registered. |

#### `ActorSpec` Fields (`actors.define`)

| Field | Type | Description |
| --- | --- | --- |
| `extends` | `string` | Base actor ID (e.g. `"soldier"`, `"hollow"`). |
| `name` | `string` | Display name. |
| `look` | `string?` | Visual archetype override. |
| `hp` | `number?` | Base maximum hit points. |
| `speed` | `number?` | Base movement speed (m/s). |
| `radius` | `number?` | Collision body radius (m). |
| `crowdRadius` | `number?` | Separation radius (must be `>= radius`!). |
| `darkSight` | `number?` | Night vision range in metres. |
