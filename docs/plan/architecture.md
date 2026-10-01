# 5. Target architecture

> Part of the [Scrim plan](README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** This is the target, not the schedule: packages and kits are extracted from working games
(D17), and M7–M9 follow the network spike. Decided since it was written: the desktop app is the primary client (D16),
and the sim's maths is deterministic across engines (D18).

---

### 5.1 Layers

```
┌───────────────────────────────────────────────────────────────────────────────┐
│ GAMES (packages)  sandbox · deathmatch · strike · heist · lanes · royale · …   │
│   rules (modes, phases), content, maps, bots, HUD widgets, input map, looks     │
├───────────────────────────────────────────────────────────────────────────────┤
│ KITS (opt-in)     actors · inventory/items · weapons(arsenal) · abilities ·     │
│   stats/modifiers · damage/status · projectiles · areas · deployables ·         │
│   vehicles · seats · drone · economy/shop · rounds/phases · objectives ·        │
│   units (AI entities) · bots/brains · spectating                                │
├───────────────────────────────────────────────────────────────────────────────┤
│ ENGINE            sim core (tick, entities, events, hooks, RNG streams,         │
│   inputs/actions, snapshots) · world (tiles, 2.5D line rule, collision,         │
│   pathfinding, roofs) · perception (sight, hearing, light/dark) ·               │
│   net (protocol, replication, prediction, interest) · client (loop, client      │
│   world, interpolation, camera, input actions, systems host) · renderer ·       │
│   audio · UI kit · script host · tools (harness, editor)                        │
└───────────────────────────────────────────────────────────────────────────────┘
```

**Dependency rules, enforced by a lint test:**
- `engine` imports nothing from `kits` or `games`.
- `kits` import `engine` and other kits they declare, never `games`.
- `games` import anything.
- `engine/render` never imports `engine/client` game content. Models and materials are passed in at level setup.

**Target directories:**

```
src/engine/{core,sim,world,perception,net,client,render,audio,ui,script}/
src/kits/<kit>/{sim,client,ui,audio,content}/
src/games/<game>/{manifest.ts, modes/, content/, maps/, bots/, client/, ui/, input.ts, README.md}
server/{main.ts, config.ts, rcon.ts}
tools/  tests/  docs/
```

### 5.2 Game package manifest

```ts
export interface GamePackage {
  id: string;                    // "strike"
  name: string;
  version: string;               // semver
  engineApi: string;             // "^1": which engine/script API it targets
  depends: string[];             // other packages/kits: ["core-soldier", "arsenal-cs2", "economy", "rounds", "objectives"]
  content: ContentContribution;  // definitions added to a match's content set (items, actors, abilities, statuses, shops, phases…)
  modes: GameModeDef[];          // e.g. "defusal", "practice"
  maps: MapRef[];                // maps this package ships or supports
  input: InputMap;               // action names → default bindings (keyboard, mouse, gamepad)
  client: {
    systems: SystemFactory[];    // client systems this package adds
    hud: HudLayout;              // declarative widget layout
    looks: LookContribution;     // item/actor/entity looks, models, materials, icons
    sounds: SoundContribution;   // cue recipes
  };
  bots?: BrainDef[];             // bot brains this package registers
  scripts?: ScriptRef[];         // server scripts (operator packages; M10)
}
```

- A match is created from `{ packages, mode, map, options }`.
- The engine builds a **content set** (§5.3), validates it, computes its hash, and hands it to the `Sim` (as `ctx.content`) and to the client.
- In the browser: `?game=strike&mode=defusal&map=dust-strike`. On a server: its config file.

### 5.3 Content sets

`createContentSet(packages)`:
- returns one object holding every registry: items, ammo, projectiles, areas, statuses, damage types, profiles, actors, abilities, shops, vehicles, emplacements, drones, mines, teams, modes, difficulties, brains, plus the client-side look registries
- runs `validateContent(set)`:
  - every string reference resolves
  - numeric relations hold (e.g. heat unlock < lock; reload stage shares are consistent)
  - every definition has a look or an explicit `look: "none"`
  - model-atlas limits are respected
- computes `contentHash(set)`, which the server and client compare in the handshake

Sim code reads `ctx.content.items.get(id)` instead of importing global `ITEMS`. Tests build small sets. **There is no global mutation.**

### 5.4 Actors and components

Today's `Soldier` has ~60 gun-centric fields. The target is an **actor** with a core plus optional components:

- **Core:** `id`, `actor` (def id), `team`, `x`, `y`, `vx`, `vy`, `facing`, `alive`, `controller` (human/bot/script), `stats`.
- **Components** (declared by `ActorDef.components`):
  - `hands` (inventory, items, hand state)
  - `stance` (crouch)
  - `abilities`
  - `statuses`
  - `seat`
  - `rig` (presentation: `soldier`, `creature`, `simple`)
- A no-weapon game uses actors without `hands`.
- **Migration path (no rewrite):**
  1. Add `components` to `ActorDef`, with the soldier having all of them.
  2. Make each sim path check the component it needs.
  3. Add new actor definitions (the Heist thief and guard, Lanes heroes).
  4. Narrow `GameModeDef` hooks to `Actor` where they don't need hands.
- **Units:** non-player AI bodies (creeps, towers, turrets, guards in large numbers) are **entities of a `unit` kind** with a body, hp/profile, team, perception and lightweight behaviours. They are damageable by everything that damages soldiers (one `Body` interface for damage, targeting and sight).

### 5.5 Input actions

- Every top-down game keeps `move` and `aim` (`moveX/Y`, `aimAngle`, `aimDist`, `aimZ`).
- `buttons` becomes **a package-declared action set** of up to 32 named actions with default bindings, keycap labels and gamepad mappings. Today's `BUTTON` bits become the shooter set (`fire`, `alt`, `reload`, `use`, …).
- Add `Command.target?: { x, y } | { entity: id }` for abilities and shops.
- Kits interpret actions by name through the package's input map.
- A rebinding UI reads the input map.

### 5.6 Stats and modifiers

- An attribute registry: `maxHp`, `armour`, `speed`, `mana`, `maxMana`, `hpRegen`, `manaRegen`, `damageAmp`, `cooldownReduction`, `attackSpeed`, `visionRange`, `hearing`, `stealth`, ….
- **Modifiers:** add, multiply or override, with a stacking rule, a source (status, item, ability, level, mode) and a duration.
- Evaluated deterministically and cached per tick.
- Today's ad hoc `statusMod(s, "hearing")` / `movement` / `spread` mods become stats.

### 5.7 Abilities (built on the item framework)

An ability is an item-like definition in an `ability` category:
- **Costs:** mana and/or charges.
- **Cooldown:** stored on the instance.
- **Targeting:** self, point, direction, unit, area.
- **Cast type:** instant, cast time, channel (reuse `Soldier.busy` channels).
- **Effects:**
  - launch a projectile (reuse the projectile framework)
  - spawn an area (reuse areas)
  - apply a status or modifier
  - dash or blink (through the shared movement helper)
  - heal or shield
- Plus bot hints, a HUD ability bar widget and a look (icon, VFX style, sounds).

### 5.8 Economy and shop

- **Wallets:** per player and/or team.
- **Income rules as data:** kill rewards by weapon class; round win and loss ladders; gold over time; last hits.
- **Shop definitions:** catalogue, prices, and availability by phase, zone, team and level.
- **`buy` / `sell` match actions,** validated by the sim. Refunds within the buy window.
- **A generic shop UI widget** driven by the shop definition.

### 5.9 Rounds and phases

- A **phase machine:** warmup → freeze/buy → live → round end → (halftime/swap) → match end, with timers.
- Each phase can freeze or limit actions.
- **Round-scoped cleanup** (honour `roundScoped`).
- One **exhaustive `resetForSpawn`:** seat, channel, hands, statuses, put-away state.
- Team swap, spectating the dead, round history, MVP.
- `src/sim/teams/match.ts` (score/clock matches) is the starting point.

### 5.10 Objectives

Entity kinds and data:
- **A carried objective item** (the bomb): drop on death, pick up.
- **Plant and defuse channels** with interruption rules (reuse channels).
- **Objective zones:** bomb sites, capture points, extraction, buy zones (reuse areas or zones).
- **Structures with HP:** towers, cores, doors.
- **Flags.**

Each emits events; modes consume them. Radar and HUD markers are data.

### 5.11 Perception, AI and bots

- **Perception service** (engine), built **once** from today's pieces:
  - `src/sim/los.ts` (`lineOfSight`, `soldiersSee`, `clearLine`)
  - `src/sim/bot-senses.ts` (`inBotView`, hearing)
  - `src/sim/dark-sight.ts`, `src/sim/thermal-sight.ts`
  - smoke and its carves; roofs and canopies; weather visibility
  - `src/sim/team-sight.ts` (sightings)

  Its API:
  - `canSee(viewer, target)`
  - `canSeePoint(viewer, x, y, z)`
  - `heardBy(listener, sound)`
  - a per-tick visibility cache

  It is used by bots, team sight, server interest management, the client fog service, pings and audio.
- **Bot memory** separates **seen** (`{id, x, y, at}`) from **heard** (`{x, y, at, kind}`, with uncertainty). Firing requires a recent *sight*; hearing only steers search (fixes A/B1–B5).
- **Brains registry** (`ActorDef.brain` exists):
  - The bot API is `think(view: BotView, memory, queries) → Command`.
  - `BotView` contains only perception-filtered facts.
  - Think rate and CPU budget per bot.
  - Difficulty as data per brain.
  - Packages add objective behaviours (plant, defuse, lane push).
- **Unit AI:** lightweight behaviours (patrol, lane follow, aggro, attack), group pathing with **flow fields**, budgets per tick.
- **Pathfinding:**
  - Reuse buffers with a generation stamp.
  - Use grid buckets for props and stems.
  - Add HPA* for big maps (M16).

### 5.12 Networking

- **Topology:** a dedicated server (headless Bun) or a listen server (the host plays). Single player is a listen server over loopback (D2).
- **Protocol:**
  - Binary, schema-driven, versioned.
  - Message types: `hello` (protocol version, packages + versions, content hash, map hash), `input`, `snapshot`, `events`, `action`, `chat`, `rpc`.
  - Clock sync.
- **Inputs:** sequence-numbered; each packet carries the last 3 commands (redundancy). The server keeps a jitter buffer per client. The missing-command policy is in A/H3.
- **Snapshots:**
  - Sent at 32 Hz (configurable) from the 64 Hz tick.
  - Delta-compressed against the last acknowledged baseline.
  - Quantised (positions to 1 cm, angles to 16 bits).
  - Per-client priority and bandwidth budget.
- **Interest management:**
  - Each client receives entities its player (or team, where the mode shares sight) can perceive, plus always-relevant state (own team, match state).
  - Audible events arrive within hearing range; radar sightings arrive as last-known markers.
  - **Hidden enemies are never sent.**
- **Events:** every sim event is classified as public-visual, public-audible (with reach), team, owner-only or server-only, and replicated by interest.
- **Client:**
  - A **`ClientWorld`** (replicated state plus an event stream) is what every client system, UI and audio module reads. Nothing reads the `Sim`.
  - Remote entities are interpolated (~2 snapshots, ~60–100 ms).
  - The local soldier is **predicted** (movement, aim, stance, weapon timers, cosmetic muzzle effects) and reconciled by re-simulating unacknowledged inputs on top of each authoritative state.
  - Damage and other actors are never predicted.
- **Lag compensation:** the server keeps ~1 s of hitbox history and rewinds to each shot's client view time (capped at 200 ms) for hitscan and melee.
- **Tools:** a net graph (ping, loss, jitter, snapshot rate, bandwidth), a network conditioner (latency, loss, jitter) for tests and dev, and packet capture for tests.

### 5.13 Scripting (server-side)

- **Host:** `ScriptHost` runs on the server (and in single player's local server).
  - One isolate per script, called synchronously at defined points of the tick.
  - CPU budget per tick and per handler; memory limit.
  - A throwing or overrunning script is disabled and reported; the server keeps running.
  - A deterministic environment: seeded RNG and tick time only.
- **API v1** (typed, versioned `.d.ts`):
  - **events:** sim, round and match
  - **hooks:** damage, heal, spawn, death, buy, pickup, chat, command, and pre/post step (the "F8 hook layer")
  - **queries:** players, entities near a point, line of sight, map, rules
  - **actions:** give or take items; set stats or modifiers; apply statuses; damage or heal; teleport; spawn entities, areas or projectiles; set rules; end the round; announce; HUD text and markers; play a sound cue
  - **timers**
  - per-server **key–value storage**
  - **cvars and console commands**
  - **bot brains** (M11)
- **Packaging:** an operator "server package" (manifest, scripts, data content, maps). Data parts are sent to clients (D5).

### 5.14 Maps

- **Map format v2 (JSON):**
  - layers: tiles, heights, materials, covered/roof materials
  - props and lights
  - placements typed by package: spawns, buy zones, bomb sites, lanes, towers, loot, zone centres
  - navigation hints
  - metadata: supported packages and modes, author, size
- The map builder (`src/maps/builder`) emits v2. The ASCII format remains a loader.
- **Validation:**
  - spawns not inside solids
  - every spawn and objective reachable
  - bounds
  - texture limits
- **An in-browser editor** with test-play through the local server (M12).

### 5.15 Rendering at scale

- **Robustness** (M1):
  - fail-closed occlusion
  - probe draws with `getError()`
  - optional programs non-fatal
  - context restore
  - `MAX_TEXTURE_SIZE`-aware level textures
  - a pass-state helper
  - a single texture-unit table
- **Big worlds** (M16): chunked level textures (wall distance, decals, melt) with streaming, LRU caches and incremental uploads.
- **Tile-based GPUs** (Apple Silicon, mobile; track P): move the body pre-passes out of the HDR pass into one scratch atlas.
