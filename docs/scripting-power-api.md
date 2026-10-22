# Custom-game tools (SDK 1.11)

All APIs are imported from `"scrim"`. They work on dedicated servers, desktop-hosted servers and browser
single-player. Gameplay runs on the authoritative server; clients receive validated data and normal state/events.
The [working example](../examples/scripts/power-api.ts) demonstrates every group on Sandbox / Dust Yard:

```sh
bun run server --mode=sandbox --map=dust-yard --bots=0v0 --script=examples/scripts/power-api.ts
```

Join the server, pick a side, and use the Field kit / Equipment panels. Dash defaults to L; click its key under
Game actions to rebind it. The example starts a player with a Field Rifle and knife, can spawn a friendly runner,
place a floodlight construction site, launch a grenade, inspect terrain, edit a nearby tile and confirm an ammo refill.

## Actions and widgets

```ts
import { input, screen } from "scrim";
input.registerAction("dash", { label: "Dash", defaultKey: "KeyL", cooldown: 1.5 }, player => {
  player.applyImpulse(6, 0);
});
screen.menu(player, "class-pick", {
  title: "Choose equipment",
  options: [{ label: "Rifle", command: "!rifle" }],
});
```

Register actions at module top level, as with `command` or named timers. Callbacks require a living player;
the normal command path supplies their authenticated soldier identity and records a script action. Commands still
pass `beforePlayerAction`. Cooldowns use simulation ticks, are kept per player, and survive replay/snapshots.
There are at most 16 actions per script; cooldowns range from 0.1 to 3,600 seconds (default 0.25).

Suggested keys yield to existing game bindings and player console bindings. The Game actions widget edits the
existing profile bindings; a player's explicit binding takes priority. Console `bind KeyL "say !act_…"` uses the
same path. No server changes a player's stored bindings automatically. Chat/menus/pause retain input ownership.

`screen.panel(player, id, spec)` shows text, bars and buttons. `screen.menu` shows choices. `screen.dialog` shows a
confirmation and holds gameplay input. Pass `null` to remove a widget. Widgets are private to their player,
independent of the existing `screen.set` HUD. Each script/player can have eight widgets, with eight text lines,
eight bars and sixteen buttons each. Titles/button labels are at most 80 characters; text lines 400.
The client renders text as text, never HTML. Button commands must be registered `!` or `/` commands; authors must
check phase, resources and permissions inside those callbacks. Closing a widget locally makes no gameplay decision. Showing the same menu/dialog again opens a new occurrence;
ordinary panel updates preserve keyboard focus. Dialogs isolate background controls and trap Tab until dismissed.

SDK 1.13 adds `anchor: "top"` to `screen.panel` for a compact match HUD below the normal team counters.
Top panels accept text/bars, reject buttons, and never capture aiming or movement input. The default
`anchor: "right"` keeps the existing widget rail. Keep one top panel per player; update it in place as the round changes.

## Queries and terrain

| Method | Contract |
| --- | --- |
| `world.raycast(from, to)` | First map tile/post surface on a 2.5D segment; returns point, distance, tile coordinates and normal, or null. Optional z defaults to 1.2 m. Does not query player/entity bodies or smoke. Horizontal length ≤256 m; z 0..32 m. |
| `world.findPath(from, to, maxNodes?)` | Current map A*, no diagonal corner cutting; tile-centre waypoints excluding the start, or null if blocked/unreachable within budget. Default 2,048 nodes, maximum 4,096. Dynamic bodies are excluded. |
| `world.isWalkable(x, y)` | Current terrain walkability at a world position. |
| `world.tile(tileX, tileY)` | Read an integer cell's solid kind, height, floor/wall material names, flags, current hp and walkability; null outside the map. |
| `world.setTile(tileX, tileY, edit)` | Change only supplied fields: solid (`floor`, `low`, `wall`, `tall`), height (0..3 m), floor/wall material name, flags (0..255), hp (0..100,000). Returns false on invalid edits or occupied solids, building-owned tiles and door tiles. |

Coordinates are metres; tiles are one metre wide. Zero height requires solid `floor`; choosing a solid without a
height uses its normal height. Named materials must already exist. Tile edits use the shared tile-change path:
collision, navigation, rendering and replication see them together, and snapshots/replay retain floor overrides.
The original authored map is unchanged; normal arena/round restoration still applies. A positive hp makes a
solid destructible through the existing damage path; a zero-hp material is unbreakable.

Native work is bounded to 8,192 units per outer guest callback, including reentrant hooks. Path searches charge
their requested node budget, rays charge their length, and world mutations cost 64 units. Exceeding it throws a
normal script error. Read-only visibility queries have their own callback budget and cannot call mutating APIs.

## Spawning and player control

`world.spawnProjectile(def, x, y, options?)` returns an entity id or null. `def` is an existing projectile definition;
options are owner (soldier id, default -1), item (default def), z, vx/vy/vz, and fuse. The item must also exist.
The normal projectile factory runs `beforeProjectileLaunch`; flight, collision and payloads use the normal sim.
Velocity components are bounded to ±200 m/s, z to 0..32 m, fuse to -1..120 seconds. Script creation stops at 256
active projectiles. A launch does not debit a player's inventory or ammunition.

`world.spawnBuilding(def, x, y, { owner, turn? })` returns a building id or null. It creates a construction **site**,
owned by a living soldier, after `beforeBuildAttempt`, snapping and the normal building/ground/space/cap checks.
It does not bypass construction or make the building operational immediately; normal workers build it.

| Player method | Behavior |
| --- | --- |
| `equip(uid)` | Raise an exact carried instance; -1 holsters. Normal switch hooks and draw timing apply. |
| `drop(uid)` | Drop one of an exact carried instance, preserving ammo/state; worn items are taken off correctly. Normal drop cancellation still discards the loose item. |
| `reload()` | Start an ordinary reload of the held item when possible, through `beforeReload`. Mounted reloads are excluded. |
| `applyImpulse(x, y)` | Add horizontal velocity, ±30 m/s per component; resulting components capped at ±60. Normal collision/friction follows. Refuses dead/seated players. |

## Sound and effects

`audio.play(id, { x, y, z?, to?, team?, volume? })` plays a bundled positional sound recipe. Initial ids are
`pickup`, `dryfire`, `bounce`, `explode`, `scope`, `toggle`. `effects.emit(id, options)` supports `sparks`, `smokePuff`,
`ring`, with optional scale (0.1..4). Both return a boolean. Volume is 0..1; z 0..8 m.

Omit recipients for everyone, or select one soldier with `to` or one side with `team`; the two are mutually
exclusive. `scriptMedia` events are filtered to those recipients and recorded/replayed normally. Effects also
respect client fog. Sound uses the shared audio director's spatial attenuation and voice budget. There are at most
32 media events per script/tick. These APIs are cosmetic: an explosion sound does no damage, visual smoke does not
conceal soldiers, and sounds create no gameplay hearing/noise events. No arbitrary URL/file/audio code is accepted.

## Custom definitions

```ts
import { items, actors, players } from "scrim";
const rifle = items.define("scout-rifle", {
  extends: "ak47", name: "Scout Rifle", damage: 42, rpm: 400, magazine: 12, reloadTime: 1.3,
});
const runner = actors.define("runner", { extends: "soldier", name: "Runner", hp: 160, speed: 1.25 });
const npc = players.spawn(0, runner, "Runner", 8, 4);
npc?.give(rifle);
```

Define at module top level and use the returned **content-addressed id** for give, spawn, kits and queries.
These are real immutable variants in the same item/actor lookup paths as built-ins. The initial API inherits a
shipped template's behavior and appearance; it does not accept new behavior code, arbitrary fields, shaders or
external assets. `look` can select another shipped item/actor appearance. Models, icons, sounds and actor palettes
follow that inherited look. `items.list()` / `items.def()` and `actors.list()` include this match's definitions.

Items can override name, look, damage (hitscan/melee bases), rpm (triggered bases), magazine/reserve/reload time
(bases with ammo), draw time, weight and run speed. Actor overrides are hp, speed, radius, crowdRadius and darkSight.
The generated SDK documents the shapes; invalid/unknown fields or ranges throw. Names use lower-case letters,
digits, `.`, `_`, `-`, begin with a letter and have at most 32 characters; display names have at most 64.
At most 64 definitions are accepted per script. Repeating an identical declaration is idempotent; changing a
declaration with the same name during a match is refused. Base templates must be shipped definitions, not variants.

Each match holds a public, validated manifest. A late join, replica patch or replay snapshot installs it before
rebuilding bodies/items. Definitions from another match are not listed or accepted through scripting methods.
Built-in enumeration, indices and the built-in content hash stay unchanged. A process may share immutable
content-addressed variants; its bounded cache holds at most 4,096 definitions per registry. A full cache reports
a normal script error; a process restart clears it. Definitions remain usable after their script is detached
because already-spawned entities/items may still refer to them.

## Failure and replay

These methods introduce no wall-clock reads or external I/O. Action invocations are normal recorded script calls;
cooldowns, widgets, manifests and tile changes live in the match state. Presentation events are replayed with
their recipient filters. Playback uses the recorded script/runtime and state, as for other scripting APIs.
Mutations use the existing scripting failure semantics: a later exception does not undo completed native calls.
A failed hook leaves its proposal unchanged; repeated script failures disable it while the match continues.
Keys `$content`, `$actions`, `$widgets`, `$widgetSequence`, `$mediaQuota` and `$action.*` are API-owned and cannot be overwritten or
reclassified through `store`, `player.data` or `show`.
