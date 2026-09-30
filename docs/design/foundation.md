# Echo Strike — foundation design (F0)

The design for [ROADMAP.md](../ROADMAP.md) Phase 1, "Foundation" (F1–F8): the definitions, registries and frameworks
that every feature of phases 3–8 and the "later" list builds on, the path from today's sandbox to them in small
behaviour-preserving steps, and how the result stays fast, deterministic and good-looking. It follows the roadmap's
eight architecture rules and is more specific than they are; where the two differ, this file wins.
[ARCHITECTURE.md](../ARCHITECTURE.md) takes each contract as its package lands.

Written against `main` at `3cc6aa0` (the weather, the skins, the fallen and the map placements rounds). The skins'
client half and the Dust Valley builder were in the working tree; crouch had not started. §3.13 says how each fits.

**Status:** P0 (groundwork) has landed — the import rule, `sim/registry.ts`, the golden master in `tests/golden/`
and the three splits; §5.2 says what, and what the next packages need to know. P1, P3a, P6a, P7a and P7b can start.
P1 (the world) has landed too: dummies, grenades, weapons on the floor, racks and item spawns are entities on one
store, and the sim's queries go through the spatial hash (§5.2 P1 says what the next packages need to know); P2,
P3b (with P3a), P4 (with P2.1, P3a.2) and P7c can start. P3a (item definitions and behaviours) has landed as well
(§5.2 P3a): P3b can start now, and P4 once P2.1 lands. P2 (damage and status) has landed (§5.2 P2), with the
flashbang rework, the whiteout hiding the HUD's world tags and hit zones: P4 can start, P5 after P4.1, P7d now, P8
after P6b. P3b (the inventory by categories) has landed (§5.2 P3b): P3c can start, P6b once P6a lands, P7a.2 once
P7a.1 does, and plain Phase 3 guns once P7a.1 and P7b.1 do. P7a (the looks) has landed (§5.2 P7a, with the recipe for
a new gun: a definition, a look and a model): events name items by id, and the effects, the audio, the rig, the HUD
and the kill feed read an item's look. P7b (the model atlas) has landed (§5.2 P7b): a gun, an item, later a vehicle
is a model of parts drawn by one shader loop, and today's weapons are drawn from parts. P3c (the item mechanics) has
landed (§5.2 P3c): weight, the bots' item hints, the commands' vertical aim, items and worn slots, and bursts, charges,
spin, heat, modes, toggles, regen, consume, deploy and detonate — so every item of phases 3–6 is a definition (plus
its look, and a deployable's entity kind).
P6a (teams) has landed (§5.2 P6a): teams are indices into `state.teams` with a relation matrix — any number of them,
allies, neutrals, a free-for-all — and every friend-or-foe rule, sim and client, asks it; a team's colours and kits are
its look's (the soldier palette's rows): P6b can start.
P6b (game modes) has landed (§5.2 P6b): a sim is made with its mode — the Sandbox by default, today's rules behind
`GameModeDef`; Team Deathmatch and Deathmatch are the first real ones, with a generic mode HUD — and every soldier
fights in an actor's body (`ACTORS`: the soldier); assists (K · A · D) came with it: P8 can start.
P4 (projectiles) has landed (§5.2 P4): today's grenades are three projectile definitions; the bounce, ballistic and
rocket motions, arming, impact and proximity triggers, swept strikes on the world and on bodies, the launcher
behaviour with its solved pitches, and the `launch` and `incoming` events are in — an RPG, a grenade launcher or a
mortar is a definition away (plus its look); P5 can take the smoke clouds over (`sim/smoke-clouds.ts`).
P7c (entity renderers) has landed (§5.2 P7c, with the recipe for drawing a new entity kind): the world's entities are
drawn by kind, and thrown grenades and racks' guns with their items' models; the smoke clouds (area entities since
P5.1) are the next kind to move onto a renderer.

Contents: [0 On one page](#0-the-design-on-one-page) · [1 Where the code is closed](#1-where-the-code-is-closed-today)
· [2 Principles](#2-principles) · [3 Target design](#3-target-design) · [4 Coverage](#4-coverage-every-roadmap-item)
· [5 Migration](#5-migration-plan) · [6 Testing](#6-testing-strategy) · [7 Performance](#7-performance) ·
[8 Risks](#8-risks)

---

## 0. The design on one page

| # | Decision | Why |
| --- | --- | --- |
| 1 | **Soldiers stay the actors; every other world object is an entity.** `state.soldiers` keeps the commanded, rigged, inventory-carrying bodies (bots, and later zombies and hostages through an `ActorDef`). Everything else — grenades and every projectile, weapons on the floor, racks, dummies, smoke / fire / gas, mines, portals, emplacements, drones, vehicles, wrecks, flags, bombs — is a flat plain record in **one array, `state.entities`**, with a common header (`id, kind, x, y, z, vx, vy, vz, angle, owner, team, dead`) and its kind's own fields. | Soldiers are most of today's code paths and tests; making them generic entities buys nothing. The world objects are what the roadmap multiplies. |
| 2 | **Content is data, behaviour is code.** Content registries (items, ammo, projectiles, areas, statuses, damage types, vehicles, emplacements, teams, actors) hold JSON-shaped definitions without functions; code registries (item behaviours, entity kinds, projectile motions, payloads, drive models, brains, game modes, placement spawners) hold behaviour, looked up by the `kind` string a definition names. | "Adding a gun = one definition + its look" (rule 1), no `if (id === "…")`; later, content packs can be plain JSON (asset loading). This is the answer to "a class per vehicle": a `VehicleDef` plus the `vehicle` entity kind plus a drive model — not class instances in the state, which must stay plain data for snapshots and the network. |
| 3 | **One tick, fixed phases.** Soldiers in roster order, then entity phases (control, loose, spawners, static, deployed, status, projectile, area, mode), each in id order; the phases reproduce today's `stepDrops → stepDummies → stepGrenades` order exactly. | Determinism, and "the current behaviour exactly" during the migration. |
| 4 | **Derived indexes live outside the state**: the spatial hash (4 m cells, synced at phase starts, padded queries, results sorted by id), id maps, the per-face lookup, the tile-change overlay's caches. | Snapshots and hashes cover only plain data; a restore rebuilds the rest. |
| 5 | **One damage path.** `applyDamage(ctx, targetId, DamageInfo)` with a damage type and penetration, hooks, resistance profiles (soldier armour, facing armour, thresholds, breakable tiles) and **status effects as data in the state** (`Soldier.status`, `Entity.status`), ticked in their own phase. | Rule 3; one place for god mode, friendly fire, armour, vehicles, shields and scripts. |
| 6 | **Items v2.** An `ItemDef` has a category, weight, ammo, and one `ActionDef` per button (Fire, Alt); the action's `kind` picks a behaviour (hitscan, projectile, beam, stream, melee, throw, deploy, consume, toggle, zoom, detonate). The inventory is an ordered list of `ItemInstance`s keyed to categories (keys 1–7; 1–4 keep today's numbers). The trigger state machine (auto, semi, bolt, pump, the kept press) is shared by every firing behaviour. Mounted guns fire through the same behaviours via a `Wielder`. | Rule 4; today's five weapons and three grenades become eight definitions with the same numbers. |
| 7 | **Projectiles and areas are entity kinds configured by definitions**: `ProjectileDef` (motion, fuse, arming, what sets it off, payload) and `AreaDef` (lifetime, drift on the one wind, sight blocking and carving, statuses it applies, what smothers it). Payload handlers (blast, flash, area, portal, spawn) are shared by grenades, rockets, shells, mines, satchels, barrels and vehicles. | Rule 5; HE, flash and smoke become three projectile definitions with today's constants. |
| 8 | **Seats and mounts.** Vehicles, emplacements and the drone are entities with seats; a seated soldier's command drives its seat's control (drive, aim, fly); a remote seat leaves the body where it stands (the drone pilot). | Phases 7–8 without special cases in the soldier loop. |
| 9 | **Teams are indices into `state.teams` with a relation matrix** (a team hostile to itself is free-for-all). A `GameModeDef` owns loadouts, spawning, respawn, scoring, rounds and win conditions; Sandbox is the first mode and carries today's rules. | Rule 6; zombies, DM, TDM, CTF, defusal, hostages. |
| 10 | **Presentation keyed by the same ids**: `ItemLook` (model, hold, anchors, reload and cycle styles, fire-effect style, sound look, icon), entity-kind renderers, team, status and mode looks. One data-driven **model shader** draws guns, items, projectiles, emplacements and vehicles from a parts atlas (a texture), the way the skins round made a skin a parameter set rather than a shader. | Rule 7; 35 guns without 35 GLSL functions, and every item as well modelled as the soldiers. |
| 11 | **Hooks** — ordered, deterministic lists in the sim: pre/post step, damage, heal, spawn, death, use, interact, every event. Bots' hearing becomes the first event hook; modes and later scripts register the rest. | Rule 8; the scripting surface. |
| 12 | **Migration in ~40 small commits in 9 work packages**, each green, each proven to change nothing by a golden-master event log recorded before the first change. New guns can start once items v2, the looks registry and the model atlas land; projectiles, areas, modes and hooks proceed in parallel. | "Current behaviour exactly"; parallel agents. |

**How to read.** §1 is the inventory of what is closed today. §3 has the interfaces, one subsection per F-task plus
seats (§3.8), determinism (§3.12), the work in flight (§3.13) and recipes (§3.14). §4 maps every roadmap item to what
it needs. §5 is the order of work. Names in `UPPER_SNAKE` are registries; `code` in tables is a type, field or file.

---

## 1. Where the code is closed today

The M0 contracts were sized for the sandbox. Every place below is one the roadmap will hit; line numbers are at
`3cc6aa0`. What is already open is listed at the end, and stays.

### 1.1 Identifiers and state (sim)

| Where | What is closed | Hit by |
| --- | --- | --- |
| `sim/types.ts:13-14` | `Team = 0 \| 1`, `TEAMS` | N teams, free-for-all, zombies, hostages |
| `sim/types.ts:17-19` | `Slot = 0..3`, `SLOT`, `SLOT_COUNT` | inventory by categories |
| `sim/types.ts:21-27` | `GunId`, `GrenadeKind`, `WeaponId`, `GRENADE_KINDS`, `DamageSource` unions | every new item; damage from mines, fire, vehicles, statuses |
| `sim/types.ts:32-34` | `EYE_HEIGHT`, `AIM_HEIGHT`: one height for every body | crouch, drones, vehicle gunners |
| `sim/command.ts:57, 81, 86` | `slot` sanitised to 0..3; `aimDist` ≤ 64 m | seven category keys, direct selection, mortar targeting |
| `sim/state.ts:160-167` | inventory = a 3-tuple of `slots` + `grenades: Record<GrenadeKind, number>` + `grenadeKind` + `activeSlot` / `lastSlot` | categories, stacks, weight, equipment |
| `sim/state.ts:193-194` | flash blindness as two soldier fields | burning, bleeding, gassed, deafened, dazed |
| `sim/state.ts:412-418` | one array per object type: `grenades`, `smokes`, `drops`, `dummies`, `racks` | every new world object |
| `sim/state.ts:444, 454-479`; `loadout.ts:38-56` | the default loadout written into `createSoldier` and `resetLoadout`; `SoldierInit.primary: GunId` | game modes, the give-weapon picker |
| `sim/events.ts:12` + `hitscan.ts:77` | `BodyKind = "soldier" \| "dummy"` | vehicles, drones, emplacements, breakables as targets |
| `sim/events.ts` | `weapon: WeaponId`, `kind: GrenadeKind`; `grenadeId` in `explode`, `flash`, `smoke`, `push` | rockets, mines, satchels, vehicles going off |
| `sim/skins.ts:17` | `SKINS_PER_TEAM = 4` for every team | the team registry |
| `sim/map-types.ts:147, 185, 233` | a rack's / prop's `weapon?: GunId` | any item on a rack or a spawn |
| `sim/map-placements.ts:78` | `placementTeam` accepts only 0 and 1 | N teams |

### 1.2 Behaviour (sim)

| Where | What is closed | Hit by |
| --- | --- | --- |
| `sim/weapons-data.ts:8-12, 70, 94` | `FireMode`, `HoldStyle`, `ReloadKind` unions; one `WeaponDef` shape for guns, the knife and grenades (grenades carry dummy gun fields); `WEAPONS` keyed by the closed union | every behaviour the roadmap adds |
| `sim/weapons.ts:60-61, 85` | `def.mode === "melee"` / `"throw"` branches; `needsPress = semi \|\| bolt` | beam, stream, deploy, consume, toggles, charge and burst triggers |
| `sim/spread.ts:115` | `def.mode === "bolt"` | new triggers |
| `sim/firing.ts:37`, `blast.ts:142`, `damage.ts:106`, `bot-senses.ts:96, 155, 167`, `sim.ts:82` | teammates = `a.team === b.team` | relations (allies, free-for-all, neutral hostages) |
| `sim/firing.ts:33-49`, `grenades.ts:143-148`, `sim.ts:190-195` | what a bullet, a grenade or a step meets = living soldiers + standing dummies, rebuilt per call (O(n²) per tick for movement) | vehicles, drones, shields, breakables; many bodies |
| `sim/damage.ts:22-37, 52-60` | `DamageInfo` without a type or penetration; `damageTarget` switches soldier / dummy; one armour rule | damage types, facing armour, statuses, breakables |
| `sim/damage.ts:93-119` | death = score + respawn clock + dropped gun (game-mode logic inside damage) | game modes |
| `sim/reload.ts` | `mag` / `shell` only, fixed stage shares | belts, rockets, cells, fuel |
| `sim/switching.ts:45, 78`; `loadout.ts:11, 20` | Q's fallback `[older, 2, 1, 0, 3]`; grenade cycling on slot 3; the grenade slot is 3 | categories |
| `sim/soldiers.ts:30, 38` | `activeWeapon` from the slot tuple; speed from the held weapon only | weight |
| `sim/drops.ts:32, 117-138, 173` | racks default to three guns; only slots 0 / 1 drop and pick up | any item on the floor |
| `sim/grenades.ts:37, 135-136, 151` | `FUSE` by kind; `if (g.kind === "he") … else if ("flash") … else smoke`; smoke goes off at rest | every projectile |
| `sim/blast.ts` | HE, flashbang and smoke wired to grenades | rockets, 40 mm, mortar, mines, satchels, barrels, vehicles |
| `sim/blast-push.ts:87, 97` | pushes drops and grenades by name | every loose thing |
| `sim/bots.ts:60-71, 205-240, 306-340` | `BOT.burst`, `range`, `fireRange` keyed by `GunId \| "knife"`; trigger by fire mode; `weaponSlot` chooses 0 / 1 / 2 | any gun; bots with new items and seats |
| `sim/sim.ts:150-152, 185-186` | the tick calls `stepDrops`, `stepDummies`, `stepGrenades`; `populate` makes dummies and racks | every entity kind; map placements |

### 1.3 Presentation (client, renderer, audio, UI)

| Where | What is closed | Hit by |
| --- | --- | --- |
| `client/rig/pack.ts:16` | `WEAPON_KIND` numbers 1–8 read by the shader | every item model |
| `client/rig/holds.ts:41-146` | `WEAPON_GEOMETRY` by `WeaponId`; four holds; per-id tweaks | bullpups, launchers, heavy guns, shields |
| `client/rig/reloads.ts:63-127, 219-226` | reload keys per weapon (`id === "sidearm"`, `"longshot"`); the shell reload is the Scattergun's geometry; `CYCLE_TIME` by id | reload and cycle styles |
| `client/rig/actions.ts:224` | `inHand === "knife"` | the melee family |
| `render/glsl/entity-weapon.ts:151-205` | one GLSL function per gun, `kind` switches, bore and lengths by kind number | 35 guns |
| `render/glsl/entity-grenade.ts` | three grenade kinds as shader branches | throwables, projectiles |
| `render/glsl/entity-soldier-skins.ts:76` (in flight) | `RAIDER = team < 0.5`; skin rows = team × 4 | N teams |
| `client/systems/effects-palette.ts:89, 139` | `GUN_LOOK`, `ARC_COLOR` by id | fire-effect styles |
| `client/systems/effects-guns.ts:90, 193`; `effects-impacts.ts:57, 195-196` | `=== "scattergun"` (pellets), `=== "he"` (blast) | pellets and blasts from data |
| `client/systems/effects-grenades.ts:26, 42, 145, 194` | `GRENADE_LOOK`, trails, rolling by kind | projectile looks |
| `client/systems/effects-blasts.ts` | explosion, flash and smoke looks fixed to the three grenades | payload looks |
| `client/tracer.ts:26` | `TRACER_SOURCES` = the four gun ids | any hitscan item |
| `client/aim.ts:16-20`; `client/controls.ts:27-40` | the grenade slot is 3; keys 1–4 | categories, throw / deploy aim |
| `client/interpolate.ts:37-39` | captures soldiers, grenades and drops by name | entity kinds |
| `client/systems/soldiers.ts:339-349` | draws dummies and drops from their arrays | entity renderers |
| `client/game.ts:63-72, 174` | the roster: teams 0 / 1, guns per team | teams, modes |
| `audio/cues.ts:150-151, 195, 232-236, 305-318` | casing and cycle delays, blows, pellets by id; every explosion is `"he"` | sound looks |
| `audio/synth-guns.ts:33-81, 97-176`; `audio/catalog.ts` | `SHOTS` for four guns; cycle, reload, draw by id; the `GUNS` list | sound looks |
| `ui/format.ts:16-20, 115`; `ui/glyphs.ts:10` | `TEAM_NAME` / `TEAM_CSS` by `Team`; `GRENADE_SHORT`; four owned slots; glyphs by `DamageSource` | team looks, categories, icons |
| `ui/killfeed.ts:45-46`, `ui/roster.ts:11-17`, `ui/scoreboard.ts:31, 65`, `ui/hud-view.ts:13` | two teams; four slot keys | teams, categories |
| `core/input.ts:21-61` | actions `slot1`–`slot4` | category keys, equipment, crouch, seats |

### 1.4 Already open (keep)

The per-track lists (client systems, entity shaders, scenarios, debug helpers) and their frozen mergers; the
append-only registries (`sim/events.ts`, `BUTTON`, `sim/map-types.ts`, particle kinds, the uniform `LAYOUT`,
`DECAL_KIND`, `PLACEMENT_KINDS`); `SimRules` in the state; the one 2.5D line rule (`traceLine`) that already takes
any start height and slope; `windAt()` from the weather round; `PROP_INFO`; the skins' "a look is a parameter set"
tables; typed map placements and the road graph. These are the patterns the foundation extends.

---

## 2. Principles

Every package keeps these; tests hold them (§6).

1. **Plain state.** `SimState` is JSON-shaped: numbers, strings, booleans, `null`, arrays, plain objects — no
   `undefined`, classes, `Map` / `Set`, typed arrays or functions. `hash(JSON.parse(JSON.stringify(state)))` equals
   `hash(state)`. Fields are appended, never repurposed (as today).
2. **Data and code are separate registries.** Content registries hold definitions without functions (a content pack
   could be JSON). Code registries hold behaviour, keyed by the `kind` string a definition names. No gameplay,
   presentation or bot code names an item, projectile, area or vehicle id: a lint test searches `src/` for the
   legacy ids outside `src/sim/content/` and `src/client/looks/`.
3. **Registries are append-only.** Built at boot from ordered lists; duplicate ids throw; definitions are deep-frozen;
   nothing is removed. The content hash (every definition, in order) is what a server and client compare later.
4. **Ids.** Soldiers and entities share `state.nextId` (as today). Item instances take theirs from a second counter,
   `state.nextItemUid`, so migrating inventories moves no existing id.
5. **Order.** Soldiers in roster order; entities by phase, then id; queries return ids ascending; nothing iterates a
   `Map`, `Set` or object whose order depends on history (derived `Map`s are built in id order).
6. **Randomness.** `state.rng` for discrete decisions (as today: bots, flung weapons). Per-shot and per-entity
   variation from stateless hashes of (id, counter, salt), as `shotJitter` does — adding an entity never shifts
   another's dice.
7. **Commands are the only input.** New `Command` fields are optional, sanitised and appended; sandbox actions outside
   `step()` stay the only other writes (`addSoldier`, `removeSoldier`, `reset`, `setSkin`, and new `give`).
8. **Events are notifications, hooks are interventions.** Events stay append-only (new types, new optional fields; a
   field's type may widen from a closed union to `string`). Listeners never write the sim; hooks may, at defined
   points, deterministically.
9. **Presentation is keyed by the same ids** and never reached by the sim. The renderer still sees only `FrameView`.
10. **Small modules.** 200–400 lines, 800 at most (tested). Content lives in family files (`items-rifles.ts`, …).

---

## 3. Target design

### 3.1 File layout

New code goes into folders; an existing file moves only inside the package that rewrites it, in a commit that does
nothing else. `tests/conventions.test.ts` learns folders first (it allows only `./` imports inside `src/sim` today).

```
src/sim/                      the core stays where it is: sim, context, command, events, state, types, random, hash
  registry.ts                 Registry<T>, deep freeze, content hash                                        (P0)
  hooks.ts                    hook lists                                                                     (F8)
  world/                      entity.ts (Entity, EntityKindDef, PHASE, LAYER), world.ts (store, phases),     (F1)
                              spatial-hash.ts, bodies.ts (BodyShape, lines against bodies), interact.ts
  damage/                     damage.ts (applyDamage), profiles.ts, status.ts, heal.ts, tiles.ts             (F2)
  items/                      types.ts, inventory.ts, trigger.ts, wielder.ts, behaviours.ts + one file per    (F3)
                              behaviour (hitscan, melee, throw, zoom, projectile, beam, stream, deploy, consume,
                              toggle, detonate); reload.ts, spread.ts, switching.ts move in here
  projectiles/                projectile.ts (the kind), motion-bounce.ts (today's grenade-physics.ts),          (F4)
                              motion-ballistic.ts, motion-rocket.ts, throw.ts (today's grenade-throw.ts),
                              payloads.ts, blast.ts, flash.ts
  areas/                      area.ts (the kind), smoke.ts, smoke-carve.ts, apply.ts (statuses, smothering)  (F5)
  teams/                      teams.ts (relations), actors.ts, modes.ts, mode-sandbox.ts                     (F6)
  seats/                      seats.ts, controls.ts, vehicle.ts, drive-wheeled.ts, drive-tracked.ts,          (ph. 7–8)
                              emplacement.ts, drone.ts
  placements.ts               map placement kind → spawner (vehicles, emplacements, item spawns …)           (F1)
  content/                    THE DATA: damage-types, statuses, ammo, categories, items-<family>.ts,
                              projectiles, areas, mines, vehicles, emplacements, drones, teams, actors, modes;
                              index.ts fills and freezes the registries in one fixed order
src/client/looks/             item-looks-<family>.ts, models-<family>.ts (parts), holds, reload-styles,       (F7)
                              fire-styles/, sound-looks, icons, team-looks, status-looks, mode-huds
src/client/renderers/         one file per entity kind + renderers-<track>.ts lists (as client systems)       (F7)
src/render/glsl/entity-model.ts, model-atlas.ts   the parts shader and the atlas packer                       (F7)
```

### 3.2 Registries

```ts
// src/sim/registry.ts
export interface Def { readonly id: string }

/** An ordered, append-only set of definitions by id. Order = registration order (content/index.ts fixes it). */
export class Registry<T extends Def> {
  private readonly byId = new Map<string, T>();
  private readonly list: T[] = [];
  constructor(readonly what: string) {}

  add(...defs: readonly T[]): this {
    for (const d of defs) {
      if (this.byId.has(d.id)) throw new Error(`Duplicate ${this.what} "${d.id}"`);
      const frozen = deepFreeze(d);
      this.byId.set(d.id, frozen);
      this.list.push(frozen);
    }
    return this;
  }
  get(id: string): T {
    const d = this.byId.get(id);
    if (!d) throw new Error(`Unknown ${this.what} "${id}" (known: ${this.list.map((x) => x.id).join(", ")})`);
    return d;
  }
  find(id: string): T | undefined { return this.byId.get(id); }
  get all(): readonly T[] { return this.list; }
  /** Index in registration order: what a shader or a network packet may carry instead of the string. */
  index(id: string): number { return this.list.indexOf(this.get(id)); }
}

/** Every content registry hashed in a fixed order: equal on server and client, or they refuse to play. */
export const contentHash = (): number => hashValue(CONTENT_REGISTRIES.map((r) => [r.what, r.all]));
```

Content registries are module singletons (`ITEMS`, `AMMO`, `CATEGORIES`, `DAMAGE_TYPES`, `PROFILES`, `STATUSES`,
`PROJECTILES`, `AREAS`, `MINES`, `VEHICLES`, `EMPLACEMENTS`, `DRONES`, `TEAMS`, `ACTORS`), filled by
`src/sim/content/index.ts` in one order whatever imports it first; `Sim` records `contentHash()` at construction.
Tests may add test-only definitions under ids that start with `test-`. Code registries (`BEHAVIOURS`,
`ENTITY_KINDS`, `MOTIONS`, `PAYLOADS`, `DRIVES`, `CONTROLS`, `BRAINS`, `MODES`, `SPAWNERS`) are plain `Record`s
built in code: adding a behaviour is code and review; adding content is data.

### 3.3 The world: entity store, kinds, phases, spatial hash (F1)

**The record.** Plain, flat, one array (`state.entities`, appended to `SimState`), in id order:

```ts
// src/sim/world/entity.ts
export type EntityKindId = string;

/** The header every world object has. A kind adds its own fields beside these (flat: a grenade's `fuse`, a pickup's `item`). */
export interface Entity {
  readonly id: number;            // from state.nextId, shared with soldiers
  readonly kind: EntityKindId;    // "projectile", "pickup", "rack", "dummy", "area", "mine", "portal", "emplacement", "drone", "vehicle", "wreck" …
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** What the renderer turns it by, interpolated: a grenade's tumble, a pickup's rotation, a rocket's or a hull's heading. */
  angle: number;
  /** The soldier credited for what it does (-1: the map). */
  owner: number;
  /** Who it fights for (-1: nobody): friendly fire, triggers, the fog of war. */
  team: TeamId;
  /** Died this phase: skipped by queries, compacted at the phase's end. Never true between ticks. */
  dead: boolean;
}

/** A kind's fields, declared once: its factory is the only place that writes the whole record (fixed key order). */
export interface PickupEntity extends Entity {
  item: ItemInstance;             // the item lying there (a gun keeps its magazine and reserve)
  spin: number;                   // rad/s while it tumbles (today's DroppedWeapon.spin; its `rot` is the header's angle)
  age: number;                    // s on the floor (despawn)
  rack: number;                   // entity id of the rack or item spawn holding it (-1: loose) — today's `fromRack`
}
```

**The kind** (code registry `ENTITY_KINDS`):

```ts
export interface EntityKindDef<E extends Entity = Entity> {
  readonly id: EntityKindId;
  /** When it steps (PHASE); undefined: it never steps (a wreck, a portal). */
  readonly phase?: Phase;
  /** Spatial-hash layers it is found under (LAYER bits; 0: not indexed), and how far it reaches from x, y. */
  readonly layers: number;
  extent(e: E): number;
  /** The client draws it between ticks (projectiles, pickups, vehicles, drones). */
  readonly interpolate: boolean;
  /** Cleared when a mode starts a round (projectiles, areas, loose pickups, mines). */
  readonly roundScoped: boolean;
  step?(ctx: SimContext, e: E): void;
  /** What a bullet, a blade, a blast or an area meets (null: nothing now, e.g. a dummy lying down). */
  body?(e: E): BodyShape | null;
  /** A blow landed (after hooks and resistance). Default: `hp` / `maxHp` fields, `destroyed` at 0. */
  damage?(ctx: SimContext, e: E, info: DamageInfo): number;
  destroyed?(ctx: SimContext, e: E, info: DamageInfo): void;
  /** Something walked into, drove over or crossed it (mines, tripwires, zones, flags). */
  trigger?(ctx: SimContext, e: E, by: number): void;
  interact?: InteractDef<E>;
  seats?(e: E): readonly SeatDef[];
}

export const PHASE = { Control: 10, Loose: 20, Spawners: 21, Static: 30, Deployed: 35, Status: 40, Projectile: 50, Area: 60, Mode: 90 } as const;
export const LAYER = { Body: 1, Trigger: 2, Interact: 4, Blocker: 8, Area: 16 } as const;
```

**The tick** (`Sim.step`), with today's order kept:

| Stage | Phase | What steps | Today |
| --- | --- | --- | --- |
| hooks | — | `preStep` hooks | — |
| think | — | brains build commands for bots without one (soldier bots, later zombies, drivers, gunners) | `botCommands` |
| actors | — | each soldier in roster order: a seated soldier drives its seat's control (§3.8); else move, flashlight, items (`stepHands`); or dead | the soldier loop |
| control | 10 | vehicles, drones and emplacements integrate what their seats asked | new |
| loose | 20 | pickups tumble, settle, despawn | `stepDrops`, drops part |
| spawners | 21 | racks and item spawns refill | `stepDrops`, racks part |
| static | 30 | dummies stand up and heal | `stepDummies` |
| deployed | 35 | mines, tripwires, satchels arm and trigger; portals; turrets | new |
| status | 40 | status effects tick on soldiers and entities | `decayBlind` at the top of `stepGrenades` |
| projectile | 50 | everything in flight | the grenade loop |
| area | 60 | smoke, fire, gas: age, drift, carve, smother, apply | `stepSmokes` |
| mode | 90 | the game mode's tick: timers, waves, win checks | new |
| hooks | — | `postStep` hooks | — |

Rules: within a phase, entities step in id order. An entity created during the tick steps in its own phase if that
phase has not run yet — so a grenade thrown in the actor stage flies the same tick, and a cloud popped by a grenade
ages the same tick, exactly as today. Dead entities are compacted at the end of each phase (a stable filter), so a
grenade that went off is gone before the area phase, as today's `splice` makes it.

**The world API** (`ctx.world`; `SimContext` gains `world` and `hooks`):

```ts
export interface World {
  spawn<E extends Entity>(kind: EntityKindDef<E>, fields: Omit<E, "id" | "kind" | "dead">): E;   // takes an id, emits `entity`
  remove(e: Entity, reason: string): void;                                                        // marks dead, emits `entityEnd`
  get(id: number): Entity | undefined;
  /** Every live entity of a kind, in id order (cached per phase). */
  all<E extends Entity>(kind: EntityKindDef<E>): readonly E[];
  /** Ids (soldiers and entities) under `layers` within r of (x, y), ascending. `out` is reused. */
  near(x: number, y: number, r: number, layers: number, out: number[]): number[];
  /** Ids under `layers` whose extent comes within `pad` of the segment, ascending. */
  along(x0: number, y0: number, x1: number, y1: number, pad: number, layers: number, out: number[]): number[];
  /** The areas that block sight (smoke), ≤ MAX_SMOKES, id order: what lineOfSight, the eye row and bots read. */
  sightBlockers(): readonly AreaEntity[];
}
```

**The spatial hash** is derived: never in the state, rebuilt on construction, `reset()` and snapshot loads.

- 4 m cells over the map (things off the map clamp to edge cells). A thing sits in every cell its extent overlaps
  (a vehicle 3–6 cells, a smoke cloud up to 9). Living soldiers are indexed under `LAYER.Body`.
- `sync()` at the start of the actor stage and of every entity phase re-buckets what moved to another cell (an
  integer compare per thing). Spawns and removals update it at once.
- Queries pad by `HASH_PAD` = 1 m — more than anything indexed moves between two syncs (a soldier 0.08 m a tick, a
  vehicle at 30 m/s 0.47 m) — then test exact live positions and return ids ascending. Results are therefore
  exactly those of today's linear scans, only faster; projectiles are never query targets (they sweep their path
  against the hash themselves, §3.6).
- A test-only `verify()` compares the buckets with a rebuild after every tick of the soak tests.

Where order mattered, callers keep it: movement resolves bodies before props, soldiers (roster order) before dummies
(`sim.ts:190-195`), so its query sorts by (soldier first, roster index, id); shots and blasts sort by id (a tie at the
same distance to two bodies has probability zero).

**Bodies.** What a bullet, blade, blast or area can hit — soldiers, dummies, vehicles, drones, emplacements,
breakable props — is a `BodyShape`:

```ts
export interface BodyShape {
  readonly shape: "circle" | "box";
  readonly r: number;          // circle radius, or a box's half length along the entity's angle
  readonly hw: number;         // a box's half width (0 for a circle)
  readonly z0: number;         // the height band it fills: a standing soldier 0–1.8 m, crouched 0–1.2, a drone 3.7–4.3,
  readonly z1: number;         //   a Humvee 0–1.9, its exposed gunner 1.6–2.4
  readonly profile: string;    // resistance profile id (§3.4)
}
```

`bodiesAlong(ctx, line, filter)` replaces `traceRay`'s circle loop: a line (start, floor direction, rise, length) meets
a body where it enters its circle or box **and** its height there is inside the band. Today's rays are level at
1.2 m and every body spans 0–1.8 m, so the results are identical; crouch, drones and gunners fall out of the heights.
`Target` (hitscan) becomes `{ id, x, y, shape }`; `BodyKind` widens to a string (`"soldier"` or an entity kind).

**Interactions** (E): kinds may declare what E does to them.

```ts
export interface InteractDef<E extends Entity> {
  readonly reach: number;      // m from the soldier's centre (today's PICKUP_RADIUS 1.2)
  readonly hold: number;       // s to hold E (0: a press): defusing, leading a hostage, rearming
  readonly prompt: string;     // text id for the HUD's hint ("pick-up", "enter", "man", "defuse", "resupply")
  can(ctx: SimContext, s: Soldier, e: E): boolean;
  use(ctx: SimContext, s: Soldier, e: E): void;
}
```

E picks the nearest interactable under `LAYER.Interact` within its reach and with a clear floor line (`tilesClear`,
today's rule), then the lowest id; a hold starts `Soldier.busy` (§3.5). Today's `tryPickup` is the pickup kind's
`use`, `reachable` its `can` (a loose weapon only once it is below 0.5 m; a racked one always).

**Example — the dummy as a kind** (behaviour unchanged, only where it lives):

```ts
export interface DummyEntity extends Entity { facing: number; radius: number; hp: number; maxHp: number; lastHit: HitInfo | null; resetTimer: number }

export const DUMMY: EntityKindDef<DummyEntity> = {
  id: "dummy", phase: PHASE.Static, layers: LAYER.Body, interpolate: false, roundScoped: false,
  extent: (e) => e.radius,
  body: (e) => (e.resetTimer <= 0 ? { shape: "circle", r: e.radius, hw: 0, z0: 0, z1: 1.8, profile: "dummy" } : null),
  step: stepDummy,        // today's stepDummies, for one dummy
  damage: damageDummy,    // today's damageDummy: the whole blow reported, hp floored at 0, falls over, stands up after 3 s
};
```

**What moves onto the store**: dummies → `dummy`; grenades → `projectile` (§3.6); drops → `pickup`; racks → `rack`
(an item spawn drawn as the rack prop; `placements.ts` makes one for every `item` placement too); smoke clouds →
`area` (§3.7). New kinds are born there. Placements spawn entities through `SPAWNERS[placement.kind]` at `populate()`
(the map round's `PLACEMENT_KINDS` stay the map vocabulary: `car`, `pickup`, `humvee`, `tank` → a vehicle of that
def; `mg`, `mortar` → an emplacement; `drone-station` → a station; `item` → an item spawn).

**Client side.** `Interpolator.capture` walks soldiers and every entity whose kind has `interpolate`. Generic
`entity` / `entityEnd` events let systems drop per-entity caches (today `effects` clears grenade headings on
`explode` / `flash` / `smoke`). Drawing moves to entity renderers (§3.10).

### 3.4 Damage, resistance, status effects, healing (F2)

**The blow.** `DamageInfo` keeps today's fields (`damage` is the raw amount before resistance) and gains four:

```ts
export interface DamageInfo {
  attackerId: number;          // the soldier credited (-1: the world)
  source: string;              // what did it: an item ("ak47", "he"), an entity def ("humvee"), a status ("burning"), "world" — the kill feed's icon
  damage: number;
  angle: number; x: number; y: number; z: number;
  distance?: number;
  headshot?: boolean;
  // appended (F2)
  type: DamageTypeId;          // "bullet" | "pellet" | "explosive" | "fire" | "gas" | "melee" | "laser" | "crush" | "fall" | "bleed"
  penetration: number;         // 0..1 against armour classes: a pistol 0.1, an AK 0.35, an RPG 0.9, a tank's AP shell 1
  byId: number;                // the entity that did it (a rocket, a mine, a vehicle; -1: the attacker's own hands)
  fromAbove: boolean;          // top armour: a mortar shell, a drone's grenade
}

export interface DamageTypeDef {
  readonly id: DamageTypeId;
  readonly armour: boolean;    // body armour takes its share (every type today: HE included)
  readonly blood: boolean;     // the client sprays blood (the look reads it; fire and gas do not)
  readonly status?: { readonly id: StatusId; readonly perDamage: number; readonly chance: number };  // melee → bleeding
}
```

**One path.** `applyDamage(ctx, targetId, info): number` (damage dealt) replaces `damageTarget`:

1. `hooks.damage` in registration order may change or cancel the blow (a mode's rules, scripts). God mode stays a
   rule checked here, for humans only, as today.
2. The target's `ResistanceProfile`: the type's scale, then facing armour against the penetration, then the
   threshold.
3. Soldier armour absorbs its share of armour-taking types (today's `absorbArmour`: half, floored, while it lasts).
4. hp; the `hit` event (appended `damageType`); statuses the type carries.
5. At 0: a soldier dies (`death`, `hooks.death`, then the mode scores it and says what drops); an entity's kind
   `destroyed` runs (a vehicle burns then explodes, a barrel explodes, a crate breaks).

```ts
export interface ResistanceProfile {
  readonly id: string;                                               // "soldier", "dummy", "light-vehicle", "tank", "drone", "crate"
  readonly scale?: Readonly<Partial<Record<DamageTypeId, number>>>;  // default 1: a tank × 0 gas, a drone × 2 explosive
  readonly armour?: { readonly absorb: number; readonly types: readonly DamageTypeId[] };   // soldier kevlar: 0.5 (ARMOUR_ABSORB)
  readonly facing?: { readonly front: number; readonly side: number; readonly rear: number; readonly top: number };   // armour class per face
  readonly chip?: number;                                            // share that gets through armour it cannot beat
  readonly threshold?: number;                                       // less than this after scaling does nothing
}

/** Share of a blow that gets through facing armour: all of it when the penetration beats the armour, a chip otherwise. */
export function throughArmour(pen: number, armour: number, chip: number): number {
  if (pen >= armour) return 1;
  const k = pen / Math.max(armour, 1e-6);
  return chip + (1 - chip) * k * k * k;
}

/** The face a blow travelling along `angle` strikes on a hull heading `heading` (front within ±45°, rear within ±45° of behind). */
export function faceHit(angle: number, heading: number, fromAbove: boolean): "front" | "side" | "rear" | "top";
```

A tank (`facing` front 0.95, side 0.75, rear 0.55, top 0.4, `chip` 0.02): a rifle (0.35) chips it, an RPG (0.9)
kills it from the side, the rear or above but loses most against the front. A Humvee (`facing` 0.3 / 0.2 / 0.2 /
0.1, `chip` 0.15) is hurt a little by small arms and a lot by any explosive. A riot shield adds a frontal block
through its worn passive (§3.5), not a profile.

**Status effects** are data in the state (`Soldier.status`, and `status` on entity kinds that burn), defined in the
`STATUSES` content registry and ticked in the status phase:

```ts
export interface StatusDef {
  readonly id: StatusId;                  // "burning" | "bleeding" | "gassed" | "blinded" | "deafened" | "dazed" | "spotted" | "snared"
  readonly stack: "max" | "add" | "refresh";   // a new dose keeps the larger amount and hold / adds up to maxAmount / starts over
  readonly maxAmount: number;             // bleeding stacks to 3; the rest 1
  readonly hold: number;                  // s held at full per unit of amount, before it decays
  readonly decay: number;                 // amount lost per second after the hold
  readonly damage?: { readonly type: DamageTypeId; readonly perSecond: number; readonly pulse: number };   // whole points every `pulse` s
  readonly mods?: StatusMods;             // multipliers scaled by amount: speed, accuracy (spread), turn, hearing
  readonly keepOnDeath: boolean;          // blinded yes (the whiteout fades while you are down); bleeding and burning no
  readonly cleansedBy: readonly string[]; // item tags that end it: "bandage" ends bleeding, "medkit" bleeding and burning
  readonly blockedBy: readonly string[];  // passive tags that make you immune: "gas-mask" blocks gassed
}

export interface StatusInstance { id: StatusId; amount: number; hold: number; source: string; by: number; pulse: number }
```

| Status | Stack | Hold / decay | Damage | Mods and readers | Cleansed / blocked |
| --- | --- | --- | --- | --- | --- |
| blinded | max | `FLASH.holdMax` per unit / `FLASH.decay` (today's `decayBlind`) | — | bots' `sightScale`, `blindAimError`, `turnScale` read the amount (non-linear, so not `mods`); the whiteout, the rig's arm over the eyes, the ringing | — / — (night vision on: dose × 1.6) |
| deafened | max | 1.5 s / 0.4 | — | hearing × (1 − amount): bots' hearing ranges; the client's muffle and ringing | — |
| dazed | max | 0.8 s / 0.8 | — | turn × 0.6, accuracy × 1.5, a sway (the rig) | — |
| burning | refresh | 3 s | fire 8 / s, pulse 0.25 s | speed × 1.1 (running); bots break off and run | medkit |
| bleeding | add (≤ 3) | 10 s / 0 | bleed 1.5 / s per stack, pulse 0.5 s | drips (the client) | bandage, medkit |
| gassed | max | 1 s / 0.5 | gas 6 / s, pulse 0.5 s | accuracy × 1.6, speed × 0.85, a cough, a blur | leaving the gas / gas mask |
| spotted | refresh | 2 s | — | the spotter's team sees it through the fog of war (radar, outline) | — |
| snared | refresh | 0.3 s | — | speed × 0.4 (barbed wire, later) | — |

The flashbang's blindness becomes `blinded` with exactly today's arithmetic: a pop applies
`{ amount, hold: amount × holdMax }` stacking by max on both, and the tick holds, then decays by `FLASH.decay` —
`decayBlind` moved, not changed. Readers call `blindness(s)` / `blindHold(s)` instead of the fields. The flashbang
rework (Phase 0) then lands on statuses: light → `blinded`, bang → `deafened` + `dazed`.

**Healing.** `heal(ctx, targetId, amount, source): number` caps at the body's max, emits `heal`, and runs
`hooks.heal`. Medkits, bandages, dispensers and a mode's regeneration use it; a consumable's `cleanse` ends statuses
by tag.

**Breakable tiles** (for "later", but the state shape is fixed now). A wall material gains `hp` (0: unbreakable, every
material today) and what it breaks into; damage to a tile goes through `damageTile(ctx, tx, ty, info)` (blasts reach
the faces they can see; a satchel's `tiles` damage is large). Changes live in the state as a sorted sparse list,
`state.tiles: { i, hp, solid, height, wall, flags }[]`; `GameMap` copies the parsed tile arrays per sim, applies the
list and bumps a `version` that every cache keyed by the map checks (the bots' walk grid, the audio's echo rooms, the
level textures — rebuilt only round the tile). A break emits `tile`.

### 3.5 Items v2 (F3)

#### Categories and keys

`CATEGORIES` (content, append-only). The index is `Command.slot` and the HUD's order; 0–3 keep today's numbers, so
keys 1–4 and every scenario that presses them mean what they mean now.

| Index | Category | Key | Holds | Key again / wheel | Examples |
| --- | --- | --- | --- | --- | --- |
| 0 | primary | 1 | 1 | — | rifles, SMGs, shotguns, snipers, M249, Negev |
| 1 | secondary | 2 | 1 | — | pistols |
| 2 | melee | 3 | 1 | — | knife, machete, chainsaw |
| 3 | grenade | 4 | 6 kinds, each a stack | next kind (today's HE → flash → smoke) | HE, flash, smoke, Molotov, gas, flare |
| 4 | heavy | 5 | 1 | — | RPG, grenade launcher, M134, flamethrower, laser rifle, portal gun |
| 5 | deployable | 6 | 4 kinds | next kind | AP mine, AT mine, tripwire, satchel, ammo box, drone |
| 6 | consumable | 7 | 3 kinds | next kind | bandage, medkit |
| 7 | equipment | — (worn) | 3 worn slots: face, eyes, arm | toggled by `Command.equip` | gas mask, night vision, riot shield |

```ts
export interface CategoryDef {
  readonly id: CategoryId;
  readonly index: number;          // Command.slot; HUD order
  readonly key: string;            // "1".."7", "" when worn
  readonly capacity: number;       // distinct item kinds carried (a full category swaps: the old one drops, as a pickup does today)
  readonly cycles: boolean;        // its key again moves to the next kind in it
  readonly worn: boolean;
}
```

#### The definition

```ts
export interface ItemDef {
  readonly id: ItemId;                      // "carbine", "ak47", "he", "medkit" — stable, in saves and on the wire
  readonly name: string;                    // "AK-47": the only place a real model name lives
  readonly category: CategoryId;
  readonly tags: readonly string[];         // "rifle", "smg", "pistol", "shotgun", "sniper", "lmg", "automatic", "silenced", "anti-tank", "bandage", "medkit" …
  readonly weight: number;                  // kg (speed, below)
  readonly runSpeed: number;                // m/s while in hand, before weight (walking halves it: today's rule)
  readonly drawTime: number;                // s to raise
  readonly stack: number;                   // most carried of it (1 for a gun; bandages 3; AP mines 3)
  readonly droppable: boolean;              // G drops it, death flings it (today: guns yes, knife and grenades no)
  readonly aim: "chest" | "floor";          // what the cursor aims at with it in hand (client/aim.ts: throws and deploys at the floor)
  readonly fire?: ActionDef;                // what Fire does
  readonly alt?: ActionDef;                 // what Alt does
  readonly ammo?: AmmoUse;
  readonly heat?: HeatDef;                  // overheats: M134, mounted MGs, the laser rifle
  readonly spin?: SpinDef;                  // spins or revs up first: M134, chainsaw
  readonly modes?: readonly ItemMode[];     // variants a toggle switches: suppressor on / off, burst / auto (index 0 = default)
  readonly worn?: WornDef;                  // equipment
  readonly bot?: BotHints;                  // today's BOT.range / fireRange / burst, per item
}

export type ActionDef =
  | HitscanAction | ProjectileAction | BeamAction | StreamAction | MeleeAction | ThrowAction
  | DeployAction | ConsumeAction | ToggleAction | ZoomAction | DetonateAction;

export interface TriggerDef {
  /** hold: fires while held (auto, pump, chainsaw). press: one per press, a press made while it cycles is kept
   *  (semi, bolt: Soldier.triggerArmed). burst: `burst.count` rounds per press. charge: hold to charge, fires when full or on release. */
  readonly press: "hold" | "press" | "burst" | "charge";
  readonly rpm: number;
  readonly burst?: { readonly count: number; readonly rpm: number };
  readonly charge?: { readonly time: number; readonly fire: "full" | "release" };
  readonly settles?: boolean;     // its cycle is working the action, so the spread settles meanwhile (bolt-actions: today's `mode === "bolt"`)
  readonly needsSpin?: boolean;   // fires only at full spin (M134)
}

export interface SpreadDef { readonly base: number; readonly scoped?: number; readonly moving: number; readonly perShot: number; readonly max: number; readonly recovery: number }

export interface HitscanAction {
  readonly kind: "hitscan";
  readonly trigger: TriggerDef;
  readonly damage: number;                  // per bullet or pellet
  readonly damageType: DamageTypeId;        // "bullet" | "pellet"
  readonly pellets: number;                 // > 1: spread evenly across the cone — shotguns; "pellets" is this, not a behaviour of its own
  readonly range: number;
  readonly falloff: number;
  readonly falloffStart: number;
  readonly spread: SpreadDef;
  readonly recoil: readonly number[];
  readonly recoilJitter: number;
  readonly tracerEvery: number;
}
export interface ProjectileAction {
  readonly kind: "projectile";
  readonly trigger: TriggerDef;
  readonly projectile: ProjectileId;        // the default; the loaded ammo may name another (40 mm HE / smoke, mortar shells)
  readonly speed: number;                   // m/s at the muzzle
  readonly pitch: "level" | "solve-low" | "solve-high";   // level (RPG); solved for the aim point, low arc (40 mm) or high arc (mortar)
  readonly spread: SpreadDef;
  readonly recoil: readonly number[];
  readonly backblast?: { readonly length: number; readonly arc: number; readonly damage: number };
}
export interface BeamAction { readonly kind: "beam"; readonly trigger: TriggerDef; readonly range: number; readonly damage: number; readonly pulse: number; readonly damageType: DamageTypeId; readonly heatPerPulse: number; readonly burn: number }
export interface StreamAction { readonly kind: "stream"; readonly trigger: TriggerDef; readonly range: number; readonly cone: number; readonly rays: number; readonly damage: number; readonly pulse: number; readonly status: StatusId; readonly patch: AreaId; readonly usePerSecond: number }
export interface MeleeAction {
  readonly kind: "melee";
  readonly trigger: TriggerDef;
  readonly damage: number;
  readonly damageType: DamageTypeId;        // "melee"; a blade's type carries bleeding
  readonly reach: number;                   // today's knife: 1.1 m + the body's radius
  readonly arc: number;                     // MELEE_ARC 0.7
  readonly height: number;                  // KNIFE_HEIGHT 1.1
  readonly heavy: boolean;                  // the `melee` event's flag (stab, chop)
  readonly pulse?: number;                  // continuous while held and revved (chainsaw): a hit every `pulse` s
}
export interface ThrowAction { readonly kind: "throw"; readonly projectile: ProjectileId; readonly pin: number; readonly swing: number; readonly redraw: number }   // PIN_TIME, THROW_TIME, REDRAW_TIME
export interface DeployAction { readonly kind: "deploy"; readonly entity: EntityKindId; readonly def: string; readonly place: "floor" | "wall" | "ahead"; readonly reach: number; readonly time: number; readonly maxOwned: number; readonly pilot?: boolean }
export interface ConsumeAction { readonly kind: "consume"; readonly time: number; readonly heal: number; readonly healOver: number; readonly cleanse: readonly StatusId[]; readonly refill: boolean }
export interface ToggleAction { readonly kind: "toggle"; readonly what: "mode" | "worn"; readonly time: number }
export interface ZoomAction { readonly kind: "zoom"; readonly levels: number }
export interface DetonateAction { readonly kind: "detonate"; readonly entity: EntityKindId }

export interface AmmoUse {
  readonly types: readonly AmmoId[];        // what it loads; the first is the default
  readonly magazine: number;
  readonly reserve: number;                 // what a fresh one comes with; the most an ammo box refills to
  readonly reload: ReloadDef;
  readonly regen?: number;                  // rounds per second it recharges by itself (the laser rifle's cell)
}
export type ReloadDef =
  | { readonly kind: "mag"; readonly time: number; readonly stages?: readonly (readonly [ReloadStage, number])[] }   // MAG_STAGES by default; belts, rockets, cells and fuel are mags with their own shares
  | { readonly kind: "shell"; readonly perShell: number; readonly start: number; readonly pump: number }             // SHELL_START 0.25, SHELL_PUMP 0.3
  | { readonly kind: "none" };

export interface AmmoDef { readonly id: AmmoId; readonly name: string; readonly penetration: number; readonly projectile?: ProjectileId }

export interface HeatDef { readonly perShot: number; readonly coolPerSecond: number; readonly lockAt: number; readonly unlockAt: number }
export interface SpinDef { readonly up: number; readonly down: number; readonly by: "fire" | "alt" | "either" }
export interface ItemMode { readonly id: string; readonly fire?: Partial<HitscanAction>; readonly tags: readonly string[] }
export interface WornDef { readonly slot: "face" | "eyes" | "arm"; readonly toggle: number; readonly passive: Passive; readonly raisedWith?: readonly CategoryId[] }
export interface Passive {
  readonly immune?: readonly string[];                              // blocks statuses by tag while on (gas mask: "gassed")
  readonly doses?: Readonly<Partial<Record<StatusId, number>>>;     // scales doses while on (night vision: blinded × 1.6)
  readonly block?: { readonly arc: number; readonly types: readonly DamageTypeId[]; readonly scale: number };   // riot shield
  readonly battery?: number;                                        // s of use (night vision)
}
export interface BotHints { readonly range: number; readonly fireRange: number; readonly burst: readonly [number, number]; readonly role: "fight" | "anti-tank" | "heal" | "none" }
```

#### Today's eight items, as data

Every number stays; the table maps `WeaponDef` onto `ItemDef`:

| `WeaponDef` today | `ItemDef` |
| --- | --- |
| `slot` 0 / 1 / 2 / 3 | `category` primary / secondary / melee / grenade |
| `mode` auto, pump | `fire.trigger.press: "hold"` (the pump's shells are its `reload`; its pump animation and sound are the look's cycle style) |
| `mode` semi | `press: "press"` |
| `mode` bolt | `press: "press"`, `settles: true` (the look's cycle style "bolt") |
| `mode` melee | `fire: melee`; the knife's `altDamage` / `altRpm` become `alt: melee` with `heavy: true` |
| `mode` throw, `grenade` | `fire: { kind: "throw", projectile: "he" / "flash" / "smoke" }` |
| `hold` | the look's `hold` — the sim never read it |
| `damage`, `pellets`, `range`, `falloff`, `falloffStart`, `spread`, `recoil`, `recoilJitter`, `tracerEvery`, `rpm` | `fire` (hitscan) |
| `magazine`, `reserve`, `reloadKind`, `reloadTime` | `ammo` |
| `scopes` | `alt: { kind: "zoom", levels }` |
| `drawTime`, `runSpeed` | unchanged |

```ts
// src/sim/content/items-legacy.ts — Dust Yard's arsenal, exactly as weapons-data.ts has it
export const CARBINE: ItemDef = {
  id: "carbine", name: "Carbine", category: "primary", tags: ["rifle", "automatic"],
  weight: 3.3, runSpeed: 4.7, drawTime: 0.9, stack: 1, droppable: true, aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 2.4 } },
  fire: {
    kind: "hitscan", trigger: { press: "hold", rpm: 600 },
    damage: 34, damageType: "bullet", pellets: 1, range: 60, falloff: 0.96, falloffStart: 0,
    spread: { base: 0.004, moving: 0.09, perShot: 0.012, max: 0.09, recovery: 0.28 },
    recoil: [0, 0.01, 0.022, 0.034, 0.042, 0.048, 0.05, 0.046, 0.052, 0.058, 0.05, 0.044, 0.054], recoilJitter: 0.004,
    tracerEvery: 3,
  },
  bot: { range: 22, fireRange: 60, burst: [3, 6], role: "fight" },
};
export const HE: ItemDef = {
  id: "he", name: "HE grenade", category: "grenade", tags: ["grenade"],
  weight: 0.4, runSpeed: 4.9, drawTime: 0.45, stack: 1, droppable: false, aim: "floor",
  fire: { kind: "throw", projectile: "he", pin: 0.2, swing: 0.35, redraw: 0.6 },
};
```

`WEAPONS` stays for one package as a view derived from `ITEMS` (a test compares it field by field with a frozen copy
of today's table), then goes.

New items are the same shape. Three that stretch it:

```ts
export const M134: ItemDef = {
  id: "m134", name: "M134 Minigun", category: "heavy", tags: ["heavy", "automatic"],
  weight: 18, runSpeed: 4.4, drawTime: 1.6, stack: 1, droppable: true, aim: "chest",
  ammo: { types: ["762"], magazine: 500, reserve: 500, reload: { kind: "mag", time: 6, stages: [["start", 0.15], ["magOut", 0.35], ["magIn", 0.3], ["bolt", 0.2]] } },
  spin: { up: 0.9, down: 1.4, by: "either" },                        // Alt spins it without firing
  heat: { perShot: 0.004, coolPerSecond: 0.25, lockAt: 1, unlockAt: 0.35 },
  fire: { kind: "hitscan", trigger: { press: "hold", rpm: 3000, needsSpin: true }, damage: 22, damageType: "bullet", pellets: 1, range: 55,
          falloff: 0.93, falloffStart: 0, spread: { base: 0.03, moving: 0.12, perShot: 0.002, max: 0.08, recovery: 0.2 }, recoil: [0.004], recoilJitter: 0.012, tracerEvery: 3 },
  bot: { range: 18, fireRange: 45, burst: [40, 90], role: "fight" },
};
export const GAS_MASK: ItemDef = {
  id: "gas-mask", name: "Gas mask", category: "equipment", tags: ["gas-mask"],
  weight: 0.8, runSpeed: 5, drawTime: 0, stack: 1, droppable: false, aim: "chest",
  worn: { slot: "face", toggle: 1.0, passive: { immune: ["gassed"] } },
};
export const AP_MINE: ItemDef = {
  id: "ap-mine", name: "AP mine", category: "deployable", tags: ["mine"],
  weight: 1.2, runSpeed: 4.9, drawTime: 0.5, stack: 3, droppable: false, aim: "floor",
  fire: { kind: "deploy", entity: "mine", def: "ap-mine", place: "floor", reach: 1.2, time: 1.0, maxOwned: 3 },
};
```

#### What a soldier carries

```ts
export interface ItemInstance {
  readonly uid: number;       // state.nextItemUid (a gun on the floor keeps its uid inside the pickup)
  def: ItemId;
  count: number;              // a stack: grenades, bandages, mines (1 for the rest)
  mag: number;                // rounds, fuel or charge in it
  reserve: number;            // spare rounds for it (CS-style: they travel with the gun, as today)
  ammo: AmmoId;               // what it is loaded with
  mode: number;               // ItemMode index
  heat: number;               // 0..1
  spin: number;               // 0..1
  on: boolean;                // worn equipment on / raised
}

// Soldier, appended — replaces slots, grenades, grenadeKind, activeSlot, lastSlot
items: ItemInstance[];        // by category index, then when picked up
hand: number;                 // uid in hand (-1: none — seated, or hands busy)
lastHand: number;             // Q
picks: number[];              // per category, the uid last held in it (today's grenadeKind, for every cycling category)
busy: Busy | null;            // a channelled use (bandaging, planting) or a held E (defusing): { what, ref, left, total }
```

Today's `grenades: { he: 1, flash: 1, smoke: 1 }` becomes three stacks in the grenade category. A stack thrown to 0
stays in the belt until the next spawn, and is usable while `rules.infiniteAmmo` is on — exactly today's `carries()`
and `hasGrenades()`, which read a record that always has all three kinds.

**Rules.** `give(ctx, s, id)` puts an item in its category (stacks add up to `stack`; a full category swaps and drops
the old one, as a pickup does today). A category's key holds its pick; pressed again, a cycling category moves to its
next non-empty kind. The wheel moves through the non-empty categories in index order (today's `cycleSlot`); Q goes
to `lastHand`, falling back in today's order (the one left, melee, secondary, primary, grenade, then heavy,
deployable, consumable). `Command.item` holds a given uid (bots, the loadout picker).

**Weight.** `speed = heldDef.runSpeed × load(s) × statusMods(s).speed × (walking ? 0.5 : 1)` with
`load = clamp(1 − 0.025 × max(0, kg − 8), 0.6, 1)`. Today's loadouts weigh 5.7–6.9 kg, so their factor is exactly
1 and every speed stays; an M134 (18 kg) with a pistol, knife and grenades moves at 0.69 of its run speed.

#### One tick of a soldier's hands

Today's `stepWeapons`, generalised, same order:

```ts
export function stepHands(ctx: SimContext, s: Soldier, cmd: Command): void {
  const prev = s.buttons;
  const cycling = s.fireCooldown > 0;               // was it cycling as the tick began (held auto fire carries the remainder)
  s.fireCooldown -= TICK_DT;
  s.drawTimer = Math.max(0, s.drawTimer - TICK_DT);
  s.actionTimer = Math.max(0, s.actionTimer - TICK_DT);
  handleSwitching(ctx, s, cmd);                     // cmd.slot, cmd.item, the wheel, Q, a belt's cycle
  if (pressedNow(cmd.buttons, prev, BUTTON.Use)) interact(ctx, s);
  if (pressedNow(cmd.buttons, prev, BUTTON.Drop)) dropHeld(ctx, s);
  toggleWorn(ctx, s, cmd);                          // cmd.equip
  const item = held(s);
  const def = item ? ITEMS.get(item.def) : HANDS;   // HANDS: no actions (seated, busy)
  stepReload(ctx, s, item, def);
  const fired = useHeld(ctx, wielderOf(s), item, def, cmd, prev, cycling);
  if (!fired) s.fireCooldown = Math.max(0, s.fireCooldown);
  recoverAccuracy(s, def, TICK_DT, fired);
  carryItems(ctx, s);                               // heat, spin, regen, batteries of everything carried (nothing for today's eight)
}
```

`useHeld` keeps today's button order: an Alt that acts on a press (zoom, a toggle) when drawn and not reloading →
R (`canReload`, as `stepGun` does) → Fire's behaviour → Alt's behaviour only while Fire is up (the knife's stab).
Every firing behaviour (hitscan, projectile, beam, stream) goes through one **trigger gate**, `pullTrigger()`,
which is today's `stepGun` from "a press held through a draw is spent" to the cooldown carry: the kept press
(`triggerArmed`, `TRIGGER_BUFFER`), the shell reload a fresh press interrupts, dry fire and the automatic reload,
plus bursts, charges and spin. Behaviours differ only in what a round does.

```ts
export interface ActionBehaviour<A extends ActionDef = ActionDef> {
  readonly kind: A["kind"];
  /** Acts on the button's press (zoom, toggles, detonate) instead of every tick. */
  readonly onPress: boolean;
  /** One tick with the item in hand. True when it fired, swung or used this tick (spread and recoil skip their recovery). */
  use(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, action: A, button: ButtonState): boolean;
  /** Bots: hold the button or tap it, and whether the action reaches `dist`. */
  botPress(action: A): "hold" | "tap";
  reaches(action: A, dist: number): boolean;
}
```

| Behaviour | `use` | Events | Used by |
| --- | --- | --- | --- |
| hitscan | trigger gate; the cone and recoil (`shotDirections`); one line per bullet or pellet from the muzzle, rising from the wielder's chest toward `aimZ`; bodies by `bodiesAlong`; carve smoke; falloff; `applyDamage` | shot, bullet, whizz, impact, hit | every gun, mounted MGs, the tank's coax |
| projectile | trigger gate; spawn a projectile (§3.6) at the muzzle with the action's speed and pitch; the backblast's cone | shot, launch | RPG, grenade launcher, mortar, tank cannon, portal gun |
| beam | while held and not locked by heat: a line every pulse, damage, a chance to burn, heat | beam, hit, impact | laser rifle |
| stream | while held with fuel: `rays` short lines across a cone every pulse; `burning`; fire patches where they end | stream, hit | flamethrower |
| melee | a swing on the trigger, or a pulse while held and revved: the nearest body in reach and arc, walls between block (today's rule) | melee, hit, impact | knife, machete, chainsaw, the shield's bash |
| throw | pin, hold to aim, release throws with `throwLaunch` (today's `stepGrenadeHand`, `throwGrenade`) | pin, throw | grenades, Molotov, gas, flare, satchel |
| deploy | a channel of `time` (`busy`), then the entity where `place` says, if the spot is valid | deploy | mines, tripwires, a placed satchel, the ammo box, the drone |
| consume | a channel of `time`, then heal, cleanse, refill | use, heal | bandage, medkit |
| toggle | on a press: the item's next mode, or a worn item on / off after `time` | toggle | USP-S, M4A1-S, Glock-18, FAMAS, gas mask, night vision, riot shield |
| zoom | on a press: the next scope level (today's `setScope`) | scope | Longshot, AWP, SSG 08, AUG, SG 553, G3SG1, SCAR-20 |
| detonate | on a press: set off every entity of that kind the soldier owns | detonate | satchel charges |

**Wielders.** Behaviours never take a `Soldier`; they take a `Wielder`, so a mounted gun fires through the same code.

```ts
/** The firing state: the Soldier's own fields today (so a Soldier is one), and a mount record's (same names). */
export interface HandState {
  drawTimer: number; fireCooldown: number; reloadTimer: number; reloadStage: ReloadStage;
  burst: number; spread: number; recoil: number; shotCount: number; sinceShot: number;
  scope: number; actionTimer: number; triggerArmed: boolean; grenadeHold: 0 | 1 | 2;
}
export interface Wielder {
  readonly hands: HandState;
  readonly id: number;          // the soldier credited and named in events (a mount's gunner)
  readonly jitterId: number;    // seeds shotJitter: the soldier's id, or the mount's entity id
  readonly team: TeamId;
  readonly x: number; readonly y: number; readonly vx: number; readonly vy: number;
  readonly aim: number; readonly aimDist: number; readonly aimZ: number;
  readonly muzzleZ: number;     // a standing soldier's AIM_HEIGHT; its stance's chest; a turret's barrel
  readonly reach: number;       // MUZZLE_DISTANCE; a barrel's length
  readonly mountId: number;     // -1: a soldier's own gun; else the entity (events carry it: the flash goes on its barrel)
}
```

`wielderOf(s)` fills one scratch object per tick (no allocation); events gain an optional `mountId`.

**Bots.** `BOT.burst / range / fireRange` move to `ItemDef.bot`; the trigger comes from `botPress` (today: auto, pump
and melee held, semi and bolt tapped); `weaponSlot` becomes "the best usable item for this distance" by
`bot.fireRange` with today's hysteresis (`BOT.swapBack`); scoping asks whether Alt is a zoom. Nothing a bot does
with today's guns changes.

**Commands** (appended, optional, sanitised to defaults, so today's literal commands stay valid):

```ts
export interface Command {
  moveX: number; moveY: number; aimAngle: number; aimDist: number; buttons: number;
  slot: number;         // a category index (−1 none): 0–3 mean what they mean today
  // appended (F3)
  aimZ?: number;        // height of the aim point: chest by default (client/aim.ts), the floor for throws, a drone's height when the cursor is on it
  item?: number;        // hold this item (uid) now; −1 none
  equip?: number;       // toggle this worn slot (0 face, 1 eyes, 2 arm); −1 none
  seat?: number;        // move to this seat (§3.8); −1 none
}
// sanitise: aimDist up to 512 m (mortar targeting); aimZ within 0..20 m
// BUTTON, appended: Crouch (the crouch round), Gadget (V: the arm slot's action — the shield's bash)
```

**Events** appended: `deploy`, `use`, `toggle`, `beam`, `stream`, `detonate`, `busy` (a channel starts or ends),
`give`. Existing fields widen: `weapon` and `kind` become `ItemId` (the same strings for today's items), `switch.slot`
a category index.

### 3.6 Projectiles (F4)

Everything in flight is one entity kind, `projectile`, configured by a `ProjectileDef` (content). Today's grenade
physics is its `bounce` motion, untouched.

```ts
export interface ProjectileDef {
  readonly id: ProjectileId;            // "he", "flash", "smoke", "molotov", "gas", "flare", "satchel", "40mm-he", "rpg-rocket", "mortar-he", "tank-ap", "portal-bolt"
  readonly motion: "bounce" | "ballistic" | "rocket";   // MOTIONS (code)
  readonly radius: number;              // GRENADE.radius 0.06
  readonly gravity: number;             // 9.8
  readonly drag: number;                // 1/s (0 for grenades, as today)
  readonly bounce?: BounceDef;          // today's GRENADE numbers: restitutions, frictions, rollSpeed, quietImpact, substeps
  readonly thrust?: { readonly accel: number; readonly burn: number; readonly top: number };   // RPG
  readonly arm?: { readonly distance: number; readonly time: number };   // before it, a dud that bounces (a 40 mm arms at 10 m)
  readonly fuse: number;                // s from launch (−1: none): HE 1.6, flash 1.4, smoke 1.5 (FUSE)
  readonly trigger: "fuse" | "impact" | "rest-or-fuse" | "command";      // HE and flash: fuse; smoke: at rest or its fuse; rockets and shells: impact; satchel: the detonator
  readonly hitsBodies: boolean;         // strikes bodies (rockets, shells), or bounces off them (grenades)
  readonly tumble: number;              // rad/s at full throw (THROW_SPIN 16)
  readonly payload: PayloadDef;
  readonly incoming?: number;           // s before impact to announce it (the mortar's whistle, `incoming`)
}

export interface ProjectileEntity extends Entity {
  def: ProjectileId;
  item: ItemId;           // what launched it: the kill feed's icon, the look ("he", "rpg")
  fuse: number;           // today's Grenade.fuse (−1: none)
  spinRate: number;       // today's (the header's angle is today's spin)
  resting: boolean;       // today's
  bounces: number;        // today's
  travelled: number;      // m flown (arming)
  armed: boolean;
}
```

Today's `Grenade` maps field for field: `kind` → `item` and `def` (the same strings), `ownerId` → `owner`, `spin` →
`angle`. The three definitions carry today's constants: `he` → payload `blast` { 95, 4.5 m, lift 0.2, torso 1.0,
push, carve }; `flash` → payload `flash` (the `FLASH` numbers); `smoke` → trigger `rest-or-fuse`, payload `area`
`smoke`.

**Motions** (`MOTIONS`, code):

| Motion | What | Used by |
| --- | --- | --- |
| bounce | today's `stepGrenadeBody`: exact 2.5D flight in sub-steps, walls, floors, roofs, props and bodies as posts, rolling to rest; `predictArc` runs it for the client's arc | grenades, Molotov bottles, gas, flares, satchels, a 40 mm dud, the drone's bomb |
| ballistic | gravity and drag, no bounce; each tick a swept line under the one line rule (rising or falling) against tiles, stems, dynamic blockers and bodies (`world.along`); impact → payload | 40 mm, mortar shells (high arcs clear walls: the line rule knows heights), tank shells |
| rocket | thrust for `burn` s up to `top`, then ballistic; swept the same way | RPG |

**Launching.** A throw keeps `throwLaunch` (speed solved by bisection with the sim's own physics so it ends at the
cursor). A projectile action's `pitch: "solve-low" | "solve-high"` solves the pitch the same way for a fixed muzzle
speed (a 40 mm lands on the cursor; a mortar shell drops on it from above), and the client draws the same prediction.

**Payloads** (`PAYLOADS`, code; data in the definition), shared by projectiles, mines, satchels, barrels and vehicles:

```ts
export type PayloadDef =
  | { readonly kind: "blast"; readonly damage: number; readonly radius: number; readonly lift: number; readonly bodyZ: number;
      readonly penetration: number; readonly push: boolean; readonly carve: boolean; readonly tiles: number;
      readonly doses?: Readonly<Partial<Record<StatusId, number>>>; readonly leaves?: AreaId }   // doses: deafened, dazed near it; leaves: burning ground
  | { readonly kind: "flash"; readonly near: number; readonly far: number; readonly behind: number; readonly holdMax: number; readonly lift: number; readonly min: number }
  | { readonly kind: "area"; readonly area: AreaId }
  | { readonly kind: "portal" }
  | { readonly kind: "spawn"; readonly entity: EntityKindId; readonly def: string; readonly count: number }
  | { readonly kind: "none" };
```

`blast` is today's `explodeHe` generalised: the `explode` event (its `grenadeId` field names whatever went off;
appended `item`, `payload`), smoke carved, loose things pushed (every kind marked `pushable`, walked kind by kind in
today's order: weapons on the floor, then projectiles), bodies within the radius through `clearLine`, linear falloff,
`applyDamage` of type `explosive` with the payload's penetration; tile damage and status doses only when the
definition asks (never for today's HE). `flash` is today's `popFlash` giving `blinded` doses. `area` is today's
`popSmoke` for any area definition (the cap, the `smoke` event for smoke).

### 3.7 Areas (F5)

Smoke, fire and gas are one entity kind, `area`, configured by an `AreaDef`. Smoke's definition holds today's
constants, and the kind's fields keep `SmokeCloud`'s names, so an area **is** a `SmokeCloud` to the code that reads
clouds: `lineOfSight`, `denseSpans`, the eye row, the veil, the FrameBuilder and the effects keep their signatures and
receive `world.sightBlockers()` where they took `state.smokes`.

```ts
export interface AreaDef {
  readonly id: AreaId;                  // "smoke" | "fire" | "fire-patch" | "gas" | "flare" | "zone"
  readonly radius: number;              // SMOKE_RADIUS 3.5
  readonly duration: number;            // SMOKE_DURATION
  readonly swell: number;               // SMOKE_SWELL 2
  readonly fade: number;                // SMOKE_FADE 2.5
  readonly drift: { readonly share: number; readonly max: number };   // SMOKE_WIND_SHARE 0.05, SMOKE_DRIFT_MAX 0.3, on windAt; never off its ground
  readonly sight?: { readonly blocks: number; readonly depth: number };                          // SMOKE_BLOCKS_SIGHT 0.5, SMOKE_SEE_DEPTH 0.75
  readonly carve?: { readonly bullet: CarveKind; readonly blast: CarveKind; readonly max: number };  // CARVE
  readonly apply?: { readonly status: StatusId; readonly dose: number; readonly z0: number; readonly z1: number; readonly walls: boolean };
  readonly smotheredBy?: { readonly area: AreaId; readonly rate: number };     // CS2: smoke puts a Molotov out
  readonly max: number;                 // at once, the oldest ending first (smoke: MAX_SMOKES 16, the uniform budget)
}

export interface AreaEntity extends Entity {
  def: AreaId;
  item: ItemId;              // what made it (the look, the kill feed)
  age: number; duration: number; radius: number;   // SmokeCloud's names
  carves: SmokeCarve[];
  originX: number; originY: number;                // where the canister or bottle lies (always present now)
  strength: number;          // 0..1: a fire being smothered, a flare burning out (1 for smoke)
}
```

One tick of an area (phase 60): age and prune its holes (today); drift on the one wind (today's `driftSmoke`,
`share` and `max` from the definition); be smothered where a dense `smotheredBy` area overlaps it (strength falls at
`rate`, it ends at 0); apply its status to the bodies inside its current radius, within its height band, not
through walls when `walls` (a `clearLine` from its centre at 0.5 m, as blasts reach bodies); end (`smokeEnd` for
smoke, `areaEnd` for all). `smokeExtent(cloud)` becomes `areaExtent(area)` with swell and fade from the definition —
the same numbers for smoke.

| Area | Radius / life | Drift | Sight | Applies | Interactions |
| --- | --- | --- | --- | --- | --- |
| smoke | 3.5 m / 16.25 s | 0.05 of the wind, ≤ 0.3 m/s | blocks, carved by bullets and blasts | — | smothers fire |
| fire (Molotov) | 2.5 m / 7 s | none | no | `burning` 0–1 m, not through walls | smothered by smoke |
| fire-patch (flamethrower, burning debris, wrecks) | 0.8 m / 4 s | none | no | `burning` | smothered by smoke |
| gas | 4 m / 14 s | 0.25 of the wind, ≤ 1 m/s | thins sight a little (later) | `gassed` 0–2 m, not through walls | — |
| flare | 0.5 m / 30 s (a light) | none | no | optional `spotted` for the thrower's team at night | — |
| zone | a mode's (bomb site, rescue zone, capture point) | none | no | — (the mode reads who is inside) | — |

### 3.8 Seats, mounts, vehicles, emplacements, the drone (phases 7–8)

Not an F-task: the roadmap's rule 5 names "seats and mounts" as a framework, and phases 7 and 8 build it first. The
shape is fixed here so F1 and F3 leave room for it (the `Control` phase, `Wielder`, `Command.seat`).

```ts
export interface SeatDef {
  readonly name: string;                 // "driver", "gunner", "passenger", "operator", "pilot"
  readonly at: Point3 | "remote";        // where the soldier sits (entity frame); remote: its body stays where it stood (the drone's pilot)
  readonly control: "drive" | "aim" | "fly" | "none";   // CONTROLS (code): what the seated soldier's command drives
  readonly mounts: readonly number[];    // what it fires: Fire → mounts[0], Alt → mounts[1] (a tank's cannon and coax)
  readonly exposure: number;             // 0 inside the armour .. 1 in the open: the band of its body left hittable (a Humvee's gunner 0.6)
  readonly exit: Point3;                 // where it steps out (entity frame)
}
export interface MountDef {
  readonly item: ItemId;                 // "m2", "pkm", "tank-cannon", "mortar-tube": ordinary items with a hitscan or projectile action
  readonly at: Point3;                   // pivot (entity frame)
  readonly arc: number;                  // half arc round the entity's facing (π: all round)
  readonly turn: number;                 // rad/s toward the aim
  readonly pitch: readonly [number, number];   // elevation limits (the mortar)
}
/** A mount in the state: a HandState (the soldier's field names) plus its item and where it points. */
export interface MountState extends HandState { item: ItemInstance; yaw: number; pitch: number }

// Soldier, appended: seat (entity id, −1 none), seatIndex
// Seated kinds carry: seats: number[] (soldier id per seat, −1 empty), mounts: MountState[]
```

**The actor stage.** A seated soldier's command goes to `CONTROLS[seat.control]`: `drive` writes throttle, steer and
brake into the vehicle's `input` fields; `aim` turns its mounts toward the aim (within arc and turn rate) and runs
`stepHands` with the mount as the wielder (the same trigger gate, reloads, heat, events with `mountId`); `fly` steers
the drone. E leaves (to the seat's exit if clear, else the nearest free spot); `Command.seat` changes seat. The vehicle
moves in the control phase; its seated soldiers follow their seats there (a remote seat's body stays put, and can be
shot). A seat's occupant is a body only in its exposure band; when the hull burns, occupants bail out, when it blows
they take the blast.

**Vehicles.** One entity kind, `vehicle`, driven by a `VehicleDef` and a drive model. Adding a vehicle is a
definition and a look.

```ts
export interface VehicleDef {
  readonly id: string;                   // the map's placement kinds: "car", "pickup", "humvee", "tank"
  readonly name: string;
  readonly size: { readonly length: number; readonly width: number; readonly height: number };   // the hull box; lines below its height stop at it
  readonly drive: "wheeled" | "tracked"; // DRIVES (code)
  readonly mass: number;                 // kg: pushes, crush damage, anti-tank mines
  readonly engine: { readonly accel: number; readonly brake: number; readonly top: number; readonly reverse: number; readonly turn: number; readonly grip: number };
  readonly hp: number;
  readonly profile: string;              // facing armour (§3.4)
  readonly seats: readonly SeatDef[];
  readonly mounts: readonly MountDef[];
  readonly damage: { readonly smoking: number; readonly burning: number; readonly burnTime: number };   // hp shares; seconds a fire burns before it blows
  readonly explosion: PayloadDef;
  readonly wreck: string;                // what is left: a box obstacle and line blocker with a fire patch for a while
}

export const HUMVEE: VehicleDef = {
  id: "humvee", name: "Humvee", size: { length: 4.9, width: 2.3, height: 1.9 }, drive: "wheeled", mass: 2700,
  engine: { accel: 6, brake: 12, top: 19, reverse: 6, turn: 1.6, grip: 9 }, hp: 900, profile: "light-vehicle",
  seats: [
    { name: "driver", at: { x: 0.3, y: -0.5, z: 0.8 }, control: "drive", mounts: [], exposure: 0.1, exit: { x: 0.3, y: -1.7, z: 0 } },
    { name: "gunner", at: { x: -0.4, y: 0, z: 1.3 }, control: "aim", mounts: [0], exposure: 0.6, exit: { x: -2.9, y: 0, z: 0 } },
    { name: "passenger", at: { x: 0.3, y: 0.5, z: 0.8 }, control: "none", mounts: [], exposure: 0.1, exit: { x: 0.3, y: 1.7, z: 0 } },
  ],
  mounts: [{ item: "m2", at: { x: -0.4, y: 0, z: 2.0 }, arc: Math.PI, turn: 2.5, pitch: [-0.2, 0.4] }],
  damage: { smoking: 0.5, burning: 0.2, burnTime: 6 },
  explosion: { kind: "blast", damage: 120, radius: 6, lift: 0.8, bodyZ: 1, penetration: 0.5, push: true, carve: true, tiles: 40 },
  wreck: "humvee-wreck",
};
```

Drive models step a 2D rigid body (position, heading, velocity, spin): `wheeled` a bicycle model with grip and
slip, `tracked` skid steering that turns on the spot. The hull is a box against every solid tile (a car cannot
climb a low wall), the props' posts, soldiers (pushed aside; above a speed, `crush` damage by mass × closing speed)
and other hulls. Grenades bounce off hulls (the bounce motion's posts gain boxes); lines stop at them (dynamic line
blockers, `LAYER.Blocker`, consulted by `traceWorld()` = `traceLine` + blockers — bullets, sight, blasts).
Controls come in two styles, a setting: "tank" (W / S throttle, A / D steer) and "arcade" (drive toward the stick).

**Emplacements** (`EmplacementDef`: one mount, one seat, hp, profile): the MG nest (mount `m2` or `pkm`, heat, an
operator exposed at 0.5) and the mortar pit (mount `mortar-tube`: a projectile action with `pitch: "solve-high"`,
ammo HE / smoke / illumination, a seat whose look opens the targeting view). A **turret** later is an emplacement a
brain operates instead of a soldier.

**The drone** (`DroneDef`: speed, altitude 4 m, battery, hp, bombs, spotting): a `drone` entity (body band 3.7–4.3 m:
over walls and roofs, hit only by lines aimed up at it — `Command.aimZ`) with a remote `pilot` seat. `fly` moves it;
Fire drops a bomb (a bounce projectile falling from 4 m); every 0.5 s it gives `spotted` to hostile soldiers on its
screen (the bots' `botView` from its point) in line of sight from its height. At 0 battery it falls and blows; the
pilot's seat frees. Deploying the `drone` item spawns it and seats the pilot at once (`DeployAction.pilot`).

**The camera** follows what the local player controls: the drone from a remote seat, a vehicle (a wider view, the
look-ahead along its velocity), the mortar's targeting view, else the soldier (client, from the seat's look).

**Bots** gain brain kinds (`BRAINS`, code): `driver` (A* on the map's road graph, then keeping to the lane), `gunner`
and `operator` (the soldier bot's senses from the mount's height, turn limits, bursts); a soldier bot decides to
enter a seat in phase 9.

### 3.9 Teams and game modes (F6)

```ts
export type TeamId = number;             // an index into state.teams; −1: none (the map, a dummy)

export interface TeamDef {
  readonly id: string;                   // "raiders", "taskforce", "zombies", "hostages", "everyone" (free-for-all)
  readonly name: string;                 // "Raiders"
  readonly skins: number;                // how many looks (the client's TEAM_LOOKS lists them); SKINS_PER_TEAM today
  readonly actor: ActorId;               // its members' body: "soldier", "zombie", "hostage"
  readonly roster: { readonly names: readonly string[]; readonly primaries: readonly ItemId[] };   // bot names and guns (client/game.ts, ui/roster.ts today)
}
export interface TeamState { def: string; spawns: number; score: number }   // spawns: the map's spawn group (a placement's team number) it uses

// SimState, appended
teams: TeamState[];
relations: number[];                     // n × n: REL.Ally 0, REL.Enemy 1, REL.Neutral 2 (REL.Self −1 is never stored) — set by the mode; a team hostile to itself is free-for-all
mode: { id: string; state: JsonObject };
```

Every `a.team === b.team` becomes a relation:

```ts
export function relation(ctx: SimContext, a: Side, b: Side): Relation {
  if (a.id === b.id) return REL.Self;
  if (a.team < 0 || b.team < 0) return REL.Neutral;
  return ctx.state.relations[a.team * ctx.state.teams.length + b.team] as Relation;
}
export const friendly = (ctx: SimContext, a: Side, b: Side): boolean => relation(ctx, a, b) <= REL.Ally;   // Self or Ally
export const hostile = (ctx: SimContext, a: Side, b: Side): boolean => relation(ctx, a, b) === REL.Enemy;
```

With two teams, each allied with itself and hostile to the other, today's rules come out unchanged: bullets skip
friends unless friendly fire is on (`targetsFor`), a blast skips friends but not the thrower (`blastTargets`), kills
count against enemies only, bots fight and hear enemies only. The skins' `SKINS_PER_TEAM` becomes each team's
`skins`, and `placementTeam` accepts any team index the mode maps a spawn group to.

**Actors** (`ACTORS`, content) give a soldier its body: radius, hp, the heights per stance (eye, chest, top — the
crouch round's numbers move here), a speed factor, its resistance profile, the categories it may carry and its
default brain. `Soldier.actor` is appended (`"soldier"` for everyone today); a zombie is a soldier whose actor is
`zombie` (claws: a built-in melee item) on the zombies team; a hostage one whose actor is `hostage`.

```ts
export interface GameModeDef<S extends JsonObject = JsonObject> {
  readonly id: string;                                 // "sandbox", "tdm", "dm", "ctf", "defuse", "hostage", "zombies"
  readonly teams: readonly string[];                   // TeamDef ids, in team-index order
  relations?(a: number, b: number): Relation;          // default: allied with itself, hostile to the rest
  readonly rules?: Partial<SimRules>;                  // the defaults it plays with
  setup(ctx: SimContext): S;                           // its state; flags, bomb sites, zones, waves spawned as entities
  loadout(ctx: SimContext, s: Soldier, st: S): readonly LoadoutEntry[];   // what a (re)spawn carries
  spawnAt(ctx: SimContext, s: Soldier, st: S): SpawnSpot | null;
  respawnDelay(ctx: SimContext, s: Soldier, st: S): number | null;       // null: waits for the next round
  onKill(ctx: SimContext, victim: Soldier, info: DamageInfo, st: S): void; // scoring
  onEvent?(ctx: SimContext, e: SimEvent, st: S): void;
  tick?(ctx: SimContext, st: S): void;                 // timers, waves, win checks → `mode` events
}
```

**Sandbox**, the first mode, is today's rules moved behind the interface: teams raiders and task force; the loadout
of `resetLoadout` (the soldier's spawn primary, sidearm, knife, one of each grenade); `spawnSpot(team, index + 1)`;
`rules.respawnDelay` / `botRespawnDelay` with Space after `MIN_DEAD_TIME`; `onKill` = today's `kills` / `deaths`
and the gun flung along the blow. Modes with rounds call `world.clearRound()` (removes round-scoped kinds) and
respawn everyone; their round number, timers, money, flags and waves live in `state.mode.state`.

### 3.10 Presentation registries (F7)

Everything a player sees and hears of a definition is found by its id, in the client, in the definition's own
family file. The sim never imports it; the lint test (principle 2) keeps id strings out of the systems.

```ts
// src/client/looks/
export interface ItemLook {
  readonly id: ItemId;                      // the item it dresses
  readonly model: ModelId;                  // in hand, on the floor, on a rack, in flight (a thrown grenade)
  readonly hold: HoldStyleId;               // "rifle" | "pistol" | "knife" | "grenade" | "heavy-hip" | "launcher" | "shield-pistol" | "chainsaw" | "flamer" | "item"
  readonly holdOffset?: Point3;             // today's holdFor tweaks (the Longshot sits 2 cm further forward and up)
  readonly reload: ReloadStyleId;           // "mag-rifle" | "mag-pistol" | "bolt-right" | "shell-tube" | "belt-box" | "rocket" | "cell" | "canister" | "none"
  readonly cycle?: "pump" | "bolt";         // the action worked after each shot (today's CYCLE_TIME)
  readonly fire: FireStyleId;               // "gun" | "shotgun" | "suppressed" | "minigun" | "beam" | "stream" | "launch" | "melee" | "throw" | "none"
  readonly gun?: GunLook;                   // the gun styles' parameters: today's GUN_LOOK entry
  readonly sound: SoundLook;
  readonly icon: IconId;                    // kill feed, HUD, pickup hint, loadout picker
  readonly crosshair: "cone" | "dot" | "arc" | "none";
  readonly arc?: boolean;                   // draw the predicted path while held (throws, launchers)
}
```

**Models from parts.** A model is a list of primitive parts in its own frame; the weapon frame is today's (x along
the barrel from the firing hand's grip, y right, z up; for items the soldiers' body space). As landed in P7b (§5.2
P7b says what changed from the sketch this replaced):

```ts
// src/client/looks/model-types.ts
export type PartShape = "box" | "tube" | "ball" | "disc" | "ring" | "cluster" | "custom";
export interface PartDef {
  readonly shape: PartShape;
  readonly at: Point3;                       // centre, model frame
  readonly len: number;                      // half length along the part's own x
  readonly w0: number; readonly w1: number;  // half widths at −len and +len (a taper)
  readonly h0: number; readonly h1: number;  // half heights; both 0 = flat: laid at its plane, height-field normals
  readonly mat: MaterialId;                  // MATERIALS (model-materials.ts): gunmetal, steel, black, polymer, tan, olive, grey, wood, brass, paint-*, rubber, glass, lens-red, light, glow-*, leather
  readonly round?: number;                   // a box's corner radius; a tube's rounded caps
  readonly bevel?: number;                   // how wide the rounded edge the light catches is
  readonly param?: number;                   // a cluster's radius, a bore's radius
  readonly turn?: Turn;                      // yaw, pitch (+x end up), roll (+y side up) in the model's frame
  readonly detail?: Detail; readonly n?: number;   // ribs, serrate, grid, holes, knurl, slots, bore — n repeats
  readonly anim?: AnimChannel; readonly travel?: number;   // action, light, spin, heat, mag, turret, barrel, wheel, steer, track
  readonly curve?: boolean;                  // a t² taper (a blade's point), flat parts
  readonly custom?: number;                  // the escape hatch: a hand-written GLSL part (model-custom.ts)
}
export interface ModelDef {
  readonly id: ModelId;
  readonly parts: readonly PartDef[];        // ≤ 32 for items, ≤ 64 for vehicles and emplacements
  readonly anchors?: WeaponGeometry;         // an item's grips and the effects' anchors (held equal to the rig's by a test)
  readonly rest?: RestPose;                  // how it lies on the floor: rolled on its side, resting on its lowest point
  readonly held?: HeldMag;                   // the magazine the off hand holds in a reload
  readonly pivots?: { readonly turret: Point3; readonly barrel: Point3 };   // what turns with a turret, pitches with a gun
}
```

The primitives: a (tapered, bevelled) **box**, a **tube** or cone along its x, a **ball** (ellipsoid), a **disc** (a
tube on its end), a **ring** (a torus, always flat), a **cluster** of tubes round an axis (rotary barrels), and
**custom**. A flat part is met where the ray crosses its own plane and shaded as a height field (a tube bulges round,
a box's edge rounds off over its bevel) — today's technique for guns, and cheap; a solid part is met in 3D (a box by
its six planes, a tube by its quadric and caps, a ball exactly), so it reads from any side: a gun lying on its side
on the floor, a hull's flank near the screen's edge. On top of them a gunsmith's vocabulary (`model-kit.ts`): barrel,
muzzle (hider, brake, crown), suppressor, scope, red dot, rail, stock, grip, magazine (curved in two pieces), drum,
belt, rotary barrels, light, slide — each returns the parts it is made of.

At boot every model is packed into the **model atlas** (`render/model-atlas.ts`), an RGBA32F texture on texture unit
11: row 0 the materials (four texels each: colour and highlight, finish and wear, the colour edges wear to, the glow),
row r + 1 model r — a 24-texel header (part count, bore, flags; bounds and their reach from the origin; the rest pose;
the held magazine; the pivots; and 16 bins, the bounds cut into slices along x, each listing the parts that reach into
it) and five texels a part (centre and reach; sizes; heights, bevel, param; its turn as a quaternion, or its box when it
has none; code, count, travel, custom). GLSL gets `drawModel(s, row, origin, yaw, pitch, roll, anim, anim2, px)`:
the sphere round the origin, then the ray clipped to the model's box, the bins its span there crosses, and each of
their parts by its own box or sphere; what remains is moved by its animation, taken into its own frame, met flat,
solid or — a pixel or so thick — as an impostor (its footprint along the axis facing the camera), given its
material (brushed metal, polymer stipple, wood grain, paint chipped at the edges, rubber, coated glass, a glow),
worn edges and pattern, and laid into the surface at its height like every part of a body. The soldier shader
draws the held item with it (`uExtra[15].x` is the model row, `WEAPON_KIND` is gone); the `model` entity shader
draws weapons on the floor and scenario displays, and later projectiles, racks, emplacements, drones and vehicles.
This is the skins round's idea — a look is a parameter set, not a new shader — at scale: models go in a texture
because 35 guns × ~25 parts is too much for constant arrays (compile time, registers) and must load from data later.
Today's five guns and three grenades are custom parts first (`legacy-<item>`, pixel-identical), their ports to plain
parts beside them; an item's look names which is drawn (`ItemLook.model`; `client/looks/model-items.ts` reads it).

**Vehicles and emplacements from the same format** (phases 7–8). A Humvee or a tank is a `ModelDef` of ≤ 64 solid
parts drawn at life size by the `model` shader, its quad fitted to its bounds' corners as the camera sees them (a 2 m
hull leans away from the view's centre like the walls):

- **Hull**: bevelled boxes; a tapered box's `h0 → h1` is a glacis, `w0 → w1` a narrowing nose; wheel arches, a cab,
  a bed, stowage are more boxes. Paints: `paint-sand`, `paint-olive`, `paint-black` (chipped at the edges).
- **Wheels**: solid tubes turned `yaw: π/2` (their axis across the hull) in `rubber`, a hub disc in `gunmetal`; anim
  `wheel` turns their tread's phase by `anim2.w`, and the front pair takes `steer` — a yaw about its own z by a
  steering channel the first vehicle adds to `uExtra[1]` (the model shader's `uExtra[0]` is `anim2` today).
- **Tracks**: a box along each side with ribs (the links) and road-wheel discs; anim `track` scrolls the ribs by a
  per-side offset (`uExtra[1]`), as the wheels turn.
- **Turret and gun**: parts with anim `turret` turn about `pivots.turret` by `anim2.y`; the gun's parts (`barrel`) pitch
  about `pivots.barrel` by `anim2.z`, then turn with the turret — a two-level hierarchy without a scene graph. The
  bins count them in every slice they can sweep. The `models` scenario's `show-turret` is the proof: a hull, four
  wheels, a turret turned, its gun raised, head and tail lights.
- **Lights**: `glow-*` materials (tail lights always lit), anim `light` for the headlights (on with `anim.y`); the
  light they cast is the vehicle's look adding point lights on the CPU, as flashlights are.
- **Emplacements**: an MG nest is a ring of sandbags (balls or turned tubes), a tripod (turned tubes) and the gun's
  model turned by `turret` / `barrel`; a mortar pit a disc and a tube pitched up by `barrel`.
- **Damage and wrecks**: a burnt-out hull is its own model (`humvee-wreck`: the same parts in `paint-black`, the wheels
  gone); a per-draw scorch amount is a parameter the model shader gains with the first wreck.
- **Shadows and sight**: the model shader's contact shadow is its bounds' soft footprint; a vehicle's sun shadow (its
  boxes cast along the sun, as the soldiers' capsules are) and its place in the eye row (casters) come with Phase 8
  (§8's risk "Vehicles block the sim's sight but not the GPU's eye row").

**Rig styles.** `HOLDS` gains hold styles (heavy-hip, launcher on the shoulder, shield and pistol, chainsaw, flamer,
item in both hands, and a seated pose from the seat's look); `holdFor`'s per-id tweaks become `holdOffset`. Reload and
cycle keyframes become styles computed from the model's anchors: today's `magReloadKeys(id)` with its two id tests
becomes `magReloadKeys(anchors, style)`, the shell reload reads the model's anchors instead of the Scattergun's,
`CYCLE_TIME` comes from the cycle style. New styles: belt box (cover up, belt out, belt in, cover down), rocket (a
round into the tube), cell and canister (swap), none.

**Fire-effect styles** (`FIRE_STYLES`, code, one module each, handlers for the events it answers, parameters from
the look):

| Style | What it draws | From |
| --- | --- | --- |
| gun | muzzle star and its shadowed light, smoke wisp, brass, tracer, the magazine on a reload, kick and shake (the local player) | today's `effects-guns.ts` with `GunLook` |
| shotgun | gun + pellet tracers and extra sparks | today's `=== "scattergun"` branches (`pellets > 1` in the def) |
| suppressed | gun with a small flash, no light, a faint tracer | a mode tag (USP-S, M4A1-S) or the item (MP5-SD) |
| minigun | gun with a flash light every third shot, one casing in four, a smoke plume, the barrels glowing with heat | M134 |
| beam | a core and a halo segment from the muzzle to the end every frame, lights along it, scorch decals, heat glow | laser rifle |
| stream | flame particles (lit `Fire`) with drag and gravity along the stream, nozzle and mid lights, heat haze | flamethrower |
| launch | muzzle blast, the backblast's dust cone, the projectile renderer's smoke trail | RPG, 40 mm, mortar, tank |
| melee | a swoosh trail, sparks off walls | knife, machete, chainsaw, bash |

Hits and impacts dispatch by damage type and surface: bullets and pellets as today, explosive, fire (no blood, an
ember), laser (a scorch and a glow), crush. Payload looks (blast, flash, area) are today's `effects-blasts.ts`
parameterised by size (a mortar's blast is an HE's scaled up; a vehicle's adds a fireball column and a wreck fire).

**Sound looks.** Today's `ShotVoice` is already a parameter set (crack, body, thump, tail, roll, action): 35 guns are
35 of them, in the looks, not in `synth-guns.ts`.

```ts
export interface SoundLook {
  readonly shot?: ShotVoice | { readonly loop: LoopId };   // a one-shot voice, or a loop (the M134's burr)
  readonly cycle?: "pump" | "bolt";
  readonly reload: { readonly light: number };             // today's `pistolish` 1.35
  readonly draw: "rifle" | "pistol" | "knife" | "grenade" | "heavy";
  readonly casing: "brass" | "shell" | "none";
  readonly casingDelay?: number; readonly cycleDelay?: number;   // today's CASING_DELAY, CYCLE_DELAY
}
```

**Loops** (`LOOPS`, client code) are new: voices started, driven every frame from the state and stopped by the audio
director — engines by throttle, the chainsaw's rev, the M134's spin and burr, the flamethrower's hiss, the laser's
hum, fire crackle, the drone's buzz, a gas hiss — the nearest 12 at once (one-shots keep `MAX_VOICES` 56).

**HUD and icons.** `ICONS` (SVG paths in today's 64 × 20 kill-feed frame; `ui/glyphs.ts`'s paths are the first
entries) for items, entity defs, statuses and "world"; the slot strip becomes the category strip (keys 1–7, owned,
active); belts show chips for the grenade, deployable and consumable categories; the held item's gauges come from its
definition (magazine and reserve, heat, spin, fuel, battery, mode); statuses as icons; a channel's progress
(bandaging, planting, defusing); a seat HUD by control (speed, the hull by face, the mount's ammo and heat); the mode's
HUD by mode id (`MODE_HUDS`: timers, scores, flags).

**Entity renderers** (`ENTITY_RENDERERS`, one file per kind, per-track lists as client systems have):

```ts
export interface EntityRenderer<E extends Entity = Entity> {
  readonly kind: EntityKindId;
  attach?(ctx: ClientContext): void;        // its own events (a mine's click, a hull going up)
  draw(ctx: ClientContext, frame: FrameInfo, e: E, pose: Pose, out: DrawLists): void;
  /** Default: drawn when friendly, or seen at its height (Visibility.canSee). Mines: their team only. Areas: always. */
  visible?(ctx: ClientContext, e: E): boolean;
}
```

One `entities` client system walks `state.entities`, interpolates, applies the fog of war once and calls the
renderer. Today's `drawGrenades`, the soldier system's dummies and drops and `drawSmokes` become the first renderers
(the same draw calls and `order` values). As landed in P7c (§5.2 P7c says what changed from this sketch: `update`,
`drawAfter`, `forget`, the frame's camera view handed to `draw`), with smoke waiting for P5.

**Team, status and mode looks.** `TEAM_LOOKS`: name, CSS colour, and per skin the soldier palette's row — the shader
takes a palette row (`uP[0].z`), not a team number, so `RAIDER = team < 0.5` goes and N teams are N × skins rows of
the generated tables. `STATUS_LOOKS`: burning (flames on the body and a flickering light), bleeding (drips, a trail
of decals), gassed (a cough, a blur and a green tint for the local player), dazed (a sway), spotted (an outline and a
radar mark for the spotter's team).

### 3.11 The hook layer (F8)

```ts
export interface HookList<F extends (...args: never[]) => unknown> {
  add(fn: F, order?: number): () => void;   // lower order first, then registration order; returns the removal
}
export interface SimHooks {
  readonly preStep: HookList<(ctx: SimContext) => void>;
  readonly postStep: HookList<(ctx: SimContext) => void>;
  readonly damage: HookList<(ctx: SimContext, targetId: number, info: DamageInfo) => DamageInfo | null>;   // change or cancel a blow
  readonly heal: HookList<(ctx: SimContext, targetId: number, amount: number, source: string) => number>;
  readonly spawn: HookList<(ctx: SimContext, s: Soldier) => void>;
  readonly death: HookList<(ctx: SimContext, victimId: number, info: DamageInfo) => void>;
  readonly use: HookList<(ctx: SimContext, s: Soldier, item: ItemInstance, action: ActionDef) => boolean>;   // false vetoes
  readonly interact: HookList<(ctx: SimContext, s: Soldier, e: Entity) => boolean>;                           // false vetoes
  readonly event: HookList<(ctx: SimContext, e: SimEvent) => void>;       // every emitted event, after the listeners, inside emit
}
```

Rules: hooks are configuration, like the map — a Sim built with the same mode and scripts has the same hooks in the
same order, so determinism holds. A hook writes the sim only through its API (`applyDamage`, `heal`, `give`,
`world.spawn`, the mode's state), never reads a clock or `Math.random` (`ctx.random()` draws from `state.rng`), and
keeps its own data in `state.script` (a JSON object, hashed and snapshotted). The bots' hearing — `hearEvent`, called
inside `emit` today — becomes the first `event` hook; the mode registers its own at setup. Later, scripts run in a
sandboxed interpreter that sees only this API, each hook with an instruction budget, and content packs register
definitions before the first Sim.

### 3.12 Determinism, snapshots, multiplayer

- **What keeps it deterministic**: principles 1–6; phases (§3.3); queries sorted by id; hooks as configuration; the
  derived hash synced, never read stale.
- **Randomness streams**: `state.rng` for decisions (bots, flung weapons, as today); `shotJitter(jitterId, shot,
  salt)` for spread and recoil (as today); `entityJitter(id, counter, salt)` for per-entity variation (a fire's
  flicker in the sim, a mine's arming delay), so one entity's draws never shift another's; the client's cosmetic
  `Rng` stays separate.
- **Hashes**: `stateHash()` covers everything that changes behaviour, entities and mode state included; derived
  indexes are outside the state by construction. `contentHash()` covers the definitions.
- **Snapshots**: `structuredClone(state)`; `new Sim(map, { snapshot })` rebuilds the derived indexes and checks the
  content hash; `state.version` (appended) lets saved states migrate later.
- **Multiplayer** (later): the server runs the Sim; clients send numbered commands; snapshots go out at 20–30 Hz as
  per-id deltas (soldiers and entities are id-keyed records, so the diff is generic), filtered by what each player
  can see or hear with the sim's own `lineOfSight` and hearing ranges — the fog of war becomes real; each client
  predicts its own soldier with the same code and interpolates the rest (today's `Interpolator`); lag compensation
  keeps a short history of body positions beside the hash. String ids travel as registry indices.
- **Engines**: V8 (the browser) and JavaScriptCore (Bun) may differ in the last bit of `Math.sin` or `atan2`. The
  plan is server-authoritative, so a client never needs the server's bits and `stateHash` compares runs of one
  engine (tests, replays). If lockstep across engines is ever wanted, a `sim/fmath.ts` of polynomial trigonometry
  (like the weather's integer-hashed noise) replaces those calls.

### 3.13 How the work in flight fits

| Round | What it adds | How it fits |
| --- | --- | --- |
| Weather (landed: `694221b`, `fe4154d`) | `rules.windX / windY / visibility / stepHearing`, `windAt()`, the client's `WeatherState` | areas drift on `windAt` with per-definition shares (smoke's are today's); gas drifts faster, flares sway; `visibility` also limits drone spotting and gunners; rain dousing fires later is an appended `rules.wetness` that fire areas read |
| Team skins (sim landed `2712763`; client in flight) | `Soldier.skin`, `SKINS_PER_TEAM`, the skin table and its generated GLSL | `TeamDef.skins` replaces the constant; `validSkin(skin, team)`; the shader's `RAIDER = team < 0.5` becomes a palette row from `TEAM_LOOKS` (P6a); zombies and hostages are more rows |
| The fallen (`aa128cf`) | bodies stay on their floor, judged where they lie | unchanged; a soldier killed in a seat falls with the hull as its wall |
| Crouch (queued) | `Soldier.stance`, `BUTTON.Crouch`, stance heights, chest-to-chest bullets | the heights move into `ACTORS` (eye, chest and top per stance); a body's band is its stance's top; hitscan lines start at the wielder's chest and rise toward `aimZ`, so a crouched body behind a low wall is covered by the line rule, no special case. Crouch should land before P3a.2 (the hitscan behaviour), or P3a.2 adopts its helpers as they are |
| Dust Valley (placements landed `3cc6aa0`; builder in flight) | `EntityPlacement { kind, x, y, angle, params }`, `PLACEMENT_KINDS`, `RoadGraph`, props anywhere, `radarRange` | `SPAWNERS[kind]` turns placements into entities at `populate()`; a rack's `weapon` and `params.item` become ItemIds; `params.team` a team index; the road graph feeds the driver brain; the static prop index (§7) keeps lines and movement fast among its many props |
| Flashbang rework (queued) | light and bang, partial whiteouts, bots too | best on F2: the light gives `blinded`, the bang `deafened` and `dazed`; if it lands first, F2 migrates its fields as it migrates today's |

### 3.14 Recipes: what adding something takes

| To add | Sim (data) | Sim (code) | Client | Nothing else |
| --- | --- | --- | --- | --- |
| a gun (the AK-47) | an `ItemDef` in `content/items-rifles.ts` | — | an `ItemLook` + a `ModelDef` (parts) + a `ShotVoice` + an icon path in the rifles' look files | no system, HUD, bot or audio file changes; the content lint and the arsenal scenario pick it up |
| a throwable (the Molotov) | `ItemDef` (throw) + `ProjectileDef` (bounce, trigger `impact`, payload area `fire`) | — | look, model, the fire area's renderer (shared) | — |
| a mechanic (a charge trigger, a new behaviour) | the definition field | one behaviour or trigger module + one registry line + its tests | a fire style if it looks new | — |
| a vehicle (a quad bike) | a `VehicleDef` + a placement kind on the map | — (a new drive model, e.g. a boat, is one `DRIVES` entry) | a model (hull, wheels, lights), an engine loop, an icon, the seat camera | — |
| a status (poisoned) | a `StatusDef` | — | a `StatusLook` | — |
| a mode (TDM) | `TeamDef`s | a `GameModeDef` module | a mode HUD | — |

---

## 4. Coverage: every roadmap item

Each row names what the item needs from the foundation. "Code" is a behaviour, kind, motion, payload, drive, control
or brain that already exists in the design; the few rows that add code say so, and that code is one module behind a
registry entry, not a branch in someone else's file. Presentation: model (parts), hold, reload / cycle style, fire
style, sound look or loop, icon, renderer.

### Phase 3 — guns

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver | nine secondary `ItemDef`s; ammo 9mm, .45, 5.7, .50 AE, .357; Glock-18: `modes` semi / burst 3 on Alt; USP-S: `modes` suppressed / bare (damage, spread and a `silenced` tag), 1.2 s toggle; CZ75-Auto: `press: "hold"`; R8: `press: "charge"` 0.4 s, Alt a fast fan (`press: "hold"`, wide spread) | hitscan, toggle; trigger press / burst / hold / charge | bullet; penetration per ammo (Five-SeveN high) | pistol hold; slide as an `action` part; mag-pistol reload (R8: a cylinder-swing style); gun or suppressed style (by mode tag); nine `ShotVoice`s; icons |
| SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon | seven primary `ItemDef`s, `press: "hold"`; MP5-SD tagged `silenced`; P90 50 rounds, Bizon 64 | hitscan | bullet | rifle hold (compact models); the P90's top magazine and the Bizon's helical one are parts; mag-rifle reload; gun / suppressed style |
| Shotguns: Nova, XM1014, Sawed-Off, MAG-7 | four primary defs, `pellets` 8–12, `falloffStart`; Nova and Sawed-Off shell reload + pump; XM1014 `press: "hold"`, shell reload; MAG-7 a magazine (`reload: mag`) | hitscan (pellets) | pellet | pump cycle (Nova, Sawed-Off); shotgun style; shell or mag-rifle reload; shell casings |
| Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000 | eight primary defs; FAMAS `modes` auto / burst 3; M4A1-S suppressor mode; SG 553 and AUG `alt: zoom` 1 level; ammo 5.56, 7.62 | hitscan, toggle, zoom | bullet (7.62 penetrates more) | rifle hold; the bullpups (AUG, F2000) are models whose anchors put the grip and magazine well behind the trigger — the rig's IK follows the anchors, no new hold; gun / suppressed style |
| Snipers: SSG 08, AWP, G3SG1, SCAR-20 | four primary defs; SSG 08 and AWP `press: "press"` + `settles` (bolt), G3SG1 and SCAR-20 semi-auto; all `alt: zoom` 2; `.338`, 7.62 | hitscan, zoom | bullet, high penetration | bolt cycle (SSG, AWP); rifle hold with a `holdOffset`; scope parts; the existing scope post layer |
| Heavy: M249, Negev, M134 minigun | M249, Negev primary (`lmg`), belt 100 / 150; Negev's spread tightens as it fires (`SpreadDef.perShot` < 0 after a count — one optional field); M134 heavy with `spin` (Alt spins up), `heat`, weight 18 kg (slow) | hitscan; spin and heat in `carryItems` | bullet | heavy-hip hold (M134); belt-box reload; minigun style (lights rate-limited, a casing in four, heat glow on a `cluster` of six spinning barrels); M134 spin and burr loops |
| Sandbox "give weapon" picker; racks and spawns | `sim.give(id, item)` (a sandbox action, `give` event); racks and `item` placements hold any `ItemId` | the rack / item-spawn kind (P1.5) | — | the panel lists `ITEMS` by category with icons and names; the rack renderer draws any item's model |

### Phase 4 — melee and special weapons

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Machete | melee def: wider `arc`, `reach` 1.3, Alt a heavy chop | melee | `blade` (a damage type that carries `bleeding`; today's knife keeps `melee`, no bleeding) | knife hold, machete model, melee style (swoosh), chop sounds |
| Chainsaw | melee def with `pulse` (continuous while held) + `spin` (revs with Alt or Fire, fires only revved) + fuel as its magazine (canister reload), 7 kg | melee, spin | `blade`, bleeding | chainsaw hold; a chain `anim` part; continuous sparks and blood; idle / rev loop |
| Laser rifle | heavy def: `beam` (range 40 m, damage per 1/32 s pulse), `heat` (locks), a cell magazine with `regen` | beam | `laser`; a chance of `burning` | beam style (core, halo, lights along it, scorches, the barrel glowing), hum loop |
| Flamethrower | heavy def: `stream` (7 m, 0.25 rad cone, 5 rays per 1/16 s pulse), fuel magazine, 20 kg | stream; area `fire-patch` where the rays end | `fire`; `burning` | flamer hold, a tank on the back (a worn model part), stream style (flames, lights, heat haze), hiss loop |
| Portal gun | heavy def: `projectile` (`portal-bolt`) on Fire (blue) and on Alt (orange); payload `portal` | **new code**: the `portal` kind (a pair per owner on wall faces) and one `transit` query consulted by soldier movement, the bounce and ballistic motions and hitscan lines (two hops at most); bots do not path through portals | — | a portal renderer on the face (a swirling rim, not a view through), a light, a whoosh |
| Riot shield | equipment, worn `arm`, `raisedWith` secondary and melee (a primary or heavy lowers it); passive `block` { arc 1.2 rad; bullets, pellets, melee × 0; explosive × 0.4 }; `Gadget` = bash (melee, heavy, a `dazed` dose); 6 kg | the passive block in `applyDamage`: a blocked blow becomes an `impact` on the shield (metal), not a `hit` | melee, dazed | shield-pistol hold, a shield model as a worn part, sparks on it, a bash style |

*Landed (the machete, the chainsaw, the riot shield: `content/melee.ts`, `sim/melee/`; ROADMAP Phase 4)*, as the rows
say, with these differences. `MeleeAction` appended `cleave` (every body in the arc), `windup` (a committed channel
before the blow: `busy` "melee"; the behaviour's `finish` strikes), `daze`, `push` and `heard` (bots' hearing, from the
`melee` event); a `pulse` action (the chainsaw) runs through the trigger gate, a unit of its magazine (fuel) a pulse,
and `SpinDef.fuel` keeps a dry engine from revving; `ItemDef.turnRate` limits the aim's turn (sim/melee/heft.ts); the
`blade` damage type carries the bleeding (the knife keeps `melee`). The shield: `Passive.block` is a `BlockDef` (its
arc is a half-angle, 0.96; `hp` 650 in the instance's `mag`, `blast` 0.4, `low` 0.3, `reach` 0.45, `speed` 0.8);
rounds meet the plate *in their line* (`plateAlong`, sim/melee/shield-plate.ts: its circle and arc, its band of
heights under the one line rule) and stop there — a `block` event, not an `impact` —, while blows with no line
(blades, fists, blasts) meet it in `applyDamage` (`guardBlow`); `WornDef` appended `on` (raised as it comes), `lowers`
(tags that sling it: "two-handed") and `gadget` (the bash, on V — and on Alt only while the item in hand has no Alt of
its own: `altTaken`). The client: `ItemLook.swing` / `trail` / `saw` / `shield`, the `saw` hold, the `refuel` reload
style, the `chain` model animation (the spin value the chain's run, the heat its revs: client/barrels.ts), clear
materials (`MaterialDef.clear`), `RestPose.pitch`; systems `shields` (drawn at the rig's off hand, marks on the
plate) and `melee-fx`; sounds `audio/engine-loops.ts` and `audio/synth-melee.ts`; scenario `melee`.

### Phase 5 — explosives, throwables, deployables

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| RPG | heavy def: `projectile` `rpg-rocket` (`pitch: "level"`, backblast 4 m), `alt: zoom` 1; ammo `rpg-heat` (penetration 0.9), one round, rocket reload | projectile; motion `rocket` (thrust, arms at 5 m, impact); payload `blast` (+ tile damage) | explosive; backblast damage and push | launcher hold; launch style (backblast dust); rocket renderer (flame, smoke trail, light); whoosh loop; a big blast |
| Grenade launcher (40 mm) | heavy def: `projectile` `40mm-he` (`pitch: "solve-low"`: it lands on the cursor), one round; ammo `40mm-he` (a smoke round is another ammo type naming another projectile) | projectile; motion `ballistic` (arms at 10 m; a dud before bounces) | explosive | launch style (small), the predicted arc, a small blast |
| Molotov | grenade def (throw) → `molotov` (bounce; trigger `impact`: it breaks) → payload area `fire` | throw, bounce, payload `area`, area `fire` (smothered by smoke) | fire; `burning` | a bottle with a burning rag (a light), the fire area's renderer (flames, light, heat haze, scorch), crackle loop |
| Gas grenade | grenade def → `gas` (bounce, fuse 1.5) → area `gas` (drifts at 0.25 of the wind) | area `gas` applies `gassed`; the gas mask's passive blocks it | gas; `gassed` | a yellow-green lit haze, hiss, the local player's cough, blur and tint |
| Flare | grenade def → `flare` (bounce, fuse 0.5) → area `flare` (a 30 s light; at night optionally `spotted` for the thrower's team) | area | — (glare: `blinded` doses to night-vision users near it) | a red, flickering, shadowed light, sparks, smoke, hiss |
| Mines: anti-personnel and anti-tank | deployable defs → `mine` kind with a `MineDef` (who sets it off: bodies — AP; ≥ 1000 kg hulls — AT; radius; arming 2 s; payload; seen only by its team; 10 hp, so shooting one sets it off) | deploy; kind `mine` (`trigger` from the hash, `LAYER.Trigger`) | explosive; AT: penetration 1 (it beats every face) | a half-buried disc (AT: a larger one), an outline for its team, a click before it goes |
| Laser tripwire mines on walls | deployable def, `place: "wall"` (a face within 1.5 m) → `tripwire` kind: its beam runs along the face's normal to the next solid (≤ 8 m); a body crossing it (`world.along`) sets it off; payload `blast` with a forward cone | deploy; kind `tripwire` | explosive | a small box on the wall, a thin red line (faint to enemies, bright to its team and through night vision), a beep |
| Satchel charge | deployable def (throw it or place it: a projectile with trigger `command`), `alt: detonate`; payload `blast` with large tile damage (breaks walls once they are breakable) | throw, detonate | explosive | a canvas pack with a blinking LED, the detonator's click |

### Phase 6 — equipment and consumables

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Bandage | consumable: `consume` { 2 s channel, 10 hp over 3 s, cleanse bleeding } | consume, `heal`, `busy` | ends `bleeding` | item hold, a wrap animation, a rip, the HUD's channel bar |
| Medkit | consumable: `consume` { 3.5 s, 50 hp, cleanse bleeding and burning } | consume | ends both | a case model, zip sounds |
| Ammo box | deployable: `deploy` (ahead, 1 s) → `supply` kind (interact: refills the reserves of the guns you carry to their `ammo.reserve`; 4 uses; its team) | deploy, interact | — | a crate model, the HUD's prompt, a clack |
| Gas mask | equipment, worn `face`, 1 s toggle; passive `immune: ["gassed"]` | toggle | blocks `gassed` | a mask part on the head, a vignette and breathing loop for the local player |
| Night vision | equipment, worn `eyes`, 0.5 s toggle; passive `doses: { blinded: 1.6 }`, battery 120 s | toggle, batteries in `carryItems` | more `blinded` from flashes and flares | goggles part (flipped down), a new post layer (green phosphor, amplified light, noise, lights blooming) for the local player |

*Landed* (track/equipment, with P7d above): as planned, with these numbers and differences —

- **Bandage** (`consumable`, stack 3): Fire held 2 s; 10 hp over 2 s (`mending`), ends `bleeding`; a run (> 2.8 m/s:
  a walk keeps it) or a blow breaks it (`ConsumeAction.breaks`). **Medkit** (stack 1: its charges): 4 s; 50 hp over
  6 s, ends `bleeding` and `burning`; the same breaks.
- **Ammo box** (`deployable`): 1.2 s to put down on the floor at the cursor within 1.6 m (a blow breaks it), one out
  per soldier; its `supply` crate tops up every friend within 1.4 m — every carried gun's magazine and spare rounds,
  for anyone a fifth short of a full load — six times, lies empty 8 s, and goes after 3 minutes. Walked up to, not
  E-pressed (bots use it without knowing it). `RESTOCKS` is the hook for a mortar pit's shells and an emplacement's
  belts: a restock with an `entity` function (the crate offers it every body and interactable within its reach) and
  its id in a crate's `stocks`.
- **Gas mask**: 0.9 s on or off (the gun stays in hand, dipped: the off hand works it); lends "gas-mask".
  **Night vision**: 0.5 s; doses `blinded` × 1.6 and holds it 1.6 × as long; a 150 s battery, recharging at a third of
  a second a second while off (a flat one comes back on at a tenth).
- **Keys**: `X` the face slot (the mask), `N` the eyes (night vision): `WORN_ACTIONS` → `Command.equip`; `6` / `7`
  raise the ammo box and the consumables as before.
- **Bots** (`sim/bot-kit.ts`, from the items' data): out of a fight they bandage when bleeding (the cure that heals
  least first) and open a medkit at 55 hp or less, drop their ammo box where a friend within 6 m is short of rounds,
  pull the mask on in a cloud whose status it blocks (off once none is within 2.5 m of its edge), and wear goggles down
  at night with their flashlight off.

### Phase 7 — emplacements and the drone

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Mounted machine-gun nests | placement `mg` → emplacement `mg-nest`: mount `m2` / `pkm` (hitscan, `heat`), an operator seat (control `aim`, exposure 0.5), arc ± 60° | seats, control `aim`, hitscan through a mount wielder; brain `operator` (bots man them) | bullet; the operator is hittable in its band | tripod gun model (turret anim), sandbag ring, a kneeling pose, heat glow, the E prompt |
| Mortar pit | placement `mortar` → emplacement `mortar-pit`: mount `mortar-tube` (`projectile`, `pitch: "solve-high"`, one round); ammo HE / smoke / illumination (each names its projectile); `mortar-he` ballistic, impact, `incoming` 1.5 s, `fromAbove` | seats, projectile, motion `ballistic`, payloads `blast` / `area` | explosive (top armour) | a targeting view (the camera over the aim point, the landing circle and flight time), the tube, a thump, the whistle on `incoming`, a big blast |
| Piloted quadcopter drone | item `drone` (deploy with `pilot`) or placement `drone-station` (interact: launch) → `drone` kind with a `DroneDef` (speed, 4 m altitude, battery, 40 hp, two bombs, spotting) and a remote `pilot` seat | control `fly`; spotting in its step; bombs are bounce projectiles; `Command.aimZ` lets lines climb to it | `spotted` on enemies it sees; it can be shot down | a quadcopter model (four spinning rotor discs), its shadow, a buzz loop, the camera switched to it with a battery and bombs HUD, spotted marks for the team |

### Phase 8 — vehicles

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Vehicle framework | `VehicleDef` (hull, drive, mass, engine, seats, mounts, armour profile, damage states, explosion, wreck) | kind `vehicle` (phase control, `LAYER.Body \| Blocker \| Interact`), `DRIVES` wheeled and tracked, controls `drive` / `aim`, box collisions, crush, line blockers (`traceWorld`), enter / exit / seat switch, wreck kind | facing armour, chip, threshold; `burning` on the hull → explosion → wreck with a fire patch | vehicle renderer (parts with wheel, track, turret and barrel anims), headlights as cone lights at night, wheel dust and track marks, engine loop, smoke and fire by damage state, the driving camera and seat HUD |
| Car and pickup | two `VehicleDef`s (wheeled; no mounts; `light-vehicle` profile) | as above | small arms hurt them a little | models, horns |
| Humvee with an M2 gunner turret | `VehicleDef` (§3.8) with mount `m2` | control `aim` for the gunner | the gunner exposed at 0.6 | turret anim, gunner pose |
| Tank (cannon + coaxial MG) | tracked `VehicleDef`; a gunner seat with Fire → cannon (`projectile`, ammo AP / HE) and Alt → coax (`pkm`); `tank` profile | drive `tracked`, two mounts per seat | AP penetration 1; the tank's front resists RPGs | turret and barrel recoil anims, launch style scaled up, tracks |
| Anti-tank balance | profiles and penetrations as data; a tuning table test (time to kill per weapon × face) | — | small arms chip, AT weapons kill | the hull's damage states |
| Bots driving (road graph) and gunning | the map's `RoadGraph` | brains `driver` (A* on the graph, lane keeping) and `gunner` | — | — |

### Phase 9 — integration

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Bots use the new weapons, items, emplacements; balance; perf with many entities | `ItemDef.bot` (`role`: anti-tank, heal …), brain per seat | the soldier brain picks items by role and range; seat-taking | — | §7's budgets and the max-load bench scenario |

### Later (not scheduled)

| Item | Data | Code | Damage / status | Presentation |
| --- | --- | --- | --- | --- |
| Zombies and zombie mode | `ActorDef` `zombie` (speed, hp, built-in claws, carries nothing); team `zombies` hostile to humans | brain `zombie` (chase by A*, strike); mode `zombies` (waves from zones; infection: a human killed by a zombie respawns on the zombies' team with the zombie actor) | melee; bleeding | zombie palette rows, a shambling gait variant (rig parameters per actor), groans, a claw style |
| Capture the flag | team defs; area `zone` (capture points) | kind `flag` (carried: follows its carrier, drops on death, returns after 20 s; interact "take"); mode `ctf` | — | a flag renderer (cloth in the one wind), HUD flag states |
| Deathmatch | team `everyone`, hostile to itself | mode `dm` (spawn far from enemies, score kills) | — | the free-for-all scoreboard |
| Team deathmatch; multiple teams | N `TeamDef`s, a relation matrix | mode `tdm` (score limit, timer) | — | `TEAM_LOOKS` rows, N-team scoreboard and radar colours |
| Advanced map editor | `MapDef` is already layers + props anywhere + typed placements + roads (the map builder is its seed) | the editor writes `MapDef` JSON; `SPAWNERS` make entities; `PLACEMENT_KINDS` lists what can be placed; the map tests (footprints on open ground) validate | — | an editor UI over the same renderer |
| Console (CS-style) | a `RULE_INFO` table (range, label) for each `SimRules` field; client settings | cvars over rules and settings; commands over the debug API and sandbox actions (`give`, `bot`, `mode`, `kill`); in multiplayer, admin commands through the server | — | a console overlay |
| Breakable walls and objects | wall materials' `hp` and what they break into; breakable props as entities with hp (crates, exploding barrels: payload `blast`) | `damageTile` (§3.4), tile changes in the state, `map.version` | explosive, crush, tile damage | debris, rubble decals, local texture rebuilds |
| Hostages | `ActorDef` `hostage`, team `hostages` (neutral) | brain `hostage` (idle, follow its leader); interact "lead" (hold E 1 s); area `zone` (rescue); mode `hostage` (a damage hook penalises hurting them) | — | civilian palette rows, a follow indicator |
| Bomb defusal | item `c4` (deploy, only inside a `bomb-site` zone); equipment `defuse-kit` (passive tag) | kind `bomb` (timer, beeps; interact "defuse", hold 10 s, 5 s with a kit); mode `defuse` (rounds, freeze time, money in mode state, a buy menu: appended `Command.buy`) | a huge blast | the bomb model and its beeping light, the round HUD, the buy menu |
| Buildings, turrets, dispensers, suppliers, wall types, barbed wire | deployables with placement rules (grid snap, open floor, footprint clear, a limit per owner or team) | kinds: `turret` (an emplacement a brain operates), `dispenser` (an area that heals allies: `heal` instead of a status), `supply` (the ammo box's), a placed wall (a tile change with a material and hp), `wire` (an area applying `snared` and `bleeding`) | as their payloads | models, a build channel, a build menu under the deployable key |
| Multiplayer, a custom server | nothing new: commands are the only input, state is plain, ids are stable | the Bun WebSocket server runs `Sim`; snapshots as per-id deltas; relevance by line of sight and hearing; own-soldier prediction; lag compensation (§3.12) | — | the client's interpolation (today's) |
| Safe custom scripts with hooks / events | `state.script` | F8's hook lists + a sandboxed interpreter with an instruction budget; typed events as the read API | via `applyDamage`, `heal` | — |
| Asset loading | every content registry is JSON-shaped (principle 2): content packs of items, projectiles, areas, statuses, vehicles, teams — validated against schemas, registered before the first Sim, covered by the content hash | loading and validation; behaviours stay built-in code (packs name them by `kind`) | — | looks are data too (parts models, `ShotVoice`s, icons as SVG paths, palettes); shaders are not loadable |

---

## 5. Migration plan

About forty commits in nine work packages. Every commit is behaviour-preserving and independently green: `bun test`,
`bunx tsc --noEmit`, `bun run build`, the golden master, and the owning track's shot scenarios. Today's five weapons
and three grenades keep every number, every event and every tick; existing scenarios keep passing (their kits change
with the state they poke, in the same commit).

### 5.1 The safety net: a golden master (P0.3)

Before the first change, record what the sim does today and make every later step reproduce it exactly.

- **Scripts** (seeded, deterministic, in `tests/golden/`): each gun on the test range — held fire, taps faster than
  its cycle, walking and running, both scope levels, a reload, a shell reload interrupted, dry fire; the knife's
  slash and stab on a dummy and a wall; switching by keys, by wheel impulses on consecutive ticks, Q, the grenade
  cycle, G, E (swap, racks refilling); each grenade thrown at 4, 8 and 16 m in Dust Yard's grenade yard, a bank shot,
  one landing on a crate; an HE among loose weapons and grenades (pushes); smoke carved by bullets and a blast and
  drifting in the wind; a flashbang on two bots (panic, spray, recovery); respawns (timed and Space); dummies down and
  up; a 90 s 3 v 3 bot fight on Dust Yard with AI on; counted ammo and friendly fire both ways.
- **Recorded** per tick: every event of today's 30 types with its fields in a fixed order (numbers to 12 significant
  digits); and a digest of a canonical view — soldiers (id, x, y, vx, vy, aim, hp, armour, alive, the item in hand,
  its magazine and reserve, blindness) and world objects sorted by id (id, what — `grenade:he`, `drop:carbine`,
  `dummy`, `smoke` —, x, y, z, vx, vy, vz).
- The canonical view reads the sim through a few accessors in `tests/golden/view.ts` that each step keeps working, so
  the view — and the logs — do not change when the state's shape does.
- **Rule**: a step passes only if every log matches byte for byte. Event types and fields added by a step are outside
  the comparison. A step that means to change behaviour (none in the foundation) re-records in its own commit and says
  why.

### 5.2 Work packages

Sizes: **S** ≤ 1 agent-day, **M** 1–3, **L** 3–5. Each step below is one commit unless it says otherwise.

**P0 — Groundwork** (lead, S; blocks everything)
1. `tests/conventions.test.ts` resolves import paths: `src/sim/**` may import anything under `src/sim/` and the pure
   core modules (today only `./` imports pass, which forbids folders).
2. `src/sim/registry.ts`: `Registry`, `deepFreeze`, `contentHash`; tests.
3. The golden master (§5.1).
4. Pure splits, so packages can work in parallel without sharing a file: `grenades.ts` → `grenade-hand.ts` (pin,
   hold, throw: the items side) + `grenades.ts` (the world side); `drops.ts` → `pickup.ts` (E, G, swaps) + `drops.ts`
   (loose physics, racks); `damage.ts` → `damage.ts` + `death.ts` (death, scoring, the flung gun). Moves only.

*Landed* (`aefcf75`, `021b496`, `2435704`, `40fba54`, `bf3ed9e`, `c19aa0e`), as planned. What the packages after it
need to know:

- **Registry.** `contentHash(registries)` takes the ordered list (`content/index.ts` will pass its
  `CONTENT_REGISTRIES`), hashes keys sorted and leaves `test-` ids out. `Registry.add` also refuses a definition that
  is not plain JSON-shaped data (a function, `undefined`, NaN, a class instance), and a bad batch adds nothing.
- **The golden master** is `tests/golden/`: fifteen scripts (`scripts-*.ts`: the four guns, the knife, dummies,
  switching, respawns, counted ammo, friendly fire, the grenade yard, HE pushes, smoke, a flashbang on two bots, the
  90 s fight) on frozen maps (`maps.ts`: a golden range, and Dust Yard as of `4b421fa`, so the world track's map edits
  never move it), driven only by commands and sandbox actions. `recorder.ts` writes `recorded/<name>.log`;
  `golden.test.ts` compares them byte for byte (about 0.75 s for all fifteen, the full 90 s fight included, so there
  is no separate long run). The canonical view reads the state only through `view.ts` (`handOf`, `blindnessOf`,
  `killsOf`, `deathsOf`, `worldObjects`): a package that moves what they read updates them in the same commit.
  Re-record only for a deliberate change, in its own commit: `bun tests/golden/record.ts [name …]`.
- **The splits.** `death.ts` also took `dropOnDeath` from drops.ts (the flung gun is a death rule); `drops.ts`
  exports `spawnDrop`, and keeps `PICKUP_RADIUS` (the ui's hint imports it); `grenades.ts` keeps `FUSE` and `throwArc`
  and re-exports `PIN_TIME` / `THROW_TIME` / `REDRAW_TIME` for the rig (the soldier track's `client/rig/actions.ts`),
  until P3a moves them into the throw item.
- **Determinism, learnt on the way.** Ids are behaviour, not labels: `shotJitter`, the bots' aim sway and blind
  spray and weave, and a blast push's direction and spin all use the soldier's or object's id, and bots give way by
  id order. So P1's entities (racks and item spawns as entities, pickups) must not shift the ids today's soldiers and
  objects get, or the golden master fails — rightly: the shots would differ. The logs are exact for one engine and
  libm (Bun's JavaScriptCore on x86-64 Linux, where they were recorded): numbers are written to 12 significant digits
  and the view is digested as that text, so a last-bit difference in `sin`, `atan2` or `exp` elsewhere shows only
  where chaos grows it (the fight, bounces); re-record there if it ever does. Crouch, in flight, must keep standing
  behaviour exactly; the golden master checks it.

**P1 — The world (F1)** (sim-core agent, M)
1. `world/entity.ts`, `world/world.ts`: `state.entities` (appended, empty), `EntityKindDef`, `ENTITY_KINDS`, `PHASE`,
   the phase loop in `Sim.step` calling today's steps from their phases, `entity` / `entityEnd` events; unit tests.
2. `world/spatial-hash.ts`, `world.near` / `along`, `verify()`; randomised tests against brute force. Unused yet.
3. Dummies → the `dummy` kind; `state.dummies` goes; shot targets, grenade bodies and movement bodies read the world;
   the soldier system draws dummies from it; tests and scenarios use a `dummies(sim)` helper.
4. Grenades → the `projectile` kind (fields as §3.6; its step calls today's physics and `explodeHe` / `popFlash` /
   `popSmoke`); `state.grenades` goes; blast pushes, the interpolator (every `interpolate` kind) and the effects read
   the world.
5. Drops → `pickup`, racks → `rack`; `state.drops`, `state.racks` go; E through `InteractDef`; the client's drops
   and `DropLag` read pickups.
6. The hash behind the queries — movement bodies (soldiers in roster order, then dummies, then props, as today), shot
   targets, blast targets, grenade bodies, pickup reach; a bench (64 moving bodies: allocations and ms per tick,
   before and after).
7. `placements.ts`: `SPAWNERS` for the `item` placement (item spawns are racks); other placement kinds wait for their
   entity kinds.

*Landed* (`4d68f7f`, `4c8d32a`, `92abc13`, `3f154bf`, `4df83fc`, `dfe0955`, `c6c56e4`; the soak `80d6213`), as
planned; the golden master matched byte for byte at every step, `tests/sim-world-soak.test.ts` runs every golden script
with `verify()` after each tick, and the shot scenarios that show dummies, grenades, pickups, fights and the HUD's
pickup hint stayed within their run-to-run noise (what they log of the sim matched to the last digit). What the
packages after it need to know:

- **The store** (`sim/world/`): `state.entities` in id order; `ctx.world` (`World`): `spawn` (the next `nextId`,
  emits `entity`), `place` (what the map puts down at populate: an id from its own range, `MAP_IDS` = 10⁹ and
  `state.nextMapId`, so racks and item spawns shift no soldier's or object's id — dummies and a rack prop's first
  weapon keep `nextId`, as before the store: the golden logs hold those ids),
  `remove(e, reason)` (marks `dead`, emits `entityEnd`; compacted at the phase's end, at once outside a step), `get`
  (live only), `all(kind)` (id order; a new list after any change), `near` / `along` / `verify`, `soldier(id)`.
  Reasons so far: `went-off`, `picked-up`, `expired`, `evicted`. Kinds' records are written by one factory each
  (`spawnGrenade`, `spawnDrop`, `placeRack`, `createDummies`); tests use `tests/world-fixtures.ts` (`dummies`,
  `grenades`, `pickups`, `loose`, `racks`, `addGrenade`, `addPickup`), page scripts filter `state.entities` by kind.
- **The registry** is `entityKinds()` (`sim/world/kinds.ts`), not a constant: it fills itself on first use, since
  the kinds' modules import half the sim and some of it leads back (a pickup's E → `pickup.ts` → the interaction →
  the kinds). A new kind is one entry in `fill()`, in phase order. `EntityKindDef` gained `begin?(ctx)`, run as its
  phase starts (the projectile kind gathers the bodies grenades bounce off there); `damage`, `destroyed`, `trigger`
  and `seats` are not declared yet — P2 and phases 5–8 add them with their first user.
- **The tick**: soldiers, then `runPhase` for each phase; `PHASE_STEPS` in `sim.ts` holds what is not an entity yet —
  `decayBlind` in the status phase (P2's statuses replace it), `stepSmokes` in the area phase (P5's areas). An entity
  made during its own phase first steps next tick (a rack's fresh weapon; later a cluster bomb's bomblets).
- **The hash** holds every soldier (the fallen too: callers ask `alive`) under `LAYER.Body` and every entity whose
  kind has layers (dummies `Body`, pickups `Interact`; projectiles and racks none). Synced at the soldiers' stage and
  each phase start, a soldier also as its turn ends (a respawn is a jump); a query outside `Sim.step` syncs first.
  Queries return ids ascending; callers put soldiers first (the roster is in id order: `addSoldier` appends,
  `removeSoldier` splices) and keep their own exact tests, so results are the old scans'. The users: movement bodies
  (`MOVE_REACH` 2 m), shots (`along` the centre line, padded by range × sin of the widest pellet), blades, blasts,
  grenade bodies (gathered once as the phase starts — a soldier a blast kills still stops the grenades after it —
  then only those one tick's flight can reach) and E.
- **E** is `interact(ctx, s)` (`sim/world/interact.ts`, reached through `pickup.ts`'s `tryPickup` until P3 calls it
  from `stepHands`): the nearest entity whose kind has an `InteractDef`, within its reach, that it `can` use, with a
  clear floor line; **ties go to the newest** (today's `<=`, not the lowest id §3.3 says). The pickup kind's `use`
  is `pickUp`; the HUD's hint asks `interactable()`, the same rule.
- **The kinds' fields.** `ProjectileEntity`: `def` and `item` (typed `GrenadeKind` until F3/F4 widen them), `team`
  typed `Team` (until F6), `travelled` and `armed` present but not counted (F4). `PickupEntity`: `item` is today's
  `WeaponItem` (P3b: an `ItemInstance`), `rack` the id of what holds it. `RackEntity`: `prop` (-1: an item spawn,
  which the soldier system draws lying on the ground; a rack prop draws its own gun), `weapon`, `shelf`, `pickup`,
  `timer`. `DummyEntity`: today's fields; its kind has `body()`.
- **For P3a** (its move of the hand code into `items/` merges onto this): `targetsFor(ctx, shooter, near?)` takes the
  hash's ids and keeps soldiers first; `fireGun` asks `shotTargets` (an `along` query padded by the widest pellet);
  `swingKnife` asks `near(range)`; `standing` reads dummies with `world.get`; `throwGrenade` makes its grenade with
  `spawnGrenade` (returns a `ProjectileEntity`); `tryPickup` is `interact`. Port those into `items/targets.ts`,
  `items/hitscan.ts`, `items/melee.ts` and `items/throw.ts` — the golden master tells when it is right.
  **For crouch**: movement bodies come from `near(s, MOVE_REACH)` in `Sim.bodiesNear`, then props, as before; a
  dummy's `body()` still spans 0–1.8 m (a stance for dummies is not a thing).
- **For P2**: `damageTarget` finds dummies with `world.get`; move it to the kind's `damage` with `applyDamage`.
  **For P4**: `explodeHe` / `popFlash` / `popSmoke` take a `ProjectileEntity`; keep the projectile kind's `begin`
  (gathered bodies) and `bodiesNear` (one tick's reach) when the bounce motion moves. **For P7c**: `kindOf(e)
  .interpolate` drives the `Interpolator`; per-entity caches can key on `entity` / `entityEnd` (the effects' grenade
  headings still clear on `explode` / `flash` / `smoke`).
- **The bench** (`bun tools/bench-world.ts [seconds]`: 64 moving bodies on Dust Valley; allocations from JSC's GC
  log), back to back before and after P1.6: 64 scripted soldiers 0.39 → 0.28 ms and 499 → 183 KB allocated a tick;
  32 v 32 bots with their AI 0.55 → 0.42 ms and 608 → 318 KB. What is left in the crowd is mostly `moveSoldier`
  copying Dust Valley's hundreds of props into every move (`[...bodies, ...map.obstacles]`): the static prop index
  (§7) is the next win there, and the bots' sight (every pair, every tick) in the fight.
- **Item spawns** (P1.7) change Dust Valley: its seven `item` placements now hold their guns (drawn on the ground; E
  swaps as at a rack). An item spawn and its first weapon take map ids, so the map shifts no soldier's id (bots'
  skins, shot jitter and sway are dealt by id); a refill takes the next id. The golden maps have none.

**P2 — Damage and status (F2)** (damage agent, M; after P1.3)
1. `damage/`: `DAMAGE_TYPES`, `PROFILES` (soldier, dummy), `DamageInfo`'s four new fields, `applyDamage` for soldiers
   and entity kinds, the `hooks.damage` point (empty), `damageType` appended to `hit` and `death`.
2. `damage/status.ts`: `STATUSES`, `Soldier.status`, the status phase; `blinded` replaces `flashBlind` / `flashHold`
   in one commit with its readers (bot-blind, effects' whiteout, the rig's blind layer, the audio's muffle and ringing,
   the HUD) through `blindness(s)` / `blindHold(s)`.
3. Burning, bleeding, gassed, deafened, dazed, spotted; `mods` read by movement, spread and bots' senses (neutral with
   no status); `heal()`; `status` and `heal` events; unit tests with test doses.
4. Facing armour (`throughArmour`, `faceHit`, profiles with `facing`) and the tile layer (`state.tiles`, the `GameMap`
   overlay and `version`, `damageTile`, `tile`, the level textures rebuilt round a tile); unit tests. Nothing breaks
   yet (every material's hp is 0).

*Landed* (`c35a6a0` the move, `9787244` P2.1, `71ddccc` P2.2, `73e0073` P2.3, `94d683d` P2.4; then the user's three
asks on top: `092a269` the flashbang rework, `90464fc` the whiteout hiding the HUD's world tags, `1cf54a9` hit
zones), as planned: the golden master matched byte for byte at every P2 step; the rework and the zones are deliberate
changes, each re-recording only the logs it moves (four with a flashbang; nine where a round strikes a body), each log
first differing at its first `blind` / `hit`. What the packages after it need to know:

- **Where things are.** `src/sim/damage/`: `types.ts` (`DamageInfo`, `DamageTypeDef`, `ResistanceProfile`, `HitZone`,
  `Face`, `StatusDef`, `StatusMods`, `StatusInstance`, `TileMaterial`, `TileChange`), `damage.ts` (`applyDamage`,
  `falloffDamage`, `absorbArmour`, `shownSource`), `profiles.ts` (`resist`, `hitZone`, `throughArmour`, `faceHit`,
  `armourShare`), `status.ts` (`applyStatus`, `statusOf` / `statusAmount`, `blindness`, `blindHold`, `deafness`,
  `statusMod`, `endStatus`, `cleanse`, `endStatusesAtDeath`, `clearStatuses`), `status-phase.ts` (`stepStatuses`: the
  status phase, damage pulses), `heal.ts` (`heal`), `tiles.ts` (`damageTile`, `changeTile`, `tileHp`,
  `materialAt`). `src/sim/hooks.ts`: `HookList` (`add(fn, order)` returns the removal; `list`) and `SimHooks` with
  `damage` and `heal` — P8 appends the rest. `src/sim/flash.ts`: the flashbang (out of `blast.ts`). Content:
  `damage-types.ts`, `profiles.ts` (`KEVLAR_ABSORB`, `BODY_ZONES`), `statuses.ts`, `materials.ts`; `DAMAGE_TYPES`,
  `PROFILES`, `STATUSES`, `MATERIALS` appended to `CONTENT_REGISTRIES`.
- **Where it differs from §3.4.** `DamageInfo.source` is a string; the events and `lastHit` still carry today's
  `DamageSource` (`shownSource`) until the looks take any id (P7a). `EntityKindDef` gained only `damage` (the dummy
  is its first user): no default hp/maxHp rule and no `destroyed` yet — their first users add them. The kevlar's types
  are derived from the damage types' `armour` flag (one list, not two). `throughArmour` is `chip + (1 − chip) × k^16`
  (`ARMOUR_EDGE`): the cube let an RPG through a tank's front almost whole, against the text; 16 gives 0.43. A
  status's `decay` 0 means it ends as its hold does; `StatusInstance` appends `carry` (whole-point pulses carry the
  fraction); a new instance's first pulse comes a pulse after it starts. `blockedBy` and a passive's `doses` are data
  only: nothing is worn yet (P3c's worn items put the check in `applyStatus`). Events: `status` (every dose: amount,
  hold, source, by, and `fromX` / `fromY` when it came from somewhere), `statusEnd` (`faded`, `death`, `cleansed`),
  `heal`, `tile` (every change, `broke` on a break); `hit` / `death` append `damageType`, `hit` also `zone`. Tile
  materials are a registry by wall name (all hp 0); `changeTile` writes a tile outright (placed walls, the editor,
  tests); the damage hooks take bodies' ids, so tiles pass them by.
- **The flashbang** (the rework; ROADMAP Phase 0): light → `blinded` only to eyes that see the flash (`lineOfSight`
  at the stance's eye height): direct glare `flashFacing(cos) × (1 − smoothstep(3, 18, d))` and reflected glare
  `(0.42 + 0.43 × enclosure) × (1 − smoothstep(1.5, 14, d))`, together `1 − (1 − d)(1 − r)`; `enclosureAt` is the
  covered share of the 3 × 3 tiles round the flash with the walls met by 16 rays at 1 m (tiles only), through
  `smoothstep(0.2, 0.9)`. The whiteout holds `3 s × a²`, then fades at 0.6/s. Bang → `deafened` by
  `1 − smoothstep(2, 16, d)`, half through a wall (at ear level), and `dazed` `(bang − 0.4) / 0.6`. Events per
  soldier: `status` (blinded), `blind`, `status` (deafened), `status` (dazed), after the pop's `flash`. P4 moves the
  numbers (`FLASH`, `BANG`, `ENCLOSE`) into the `flash` payload and the module into `projectiles/`.
- **Hit zones** (the user's ask): `ResistanceProfile.zones` — the soldier's and the dummy's `BODY_ZONES`, three equal
  bands of the width, centre ×1.25, body ×1, graze ×0.75 — picked by `DamageInfo.offset` (a hitscan ray's
  perpendicular offset from the centre as a share of the radius: `rayOffset`); `resist` scales before the kevlar and
  marks the blow's `zone`. Blades and blasts carry no offset. A graze from the Longshot (83) no longer kills outright.
- **For P4**: a payload's blows go through `applyDamage` (type `explosive`, its penetration, `byId` the projectile,
  `fromAbove` for shells and drone bombs); doses through `applyStatus` with `fromX` / `fromY`; tile damage through
  `damageTile` (does nothing until a material has hp). **For P5**: an area applies its status with `applyStatus`
  (its own hold), a gas mask via P3c's `blockedBy` check; statuses deal their damage by themselves in the status phase,
  credited to their dose's `by`; an entity kind with a `status` list gets its statuses ticked. **For P7d**: read
  `statusAmount` / `statusOf` / `statusMod`, listen to `status` / `statusEnd` / `heal` (their audio cues are silent
  placeholders in `cues.ts`); the tinnitus cue now comes from the local player's `deafened` status; `hit.damageType`
  (blood or not: `DAMAGE_TYPES`) and `hit.zone` (the solid hit's marker, number and sound are in). **For P3c**:
  consume = `heal` + `cleanse(tag)`. **For P6b**: death ends the statuses that do not outlast it
  (`endStatusesAtDeath`, in `killSoldier`). **For phase 8**: `light-vehicle` and `tank` profiles; `resist` takes the
  entity's `angle` as the hull's heading. **For breakable walls**: give a material hp; the level textures rebuild round
  a changed tile and the audio's echo rooms follow `GameMap.version`; the radar's plan and the weather's roof caches do
  not yet.

**P3a — Items: definitions and behaviours (F3, sim only)** (items agent, M; parallel with P1)
1. `items/types.ts`; `content/categories.ts`, `ammo.ts`, `items-legacy.ts` (the eight); `WEAPONS` derived from `ITEMS`,
   compared field by field with a frozen copy of today's table.
2. `items/trigger.ts` (`pullTrigger`: today's `stepGun` rules); behaviours `hitscan` (from `firing.ts`), `melee`,
   `throw` (from `grenade-hand.ts`), `zoom`; `stepWeapons` → `stepHands`, dispatching by action kind; spread, recoil
   and reloads take a `HandState` and definitions. No `def.mode` left.
3. `Wielder` and `wielderOf(s)`; behaviours take one; events gain an optional `mountId`.

*Landed* (`f02c0c7`, `9eab695`, `3f05890`, `cbcd5b4`, `20445a5`, `eb256b2`), as planned: the moves first (so the
packages running beside it edit the new files), then P3a.1, P3a.2 in two steps, the `Wielder` with the first of them
(where the hand code first needed "whose hands"), and the events last. The golden master matched at every step. What
the packages after it need to know:

- **Where things are.** `src/sim/items/`: `types.ts` (every shape of §3.5), `behaviours.ts` (`ActionBehaviour`, the
  `BEHAVIOURS` code registry, `behaviourOf`), `trigger.ts` (`pullTrigger`, `TRIGGER_BUFFER`, `botPressOf`), `hands.ts`
  (`stepHands`, `useHeld`), `wielder.ts` (`HandState`, `Hands`, `Wielder`, `wielderOf`, `ownHands`, `mountOf`,
  `MUZZLE_DISTANCE`), one module per behaviour — `hitscan.ts` (from firing.ts), `melee.ts`, `throw.ts` (from
  grenade-hand.ts), `zoom.ts` (with `scopeTo`) —, `targets.ts` (from firing.ts: `targetsFor` and `shotTargets` over
  P1's hash, `listeners`, `standing`; any `{ id, team }` shoots) and `legacy.ts` (checked bridges to today's
  `WeaponId`, `GrenadeKind` and `Slot`: an item that is not one of today's throws, so none reaches events unknown to
  the client; P3b and P4 delete it). The throw spawns P1's projectile entity (`spawnGrenade`) with
  the projectile its action names; item spawns (`placements.ts`) check their gun against `ITEMS`. `src/sim/content/`: `categories.ts` (all eight), `ammo.ts` (the four rounds today's guns load:
  `556`, `12g`, `338`, `9mm`), `items-legacy.ts` (the eight, and `PIN_TIME` / `THROW_TIME` / `REDRAW_TIME`, which
  `grenades.ts` re-exports for the rig), `index.ts` (`CATEGORIES`, `AMMO`, `ITEMS`, `CONTENT_REGISTRIES`,
  `contentHash`). `spread.ts`, `reload.ts` and `switching.ts` stay in `src/sim/` for now (crouch is about to touch
  `spread.ts`); P3b can move them, each in a commit of its own.
- **Where it differs from §3.5.** A shell `ReloadDef`'s `start` and `pump` are optional (SHELL_START and SHELL_PUMP by
  default, as a magazine's `stages` default to MAG_STAGES). Both aimed actions share an `Aimed` part (trigger, spread,
  recoil, `recoilJitter`), so `ProjectileAction` has a `recoilJitter`. `ActionBehaviour` has no `reaches` yet: nothing
  asks before P3c's bot choice (bots keep `BOT.knifeReach`, which is not the knife's reach). `Wielder` also carries
  `soldier`, the soldier using its own hands (null for a mount): the throw reaches the belt through it — the grenades
  carried, the switch when they run out — until P3b's inventory takes that over. The items carry no `bot` hints yet:
  P3c moves `BOT.range / fireRange / burst` onto them in the commit that makes bots read them.
- **What reads what.** The sim reads only definitions: `heldDef(s)` (soldiers.ts) is the definition of what is in
  hand; nothing in the sim reads a fire mode, `scopes` or `WEAPONS`. `WEAPONS` (weapons-data.ts) is today's table
  computed from `ITEMS` for the readers outside the sim (the rig's grips and reloads, the HUD's names and magazines,
  the effects' blood scale), held to a frozen copy field by field (tests/sim-items-legacy.test.ts); P3b and P7a take
  its readers away, then it goes. It still names `"he"` (for the blast's 95 in the table) and derives the hold style
  from the category: the P7a lint should allow it until it goes. `stageDuration` takes a `ReloadDef` (the rig and the
  HUD pass `reloadOf(def)`); `falloffDamage` takes any `{ damage, falloff, falloffStart? }`, `recoilAt` any `{ recoil }`.
- **The hands.** `useHeld` keeps today's button order: an Alt that acts on its press (the zoom) with the item up and
  not reloading → R → Fire's behaviour → Alt's own only while Fire is up and did nothing (the stab). A throw returns
  false (no shot: the recovery runs on, as it did). An item that does not aim recovers only `sinceShot`. Hand-level
  code takes `Hands` (a hand state, `id`, `mountId`); soldier-level code keeps `cancelReload(ctx, s)` and
  `setScope(ctx, s, level)`. `wielderOf` fills one scratch object and only `stepHands` calls it: code that runs inside
  a behaviour for another soldier (a kill → `killSoldier` → `cancelReload`) uses `ownHands(s)`, which allocates.
- **Events.** `mountId?` is appended to shot, bullet, impact, dryfire, reload, melee, scope, pin and throw, present only
  for a mount (`mountOf(w)`): every event today is what it was. `weapon` and `kind` are still today's unions.
- **Test-only items** (`test-…`) work end to end in the sim — a gun, a blade, a magazine with stages of its own
  (tests/sim-items-behaviours.test.ts) — but `WeaponItem.id` is still typed as today's union, so tests cast; P3b's
  `ItemInstance.def` ends that.

**P3b — Items: the inventory (F3)** (items agent, L; after P3a and P1.5)
1. Sim: `ItemInstance`, `Soldier.items / hand / lastHand / picks / busy`, `state.nextItemUid`; categories (0–3 as
   today), switching, the wheel, Q, belts, `give`; pickups carry instances; `activeWeapon` → `heldDef`; fixtures
   (`arm()`), scenario kits and tests in the same commit.
2. Client and UI: the HUD model (category strip, belts), `controls.ts` (`pinOut`), `aim.ts` (`ItemDef.aim`), the rig's
   item in hand, the roster; the ui scenarios' stills unchanged.

*Landed* (`9f0fbde`, `426c893`, `3b71e12` the moves, `fda4765` P3b.1, `7f45a9e` P3b.2), as planned: the three moves
first (`spread.ts`, `reload.ts`, `switching.ts` into `items/`, each a commit of its own), then P3b.1 in one step (the
state's shape, its readers, the fixtures, the scenario kits and the tests together), `give` with it, then P3b.2 (the
HUD's strip and belts; keys 5–7; the roster). The golden master matched byte for byte at every step (the view reads
the hand through `heldDef` / `held` now), and the shot scenarios that show guns, grenades, pickups and the HUD
(`gunplay`, `fx-guns`, `crouch-duel`; `ui-hud`, `ui-respawn`, `ui-layout`, `ui-panel` before and after each step) logged
the same and stayed within their run-to-run noise; the other scenarios whose kits changed ran clean (`soldier-reload`,
`soldier-switch`, `fight`, `sig-burst`, `flash-hud`; `audio` too, but for its tinnitus check, which fails on `main`
before P3b as well). What the packages after it need to know:

- **Where things are.** `src/sim/items/inventory.ts`: `ItemInstance` (`uid`, `def`, `count`, `mag`, `reserve`,
  `ammo`, `mode`, `heat`, `spin`, `on`), `Busy`, `newItem(uids, id)` (fresh: full magazine, its reserve, its first
  ammo), the queries every reader uses — `held(s)`, `heldDef(s)` (HANDS, bare hands with no action and the knife's
  speed, when nothing is in hand), `handCategory`, `itemOf`, `inCategory`, `owns`, `pickOf`, `nextOnBelt`,
  `carried` (a stack with one left, or anything with infinite ammo), `categoryOf` / `categoryIndex` / `categoryAt` /
  `onBelt` —, `stow` / `unstow`, `bestItem`, `lastFallback`, `fillKit`. `items/switching.ts`: `equip`, `switchTo`,
  `cycleCategory` (the wheel), `handleSwitching` (a key; a belt's key again; the wheel; Q), `useUp` (a kind used up in
  hand: the next of it after `redraw`, else the belt's next kind, else what was held before, else the best).
  `sim/pickup.ts`: G (`dropHeld`), E (`pickUp`), `give` and the swap they share (`receive`: onto a belt's stack of
  the same kind up to `stack`, else into the category — a full one lets go of its pick, tossed if `droppable`, gone
  if not). `sim/loadout.ts`: `heldItem` (the gun or blade in hand: a belt's stack is not one), `setScope`,
  `resetLoadout`, and the tests' and debug API's shortcuts `putIn` / `holdNow` / `armWith` (no event, nothing
  drops). `content/kits.ts`: `SANDBOX_KIT` (the primary a soldier asks for or the Carbine, then the sidearm, the knife
  and one of each grenade) and `RACK_DEFAULTS` — data, so no code names an item; P6b's Sandbox mode takes them.
- **The state.** `Soldier.items / hand / lastHand / picks / busy` (P3b's block at the end) replace `slots`,
  `grenades`, `grenadeKind`, `activeSlot`, `lastSlot`; `SimState.nextItemUid` (uids never shift a soldier's or an
  entity's id; the map's racks take the first ones at populate, so a reset repeats them all). `picks` has one entry per
  category (NO_ITEM = -1: none). A belt's kind used up stays at count 0 until the next spawn. A dead soldier whose gun
  flew holds nothing (`hand` NO_ITEM: `heldDef` is HANDS; the HUD shows the last live model, `heldWhileDown`).
  `Slot`, `SLOT` and `SLOT_COUNT` are gone from `sim/types.ts`; `SoldierInit.primary` and `spawnPrimary` are item ids.
- **Where it differs from §3.5.** Q goes to `lastHand` by raising its category's pick (the same item, since a
  category's pick is set whenever something of it is raised; it only differs from today's "last slot" when a belt kind
  left at 0 is the one Q remembers, which counted ammo never leaves in hand). The best thing to hold (G, a belt run
  dry) is the primary, a heavy weapon, the sidearm, the knife (`BEST`); Q's fallback is §3.5's order (`LAST`).
  `give` raises what it gives unless it only topped up a stack (the picker wants the gun in hand; P3c's
  `Command.item` can choose otherwise). Keys 1–4 always show on the HUD's strip, 5–7 only while they hold something.
- **Commands and events.** `Command.slot` is any category index (sanitised to `CATEGORIES`; the worn one and empty
  ones do nothing); keys 5–7 are bound (`slot5`–`slot7`). `switch.slot` widened to a category index. Appended:
  `give` { soldierId, item } (then `drop` and `switch` as they happen), and the sandbox action `Sim.give(id, item)`.
  `pickup` / `drop` / `switch` still carry `WeaponId`s through `weaponId` (legacy.ts shrank to `weaponId`,
  `grenadeItem`, `grenadeKind` and the client's `legacyWeapon` / `heldWeapon` / `heldThrow` / `readyThrow`; `slotOf`
  is gone): P7a widens them when the looks read items by id.
- **Pickups** carry the very instance let go of (`PickupEntity.item: ItemInstance`, its uid kept), a rack or item spawn
  a fresh one (`RackEntity.weapon: ItemId`; item spawns take any droppable item). `createRacks(ctx)`,
  `placeRack(ctx, …)`, `Spawner = (ctx, placement)`.
- **Test items need no casts**: `arm(sim, s, id)` (tests/sim-fixtures.ts, over `armWith`) puts any item — a
  `test-…` one included — in hand; `slotItem`, `handSlot`, `holdSlot`, `raise`, `belt` / `setBelt`, `lastSlot` /
  `setLastSlot`, `emptySlot` read and set the inventory as tests used to poke the old fields. Scenario kits use the
  debug API's `__echo.arm(item, fields?, id?)`, `stow`, `pick`, `held`, `carried(category, id?)`.
- **The client.** The HUD model is `strip` (a key per category: 1–4 always, dimmed when empty) and `belts` (a row of
  chips per belt carried, a chip per kind: `SHORT_NAME` or the item's name, its glyph when the kill feed has one), with
  `throws` / `nextKey` for the hint; names, magazines and reloads come from `ITEMS` and `reloadOf` (the HUD no longer
  reads `WEAPONS`: the rig's grips and reloads and the effects' blood scale are its last readers, P7a's). `aim.ts`
  aims at the floor for items whose `aim` is "floor"; `pinOut` is a throw in hand with the pin out. The rig still keys
  its grips by `WeaponId` (`heldWeapon`; an item it does not know is drawn as empty hands); the roster names item ids.
- **For P3c.** Weight (`load()`) reads `s.items`; `ItemDef.bot` replaces the bots' `BOT` tables in `bots.ts`, whose
  weapon choice (`weaponSlot`) is still today's three categories (`PRIMARY`, `SIDEARM`, `MELEE`) — make it "the best
  usable item for this distance" over `s.items`. `Command.item` should raise through `equip(ctx, s, it, held(s))` (the
  rest follows: Q, the pick, the draw). `busy` is there, null. The throw reaches the soldier (`Wielder.soldier`) only
  to `useUp` its belt; a behaviour that uses a stack up (consume, deploy) can call `useUp` the same way. Refilling
  reserves is `it.reserve = def.ammo.reserve` over `s.items`.
- **For the Phase 3 guns.** In the inventory a gun is one `ItemDef` in its category (a primary's key is 1, a heavy's
  5): it lies on racks and item spawns (`params.item`), drops, swaps and is given (`Sim.give`) with nothing to write
  in the sim, and the HUD shows it by its name. What still stands in the way is the legacy id the events carry:
  `shot`, `bullet`, `reload`, `switch`, `pickup`, `drop` … name it through `weaponId`, which refuses anything but
  today's eight and `test-…` ids (by design: the client could not look it up) — P7a widens those fields to `ItemId`
  as the looks read items by id; then the rig's grips and reload keys (P7a.2), the bots' tables (P3c) and the HUD's
  glyph (drawn only for today's eight until the icons registry lands).

**P3c — Items: extensions (F3)** (items agent, M; after P3b)
1. Weight (`load()`); refilling reserves; `ItemDef.bot` replaces `BOT.range / fireRange / burst`; the bots' weapon
   choice by item hints.
2. `Command.aimZ / item / equip / seat`, sanitising, the `CommandSampler`; hitscan rises toward `aimZ` (default chest:
   level, as today); `BUTTON.Gadget`.
3. New mechanics, each with test-only items: burst, charge, spin, heat, modes and the `toggle` behaviour, regen,
   `consume`, `deploy`, `detonate`.

*Landed* (`1981dc9` weight, `ea315fe` the commands, `3cd271b` the bots' hints and choice, `c7733f6` bursts and
charges, `e6be16c` spin and heat, `dedf3b7` modes, toggles, worn equipment and channels, `d34ebac` regen and
batteries, `1c065a4` consume, `ed697d6` deploy and detonate, `c4dd7b4` the HUD's heat bar, `aa210e1` the bots' weapon
choice into its own module), as planned: the golden master matched byte for byte at every step (the 90 s fight
included: the bots' new choice is the old primary / sidearm / knife rule for today's kit), and `gunplay`, `fx-guns`,
`crouch-duel` and `ui-hud` logged exactly what they did on the main before P3c (`182d00b`), their stills within
run-to-run noise. Every mechanic is proven by a test-only item (`tests/sim-items-*.test.ts`,
`tests/sim-bot-items.test.ts`, `tests/sim-commands.test.ts`); no real item was added. What the items of phases 3–6,
and the packages after it, need to know:

- **Where things are** (`src/sim/items/`): `weight.ts` (`LOAD`, `carriedWeight`, `load`), `trigger.ts` (the burst and
  charge rules; `botPressOf` → `BotPress`, `charged`, `releaseTrigger`, `dropCharge`), `heat.ts` (`heatUp`,
  `coolDown`), `spin.ts` (`spinHeld`, `spinStep`), `carry.ts` (`carryItems`: once a tick after the hands, over
  everything carried), `modes.ts` (`fireOf`, `modeOf`, `tagsOf`), `toggle.ts` (`toggleBehaviour`, `toggleNow`,
  `toggleWorn`, `wornIn`), `passives.ts` (`statusBlocked`, `doseScale`: what `applyStatus` asks), `regen.ts`
  (`regenerate`, `runBattery`, `canSwitchOn`, `BATTERY_ON`), `channel.ts` (`startChannel`, `stepChannel`,
  `cancelChannel`), `consume.ts` (`MENDING`), `deploy.ts` (`deploySpot`, `WALL_Z`), `detonate.ts`; `inventory.ts` adds
  `refillReserves` and `stocked` (a stack to use up) and exports `BEST`. The bots' side is `sim/bot-arms.ts`
  (`hintsOf`, `armoury`, `weaponChoice`, `strikeReach`); the vertical aim `sim/shot-line.ts` (`AimPoint`,
  `MIN_AIM_DIST`, `topOf`); the command's limits `AIM_Z_MAX` (20 m), `AIM_DIST_MAX` (512 m), `SEAT_MAX` (16).
- **Appended.** State: `Soldier.aimZ` (null: none), `burstLeft`, `charge` (both also `HandState`'s),
  `ItemInstance.locked` (overheated), `regen` (the next round's regenerated share), `Busy.item`, `Busy.hold`.
  Types: `BotHints.reach`, `Passive.recharge`, `StatusDef.heal`, `WORN_SLOTS`, `ButtonState.bit`,
  `ActionBehaviour.finish`, `EntityKindDef.deploy` / `detonate` and `DeploySpot`. Content: the five weapons' `bot`
  hints; the `mending` status (a heal over time: its amount is hit points a second). `BUTTON.Gadget` (V, the d-pad's
  right; nothing in the sim reads it yet: the riot shield's bash will). Events: `charge`, `overheat`, `busy`,
  `toggle`, `use`, `deploy`, `detonate` (their cues are silent placeholders in `audio/cues.ts`: the items' looks sound
  them); `entityEnd` gains the reason "replaced" (a deployable past `maxOwned`).
- **Commands.** `aimZ`, `item`, `equip`, `seat` are optional and come out of `sanitizeCommand` with their defaults
  (`aimZ` only when a finite height was given). `Command.item` raises an item as its key would (`holdItem`: carried,
  usable, not worn); the bots choose through it. The sampler carries `Aim.z` as `aimZ` and latches `holdItem`,
  `toggleWorn` and `takeSeat` for one tick; nothing calls them yet — the worn slots' keys come with the gas mask and
  night vision (Phase 6), the loadout wheel and the seats later. `Command.seat` is sanitised and unread.
- **One vertical aim** (`traceShot`): a round flies from the muzzle through its aim point. The command's `aimZ` at
  `aimDist` when given — the line goes on past it to the first solid, the floor (coming down), or the first body whose
  band it crosses inside its circle (the floor to its stance's top), through the side or down through the top; a
  round aimed over a crouched body flies over it. Without one, chest to chest — the same rule with the aim point on
  the first body's chest — gives exactly the old lines. The client sends no `aimZ` for a gun (chest to chest is what
  a gun wants); a drone overhead or a mine on the floor will. `reaches()` (the bots' fire discipline) stays chest to
  chest.
- **The trigger kinds.** `burst`: `burst.count` rounds `60 / burst.rpm` apart per press, the button down or not;
  then the trigger's own cycle (`60 / rpm`); a press during a burst is kept for the next; running dry ends it without
  a click. `charge`: hold for `charge.time`; `"full"` goes off as it fills and, held on, charges the next after the
  cycle (the R8), `"release"` on letting go full; early, lost (`charge` "cancel"). R and a press-Alt wait while a
  burst runs or a charge builds; a switch and death release the trigger. Bots tap bursts, hold a full charge, and
  hold a release charge until `charged`, then let go (`botPress` may answer "charge").
- **Spin and heat.** `SpinDef` spins while its button (`by`: Fire, Alt, either) is held with the item up and the
  hands free, runs down otherwise (in hand or not); `needsSpin` fires only at 1. `HeatDef`: every round heats by
  `perShot`; what is not being fired (not fired this tick, cycle over) cools, in hand or put away; at `lockAt` it
  locks (`overheat`) — no press, no round — until `unlockAt`. With the design's M134 numbers it locks after about
  5 s of fire and frees 2.6 s later. The HUD draws a heat bar under the reload bar for an item that heats
  (`HudModel.heat`, `overheated`, the "Overheated — cooling" hint).
- **Modes and toggles.** `fireOf(def, item)` is the Fire a mode makes (its `fire` fields over the definition's,
  frozen, made once); the hands, the spread's recovery, the crosshair and the bots' trigger read it. A mode's `tags`
  add to the item's (`tagsOf`: "silenced" for the looks). The `toggle` behaviour, on a press: the next mode, or `on`
  (`what: "worn"`: a light on a gun) — at once, or over its `time` as a channel (the USP-S's 1.2 s). Worn equipment
  (the equipment category) is carried, never raised (`give` keeps it off the hand; one item per worn slot, a new one
  takes the old one's place); `Command.equip` toggles the one in a slot over its `worn.toggle` (a channel). While on:
  `passive.immune` lends tags, and a status whose `blockedBy` names one does not take (`statusBlocked`: the gas
  mask); `passive.doses` scales a status's dose (`doseScale`: night vision's `blinded` × 1.6); a battery (its charge
  is the instance's `mag`, seconds of use) drains, switches off flat and recharges off at `passive.recharge`; it
  switches on only with a tenth of it back (`BATTERY_ON`). `passive.block` (the riot shield) and `raisedWith` are data
  only: Phase 4 brings the shield.
- **Channels** (`Soldier.busy`: what started it — the action's kind —, the item, seconds left of how many, the button
  it needs held): the hands do nothing else meanwhile (no round, reload, scope; the item's spin runs down); letting
  go of its button, a switch, G, E, death cancel it (`busy` "cancel"); done (`busy` "done"), the behaviour's `finish`
  does what it does. P7d's channel bar reads `busy.left / busy.total`.
- **Consume**: Fire held for `time`, then `use`, `heal` (at once, or `healOver` s as the `mending` status: whole points
  every half second through `heal()`), the statuses its `cleanse` tags end, `refill` (every carried gun's reserve),
  and `useUp` (infinite ammo never uses one up). **Deploy**: a spot first (the floor where the cursor is, within
  `reach`, open, with a clear floor line and no prop; `reach` ahead; the wall face in front at `WALL_Z` 0.3 m), Fire
  held for `time`, then the entity kind's `deploy` factory makes its record (given the action's `def`: a mine's
  `MineDef`), owned by the soldier and its team; past `maxOwned` the oldest goes. **Detonate**: on a press, every
  entity of the kind the soldier owns goes off through the kind's `detonate`; a detonator stays carried with none of
  its stack left (`carried`), so what is out there can still be set off.
- **Regen**: `AmmoUse.regen` puts whole rounds back while the item is not being fired, up to its magazine, no reserve
  spent (the laser rifle's cell). The HUD shows a magazine with no reload.
- **Weight**: `load(s)` over `s.items` (a stack weighs as many as it holds), exactly 1 within 8 kg; `maxSpeed` is the
  held item's run speed × the load (× ½ walking); the statuses' speed and the stance come after. The spread's moving
  penalty stays relative to the item's own run speed (a heavy load slows, it does not shake). `refillReserves(s)`
  tops every carried gun's reserve up to a fresh one's (never lowering one).
- **The bots.** `ItemDef.bot` (range, fireRange, burst, role; a blade's `reach`): today's five carry the old tables'
  numbers. The choice (`weaponChoice`): its fighting items (hints with role "fight") in the inventory's BEST order,
  the first gun with rounds that reaches the distance — one better than the gun in hand only within `BOT.swapBack` —,
  else the last of them, else its blade. An item without hints is never chosen (and, held, fires one round a burst
  from any range). A new gun wants its `bot` hints.
- **Where it differs from §3.5.** `ConsumeAction.cleanse` is cleansing tags (P2's `cleansedBy`), not status ids;
  `Passive.immune` lends tags a status's `blockedBy` names, not status ids. `BotHints` gained `reach`, and `botPress`
  a third answer ("charge"); behaviours have no `reaches(action, dist)`: the hints decide. `ToggleAction.what: "worn"`
  flips the `on` of the item the action is on; worn equipment has no action — `Command.equip` runs its toggle. The
  channel's `Busy` gained `item` and `hold`; toggles are channels too. Heat cools only while the item is not being
  fired (else the design's M134 would never lock). A battery's charge lives in `mag`, and recharges only with
  `passive.recharge`. The Gadget button is bound but unread, `Command.seat` sanitised but unread.
- **For the items of phases 3–6**, each is a definition (and a look, and — for the deployables — an entity kind):
  the Glock-18 and the FAMAS are `modes` whose `fire.trigger` is `burst`, with `alt: { kind: "toggle", what: "mode",
  time: 0 }`; the USP-S and the M4A1-S are modes of `damage` / `spread` / `tags: ["silenced"]` toggled over 1.2 s; the
  R8 is `press: "charge"` (0.4 s, `"full"`); the CZ75-Auto `hold`; the M134 `spin` (`by: "either"`), `needsSpin`,
  `heat` and its 18 kg (and `bot` hints); the laser rifle's cell `ammo.regen` with `heat` (its `beam` is Phase 4's);
  the bandage and the medkit `consume`; the ammo box `deploy`s a `supply` kind (its factory and an E interaction,
  Phase 6); mines, tripwires and a placed satchel `deploy` their kinds (Phase 5: each kind's `deploy` factory, its
  trigger; the satchel's `detonate` sets off its payload, P4); the gas mask and night vision are worn equipment with
  `immune` / `doses` / `battery` (bind their keys to the sampler's `toggleWorn`). Not done: the Negev's tightening
  spread (one optional `SpreadDef` field), the riot shield's block and bash (Phase 4), the HUD's fire-mode label and
  channel bar (P7d), and bots using anything but guns and blades (Phase 9).

**P4 — Projectiles (F4)** (M; after P1.4, P2.1, P3a.2)
1. `PROJECTILES`, `MOTIONS`, `PAYLOADS`; `he`, `flash`, `smoke` definitions with today's constants; `explodeHe` /
   `popFlash` / `popSmoke` become the payloads `blast` / `flash` / `area`; `FUSE` from the definitions; the bounce
   motion is today's code.
2. Motions `ballistic` and `rocket`, arming, impact triggers, swept bodies through the hash, `launch` and `incoming`
   events, `predictArc` for any bounce projectile and the solved pitches; unit tests with test definitions.

*Landed* (`e6d68de` the moves, `0682d53` P4.1, `a00f3cb` P4.2, `e8adc15` the plain look and `proj-test`), as planned:
the moves first, in a commit of their own; the golden master matched byte for byte at every step; `fx-he`,
`fx-flash`, `fx-smoke`, `fb-throw` and `sig-bank` logged exactly what they logged on the main before P4 (`378e111`) —
but for `sig-bank`'s real-time clip, whose frame count is the wall clock's — and their stills differ from it only as
that main's differ from themselves run to run. Every new mechanic is proven by
test-only definitions (`tests/projectile-fixtures.ts`: a rocket, a 40 mm round, a mortar shell, a slug, a skipping
round, a proximity round and a bottle; three launchers) in `tests/sim-projectiles`, `-projectile-sweep`,
`-projectile-motions` and `-projectile-launch`; no real weapon was added. What P5 and the weapons of Phase 5 need to
know:

- **Where things are.** `src/sim/projectiles/`: `types.ts` (`ProjectileDef`, `BounceDef`, `ThrustDef`, `ArmDef`,
  `SkipDef`, `TriggerKind`, the payload shapes, `BangDef`), `projectile.ts` (the kind: `ProjectileEntity`,
  `spawnProjectile`, `goOff`, `predictStrike`, `DUD_LINGER`), `motions.ts` (`MOTIONS`, `Motion`, `Strike`, `motionOf`,
  `pushable`), `motion-bounce.ts` (today's physics: `stepGrenadeBody`, `predictArc`, `BounceBody`, `bounceOf`,
  `DUD_BOUNCE`), `flight.ts` (swept flight: `integrateBallistic`, `sweptTick`, `predictFlight`, `armedBy`),
  `motion-swept.ts` (strike, skip or dud; `STRIKE_GAP`), `motion-rocket.ts` (`integrateRocket`, `thrustShare`,
  `wobblePhase`), `sweep.ts` (`sweepWorld`), `posts.ts`, `launch.ts` (`launchProjectile`, `solvePitch`, `reachAt`,
  `launchPitch`, `aimedLaunch`, `predictLaunch`, `PITCH`), `throw.ts` (the throw, `throwArc`), `payloads.ts`
  (`PAYLOADS`, `setOff`, `PayloadSource`), `blast.ts` (`blast`, `blastDamageAt`), `blast-push.ts`, `flash.ts`,
  `bang.ts`. `src/sim/world/bodies.ts` (`segmentEnters`, `bodiesAlong` — §3.3's "bodies"), `src/sim/items/projectile.ts`
  (the behaviour), `src/sim/smoke-clouds.ts` (the clouds' life, split from `blast.ts`), content `projectiles.ts`
  (`GRENADE_BOUNCE`, `HE_BLAST`, `FLASHBANG_POP`, the three definitions; `PROJECTILES` last in `CONTENT_REGISTRIES`).
  Client: `client/systems/projectiles.ts` (a rocket's flame, light and smoke, a glint; `__echo.ext.projectiles`:
  `define` a test definition from plain JSON, `launch`, `flying`) — P7c, landing beside it, draws the body
  (`client/renderers/shell.ts`) —; `tools/scenarios/projectiles.ts` (`proj-test`).
- **Where it differs from §3.6.** The flashbang payload's kind is `flashbang` (the lint: "flash" is an item's id).
  `ProjectileDef` gained `skip` and `proximity`; `trigger: "command"` is data only (a detonated satchel is P3c's
  `detonate` → the kind's `detonate` → `goOff` / `setOff`). `PayloadDef` is blast, flashbang, area and none — `portal`
  and `spawn` come with their first users; `BlastPayload` has `bang?` (its deafening) and `tiles` (the share of its
  damage the wall tiles it reaches take, through `damageTile`; 0 for today's HE), not yet `doses` or `leaves`.
  `ProjectileEntity` appends `age`, `dudAt` (the age it went dud; -1: none) and `strike` (the predicted age of its
  strike, until it announces it; -1: none); `travelled` counts and `armed` follows `arm` (no `arm`: armed from launch;
  a dud never arms). Motions carry `integrate` (what a launch's pitch is solved with) and `pushable` (blasts shove
  only a bounce body: grenades, duds). The throw's functions take the thrown projectile's definition (its fuse and
  bounce numbers), not a fuse; `FUSE`, `GRENADE`, `HE`, `FLASH`, `BANG`, `ENCLOSE`, `explodeHe`, `spawnGrenade` and
  `grenadeOf` are gone. A blast's blows keep `fromAbove: false`: no profile has facing armour yet; with the vehicles, a
  shell's top attack is a blast whose centre is over the body's top.
- **The tick** (per projectile, id order): it ages; its fuse burns (-1: none); its motion flies it unless it rests (a
  dud: the bounce motion); it arms; `incoming` once, `def.incoming` s before its predicted strike (predicted again
  then, the map alone: where and in how long); it goes off when its fuse ran out, it rests (`rest-or-fuse`), it struck
  something armed (`impact`: the motion says so through the `Strike`), or a body comes within `proximity` once armed (a
  living soldier but its launcher, or a body entity, within its height band). A dud goes off only by its fuse, and is
  gone ("expired") `DUD_LINGER` (10) s after it went dud once it rests.
- **Swept flight** (ballistic, rocket): each tick the motion's `integrate` (ballistic: gravity and linear drag, solved
  exactly; rocket: the motor's push along the heading up to `top` for `burn` s, turned by a `wobble` in the id's phase,
  then ballistic), the straight path swept against the world (`sweepWorld`: a wall's face where it enters a tile below
  its top, the map's edge at any height, the ground coming down — a solid's top, the floor —, a covered roof from above
  and its ceiling from below — over an arcade it flies on —, stems at any height, low props' sides and tops) and, with
  `hitsBodies`, the bodies in the way (`bodiesAlong`: soldiers from the floor to their stance's top, entities' `body()`
  shapes, padded by its radius; a body it starts inside of — its launcher's — is not struck). A strike shallower than
  `skip.angle` skips off keeping `keep` of its speed, while `skip.count` lasts (a `bounce`). Any other strike ends its
  flight: armed with an `impact` trigger, it goes off `STRIKE_GAP` (2 cm) off the surface; otherwise it is a dud — the
  bounce motion takes it for the rest of the tick from just short of the surface (with `bounce` numbers or
  `DUD_BOUNCE`); one that hit a body drops at its feet. Tested: a slug at 150 m/s never passes a one-tile wall (41
  angles at three heights); rockets at full speed go off at its face.
- **Launching.** `launchProjectile(ctx, launch)` spawns and announces (`launch`: soldierId, projectileId, def, item,
  where, how fast, `mountId?`). The `projectile` behaviour: `pullTrigger` (every trigger kind), the `shot` (weapon: the
  item), then the loaded ammunition's `projectile` (else the action's) from the muzzle (pulled in by a wall), along the
  aim through the cone and recoil (`shotDirections` takes any `Aimed`), at the action's `speed` and `pitch`: level
  (rising or falling toward `Command.aimZ` when given), or `solve-low` / `solve-high` (`solvePitch`: the pitch at
  which its own flight over flat ground comes down through the ground's height under the aim point; beyond its reach,
  its farthest arc; the high arc has a least range — its steepest arc, `PITCH.max` 88°, comes down past nearer
  points). `predictLaunch(map, def, aimedLaunch(…))` is the arc to draw while a launcher is aimed (a rocket's wobble
  aside). Bots press a launcher's trigger as its kind says; no launcher has `bot` hints yet.
- **`incoming`** (projectileId, def, item, ownerId, x, y, z, eta): only the swept motions predict a strike (`predict`);
  the bounce motion does not yet (a drone's bomb will want it: a `predict` over `predictArc`). Its cue, like
  `launch`'s, is silent (`audio/cues.ts`): the mortar's whistle and the rocket's motor are the launchers' looks.
- **For P5 (areas).** The `area` payload starts an area by id through a stopgap table (`AREA_STARTS` in `payloads.ts`:
  `smoke` → `popSmoke`, `sim/smoke-clouds.ts` — the clouds' life split out of `blast.ts` for you to take over); make
  it the area kind's spawn from `AREAS`, keeping the `smoke` event and its `item`. A handler gets a `PayloadSource`
  (id, owner, team, item, x, y, z). `BlastPayload.leaves` (burning ground) and `doses` are yours to add with their
  areas and statuses; `carve` calls `carveBlast` with the blast's radius; the flashbang payload's light still reads
  `state.smokes` through `lineOfSight`.
- **For the weapons of Phase 5** — each a definition and a look: the RPG, a `heavy` item with `fire: { kind:
  "projectile", pitch: "level", … }` and a `rocket` definition (`thrust`, an `arm` distance, an `impact` trigger,
  `hitsBodies`, a self-destruct `fuse`, a `blast` of high penetration); its backblast (`ProjectileAction.backblast`)
  is still data only — a cone of damage behind the muzzle in `fireProjectile`. The grenade launcher: `solve-low`, a
  `ballistic` 40 mm with an `arm` of 10–15 m and `bounce` numbers for its duds; other rounds are ammunition naming
  other projectiles. The Molotov: a throw of a `bounce` definition with an `impact` trigger (it breaks at its first
  contact) and an `area` payload `fire` (P5) — its throw is solved, and its arc drawn, to that contact (`throwArc`,
  `predictArc(…, untilContact)`: `ArcPrediction.struck`), on the cursor on open ground. Gas
  and flares: `bounce`, a fuse, an `area`. The mortar (Phase 7): `solve-high`, a `ballistic` shell with `incoming`.
  Mines and satchels are entities of their own kinds that go off through `setOff(ctx, source, payload)`. What has no
  look is drawn as a plain shell with its motor's flame and smoke until its look comes.
  *Landed (Phase 5, the launchers: the RPG-7 and the M32, `content/arsenal/launchers.ts`)*, with what the next
  launchers can build on: the backblast is real (`sim/items/backblast.ts` `fireBackblast` after the launch: a cone
  that hurts, shoves and deafens, a wall behind throwing it back; `BackblastDef` gained `back`, `push`, `reflect`,
  `deafen`; the `backblast` event); `ThrustDef.lift` (the share of gravity a rocket's fins hold it up against in
  flight; its dud falls whole); `explode.def` and `PayloadSource.def` (what went off: its look sizes the blast);
  `BotHints.minRange` and `splash` (sim/bot-launchers.ts); a press trigger's press now fires as it cuts a shell
  reload short. Presentation: `PROJECTILE_LOOKS` (by projectile id: model — a folded one first —, scale, spin, a
  motor's flame, light and smoke trail, a wake, a `BlastLook`), drawn along the flight by `renderers/flying.ts`; the
  `projectile` fire style and `ItemLook.launcher` (the launch's flash, kick, smoke and the backblast's cloud:
  `effects-launchers.ts`); `ItemLook.showsLoad` (a launcher's round shown only while loaded, held and lying:
  `RigInput.empty`, `drawLying`'s `anim2`); the `muzzle` reload style (`rig/reload-muzzle.ts`); `SoundLook.launch`
  "rocket" / "thump" and `load` (`audio/synth-launchers.ts`), and a rocket passing the listener (`audio/flyby.ts`);
  `WeaponGeometry.tip` (a launcher's warhead past its muzzle, for the soldier's quad and shadow).

**P5 — Areas (F5)** (M; after P1, P2.3, P4.1)
1. `AREAS`; smoke clouds → `area` entities (`SmokeCloud`'s names kept); `state.smokes` → `world.sightBlockers()` in
   line of sight, the FrameBuilder, the effects and the ui; tests add clouds with `addCloud(sim, …)`; the GPU fog vs
   sim scenarios (`fight`, `occlusion`) unchanged.
2. `fire`, `fire-patch`, `gas`, `flare`, `zone`; applying statuses, smothering, `areaEnd`; unit tests.

*Landed* (`78af556` the area kind and smoke on it, `c656a8a` the flood and sight in it, `39729ea` the blasts' reach,
`c0af3a3` the golden master's one re-record, `3acde69` the walls on the screen, `b9fb137` fire, gas, flares and zones,
`c32f3e6` their looks), as planned, with the playtest round's two wall bugs (ROADMAP Phase 0b) folded in: smoke and
explosions stay out of walls. The golden master matched byte for byte at every step but one, re-recorded in its own
commit: `grenade-yard`'s last HE, west of the 2.2 m wall at x 55, no longer carves the two clouds east of it (their
two `smokeCarve` lines are the only ones that went). What the packages after it need to know:

- **Where things are.** `src/sim/areas/`: `types.ts` (`AreaDef` and its parts — `AreaDrift`, `AreaSight`, `AreaCarve`
  / `CarveKind`, `AreaApply`, `AreaSmother`, `AreaSpread`, `AreaDamp` —, `AreaEntity`), `area.ts` (the `area` kind,
  `AREA`, phase 60: `areaDef`, `areaExtent`, `spawnArea` — a sandbox's: no events —, `startArea(ctx, id, at)` — play's:
  the `area` event, and `smoke` for a sight blocker —, `endArea(ctx, a, reason)`), `flood.ts` (`Flood`, `floodFrom`,
  `floodReach`, `floodHas`, `floodsPoint`, `floodGaps`), `apply.ts` (`doseArea`, `smotherArea`, `inArea`,
  `soldiersIn`, `wetness`, `discCover`), `drift.ts` (`areaDrift`, `driftArea`). Content: `content/areas.ts`
  (`SMOKE_AREA`, `FIRE_AREA`, `FIRE_PATCH_AREA`, `GAS_AREA`, `FLARE_AREA`, `ZONE_AREA`; `AREAS`, in
  `CONTENT_REGISTRIES`). `sim/smoke-clouds.ts` and `sim/smoke.ts` keep the old names, read from `SMOKE_AREA`
  (`smokeExtent` is `extentAt` with the cloud's definition). `sim/projectiles/blast-reach.ts` (`blastReaches`,
  `blastReachAlong`, `BLAST_WRAP`). `World.sightBlockers()` lists the entities whose kind `blocksSight`, in id order;
  `state.smokes` is gone. Events appended: `area` (areaId, def, item, sourceId, owner, where, radius, duration) and
  `areaEnd` (areaId, def, reason — "expired", "evicted", "smothered", "removed" —, where); `smoke` and `smokeEnd` stay
  for sight blockers. `SimRules` appended: `rain` and `wet` (the client's weather pushes them: `client/weather.ts`
  `WeatherRules`) and `dark` (the hour: `client/game.ts` `rulesFrom`). The client: `client/systems/areas.ts` (the
  `areas` system, in the effects list after the projectiles; `__echo.ext.areas`: `add`, `start`, `clear`, `list`,
  `get`, `blast`, `stats`) and its styles `area-fire.ts`, `area-gas.ts`, `area-flare.ts`, `area-plume.ts`, sharing
  `area-env.ts`; the looks, `client/looks/area-looks.ts` (`AREA_LOOKS` by definition id — `cloud`, `fire`, `gas`,
  `flare`, `none` — with `FireLook`, `GasLook`, `FlareLook`, `PlumeLook`); the smoke clouds' drawing,
  `systems/effects-clouds.ts` (out of `effects-blasts.ts`). Scenarios `areas`, `areas-look`, `areas-walls`,
  `areas-perf` (`tools/scenarios/areas.ts`).
- **Where it differs from §3.7.** Every area fills the tiles it can **flood** from its centre (`AreaEntity.flood`,
  plain data: a window and a row of tile bits per row; `SmokeCloud.flood?`): Dial's algorithm on octile steps (5 and
  7), no corner cutting, out to `floodReach(radius)` — the radius × 1.08 + 0.75 m, in quarter metres; a cloud
  (`pool: false`) over open floor and low cover, a pool (`pool: true`) over floor at its own level; never through or
  over a wall or a tall block. It is made as the area starts and again when its centre crosses into another tile, its
  reach grows or the map changes. The area is its disc within its flood, so `apply.walls` went: the flood is the
  walls. Sight follows it (the dense spans leave out a ray's stretches outside it, `floodGaps`): the bots, team sight,
  the flashbang and the fog of war agree that a cloud against a wall hides nothing past it; a cloud made by hand
  without a flood is its whole disc. `AreaApply` gained `every` (s between doses), `hold`, `who` (`all`: friendly
  fire decides, as for a blast — the owner always, friends only with it on —; `hostile`), `reach` (a light: the bodies
  within it that a line from the area reaches, the flare's) and `dark` (only this dark, the rules' `dark`); a dose is
  `dose` × strength × density, credited to the owner. The smotherer must reach the fire's heart (flood its centre's
  tile); strength falls at `rate` × the share of the fire's disc it covers × its density (`discCover`), and at 0 the
  fire ends "smothered". New: `pool`, `AreaSpread` (a pool creeps on flammable floor, by surface) and `AreaDamp` (rain
  in the open and a wet ground age it faster and lower it; a roof keeps the rain off). Gas is **not carved** and
  hides nothing: a bullet's wake does not clear a heavy gas, and a tunnel through what hides nothing would show
  nothing ("thins sight a little" is left for later: a `sight` with a low `blocks`). `burning` stacks by the larger
  dose, to 3: a pool's 2.5 and a patch's 1.5 do not add. A zone does nothing itself: a mode asks `soldiersIn` or
  `inArea`.
- **Walls** (the playtest round, ROADMAP Phase 0b). Smoke: the flood, in the frame too — `SmokeView.flood`, the
  uniform block's `uSmokeFloodA` (each cloud's window) and `uSmokeFloodB` (its rows, 16-bit rows as floats,
  `FLOOD_MAX_SIDE`), read by the veil, the smoke's density and glow, the light rows and the eye's row
  (`glsl/smoke-flood.ts`; the CPU twin `client/smoke-flood.ts`: `floodSoft`, `FLOOD_EDGE` — a soft cut, whole 0.3 m
  before a wall's face, nothing at it); a cloud's puffs are cut where none of its clouds floods, drawn back in clear of
  the soft cut, and a puff corner inside or past a wall is lit at the puff's heart. Explosions: one reach rule,
  `blastReaches` — an open line from where it went off, or from one of eight points 0.4 m round it that the centre
  reaches (a little wrap round a doorway's edge) —, for the blow, the pushes on bodies, weapons and grenades, and the
  hole blown in smoke (only in a cloud it went off in or whose heart it reaches); mines, rockets and shells inherit it
  with the blast payload. A low block still shields what lies low behind it from a floor blast (PLAN §4), and the
  deafening's halving behind a wall is as it was. On the screen, a blast's fire, smoke and dust start on its side of a
  wall (`blastReachAlong`), and every soft quad — puffs, blast smoke, fire, glows, flames, gas, a pool's flames — is
  cut where a wall stands between it and its centre (`glsl/wall-cut.ts`: `wallCutNear` per vertex from the
  wall-distance texture, `wallBetween` per fragment), the scorch too (`glsl/decals.ts`); the lights were shadowed
  already. Checked in `areas-walls` on Dust Valley's walled lanes, golden hour and night: the GPU's eye row against
  the sim's sight from the lane and from past the wall (0 and 7 of ~4 900 points differ), the smoke rows against the
  CPU's (0 of 6 144 texels), an HE against the wall (no particle past it).
- **The looks** (`AREA_LOOKS`, drawn each frame by the `areas` system from the sim's area and clock; it keeps only
  spawn accumulators, the scorch's mark and the haze view, dropped at `areaEnd` and on a restart). *Fire*: its fuel
  burning on the ground (lit kind `Fuel`, 15) and its flames in three slices over it (lit kind `Flames`, 14,
  `glsl/particle-fire.ts`: one turbulent field in world space rising through the slices and thinning as it rises, so
  a layer's few quads make one sheet and, drawn at their heights, the slices part toward the view's edge as a wall's
  top does; a patch's flames finer, by its quads' size), its smoke rising and drifting over them
  (`area-plume.ts`: puffs placed from the clock, stopping short of a wall), embers, a heat haze, one flickering
  shadowed light and a scorch; smothered or damped, lower and dimmer. *Gas*: a low yellow-green haze of wisps (lit
  kind `Gas`, 13, lit as smoke) swirling on the wind inside its flood, tendrils peeling off downwind. *Flare*: a red
  core (lit kind `Core`, 16: its own colour, sputtering, a white-hot heart) in a red halo, sparks, red smoke, a bright
  red shadowed light. Smoke keeps its look (the effects); a zone has none. They are a client system rather than an
  `area` entity renderer (P7c's hook): they emit per-frame particles, lights, haze and decals that the fog of war
  never hides, and the smoke clouds stay with the effects, their stills and GPU checks as they were — moving both
  onto an `area` renderer is a mechanical step for later. Cost (`areas-perf`, 1080p, night, each against the same
  view without it, medians of five rounds): a Molotov's pool +0.20 ms (the lit pass +0.15), three patches +0.10, gas
  +0.09, a flare +0.08 (a smoke cloud, for comparison, +0.49).
- **Recipes** — each a definition and a look, no code in the areas:
  - *Molotov*: a throwable whose projectile is a `bounce` definition with an `impact` trigger (it breaks at its first
    contact) and the payload `{ kind: "area", area: "fire" }` (a test bottle does it: `tests/sim-areas-apply.test.ts`);
    its throw solved to that contact (`throwArc`, `predictArc(…, untilContact)`); a bottle model for its `ItemLook`.
  - *Gas grenade*: `bounce`, `rest-or-fuse` or a fuse, the payload `area: "gas"`; the gas mask (the `gassed`
    status's `blockedBy`, worn with `Command.equip`) is its answer.
  - *Flamethrower*: a `stream` action (`StreamAction`, data only today: range, cone, rays, damage, pulse, status,
    `patch: "fire-patch"`, use per second) whose behaviour, still to write, casts its rays each pulse, doses what they
    meet and starts a `fire-patch` where a ray lands (`startArea(ctx, action.patch, …)`), not within a patch's radius
    of another of its own.
  - *Flare*: `bounce`, a short fuse or `rest-or-fuse`, the payload `area: "flare"`: a light for 30 s that, by night,
    marks its thrower's enemies in its reach and line as `spotted`.
  - *Zones*: a mode starts `zone` areas (`startArea`, or `spawnArea` with its radius), asks `soldiersIn` each tick and
    ends them with `endArea(ctx, a, "removed")`.
  - *Burning ground from a blast* (a barrel, a wreck): `BlastPayload.leaves`, an area started where it went off, is the
    one line to add when the first needs it.

**P6a — Teams (F6)** (teams agent, M; parallel with P1)
1. Sim: `TeamId = number`, `TEAMS` (raiders, task force), `state.teams`, `state.relations`, `relation / friendly /
   hostile`; every `a.team === b.team` goes (firing, blast, bot senses, scoring, `sim.ts`); `placementTeam` takes any
   index; skins per team.
2. Client: `TEAM_LOOKS`; the soldier shader takes a palette row (after the skins round lands); kill feed, scoreboard,
   radar, tags, the panel's bots per team and the effects' fog rule read looks and relations. Stills unchanged.

*Landed* (`72b55c8` the sim, `033eacc` the client, `f49895d` the palette rows, `fb8ef11` the N-team tests, `a630f7a`
the scoreboard's totals kept, `2f86f0a` the scenarios, `6582862` the docs), as planned: the golden master matched byte for byte at every step, and the stills of
`ui-hud`, `ui-fight`, `ui-score`, `ui-tags`, `ui-layout`, `ui-panel`, `radar-spotting`, `soldier-teams` and
`skins-look` stayed within their run-to-run noise (two baseline runs on `d363618` measured it). Three teams and a
free-for-all are proven with a test-only third team — in the sim (`tests/sim-teams*.test.ts`), through the real Game
(`tests/teams-looks.test.ts`) and in the `teams-three` / `teams-ffa` scenarios — without touching the default two-team
sandbox. What P6b and the packages after it need to know:

- **Where things are.** `src/sim/teams/`: `types.ts` (`TeamDef`, `REL`, `Relation`, `Side`: `{ id, team }` — a
  soldier is one; an entity's side is its owner and team), `teams.ts` (the rules: `teamRelation`, `relation`,
  `friendly`, `hostile`, `sharesSight`; the setups: `versus(n)`, `freeForAll(n)`, `teamStates(defs)`,
  `checkRelations`; the queries: `isTeam`, `teamDef`, `skinsOf`, `spawnGroupOf`, `teamOfGroup`, `score`).
  `content/teams.ts`: `TEAM_DEFS` (raiders, taskforce), `SANDBOX_TEAMS`, `TEST_TEAM_DEFS` (`test-militia`, the
  proofs' third team: a `test-` id, so outside the content hash; registered at boot because the GPU scenario draws
  it); `TEAMS` is appended to `CONTENT_REGISTRIES`. The state: `SimState.teams` (`TeamState`: `def`, `spawns`,
  `score`) and `relations` (n × n, row a toward column b), `TeamSetup`, `sandboxTeams()`, `createState(seed, rules,
  teams)`. `SimOptions.teams` (definition ids) and `relations`; `Sim.addSoldier` throws for a team not in play; a reset
  keeps the teams and relations and zeroes the scores. The client: `client/looks/team-looks.ts` (`TEAM_LOOKS`,
  `teamLook`, `teamCss`, `skinOf`, `skinIndex`, `kitChoices`, `pickedSkin`, `paletteRows`, `paletteBase`,
  `paletteRow`); the kits stay in `client/rig/skins.ts` (`RAIDERS`, `TASK_FORCE`, `MILITIA` and the team colours they
  are made with).
- **Where it differs from §3.9.** The rules take the state (`TeamsView`: `teams` + `relations`), not the context: the
  client asks them too (`friendly(ctx.sim.state, me, s)`). A side with id < 0 (nobody) is never `Self`. A relation is
  asked from the asking side (the matrix may be asymmetric): the bot toward what it sees or hears, the killer toward
  the victim, the shooter toward the target. `TeamDef` has no `actor` yet (P6b's `ACTORS` adds it) and has `spawns`:
  the map's spawn group its markers carry, which `TeamState.spawns` copies (a mode may map another), so the task force
  spawns at `B` whatever its index. `TeamDef.roster` took the kit's `BOT_PRIMARIES` and the Game's bot names.
  `SKINS_PER_TEAM` became each team's `skins` (`validSkin(skin, count)`, `botSkin(…, count)`; `createSoldier` keeps
  any whole skin, the sim holds it to its team's). `placementTeam` returns any whole number: a placement's `team` is
  a spawn group, and `teamOfGroup` finds the team in play that uses it (the radar colours spawns and placements so).
  `TeamState.score` counts the sandbox's kills of enemies for the killer's team (those who left included); the
  scoreboard still totals its rows' kills (the still unchanged), so a mode HUD is the first reader of the score.
  `TEAM_LOOKS` has no name (the definition's `name` is shown) and has `ring`, `sleeve` and `pick` (the settings field
  that remembers its kit: `skinRaiders` / `skinTaskForce`; a team without one wears its classic look and has no row in
  Settings › Kit). The shader's palette row is `uP[0].z` as planned; `uP[2].z` (the skin) is free, and the shadow's
  ring paint came out of GLSL into `uP[2]`.
- **The rules as data give.** Two teams each allied with itself and hostile to the other (`versus(2)`) are today's
  rules exactly. A team hostile to itself is a free-for-all: its members are each other's enemies (rounds hit them
  without friendly fire, bots fight them, kills score), and it shares no sight — no team sight records, the radar
  shows what the player sees (`?teams=raiders&ffa&bots=3` plays one). Allies across teams pass each other's rounds, never
  fight, score nothing on each other, but keep their own sight (`sharesSight` is a team's own). Neutral (a hostage
  team to come): struck by rounds (friendly fire spares only friends), never fought or heard by bots, its death
  scores nothing, never recorded by team sight. The friendly-fire rule means "friendly blows hurt": allies and
  teammates with it on; the thrower is hurt by his own HE either way; a round never meets its shooter.
- **The client.** Nothing compares teams (`tests/teams-lint.test.ts` holds `src/` to it): the fog of war on bodies,
  corpses and every effect (`FxEnv.hidden(side)`, `sideOf`, `ownerOf`: a friend's is never hidden, the player's own
  included), name tags and the smoke veil (`tagVeil(clouds, friend, …)`), and the radar's friends (`ContactInput
  .friendly`) ask `friendly`. Colours come from the looks: the kill feed (`render(feed, colorOf)`), the respawn
  prompt (`Killer.color`), the tags, the radar (`RadarColors`: a team's, a spawn group's), the scoreboard (a section
  per team in play, `--team-count` columns), the debug hitboxes, the panel (a bots row per team in play) and the Kit
  picker (a row per look with a `pick`). The Game plays `GameOptions.teams` / `freeForAll` (`?teams=`, `?ffa`), the
  player on team 0; `BotRoster` is a count per team (`?bots=2v3v3`), the other teams' bots joining first each round.
- **For P6b.** A mode's `teams` and `relations(a, b)` become the `SimOptions` the Sandbox passes today: build the state
  with `teamStates(mode.teams)` and a matrix checked by `checkRelations` (the Sim's `teamSetup` is the place to move).
  Scoring is `death.ts`'s two lines (`kills`, `score(st, killer.team)`), the Sandbox's `onKill`; spawning is
  `respawn.ts`'s `teamSpawns` / `spawnSpot` over `TeamState.spawns`, the Sandbox's `spawnAt`. A deathmatch is one team
  (an "everyone" definition and look to add) with `freeForAll(1)`; its HUD may colour per player, since every
  view colours by team. Hostages: a team neutral both ways (`REL.Neutral`) with its own actor. Changing relations
  mid-game is safe: team sight drops records of sides no longer enemies. The bots' names and guns are the teams'
  rosters (the panel, `?bots`); a mode's loadouts are its own.

**P6b — Game modes (F6)** (M; after P3b, P6a)
1. `GameModeDef`, `MODES`, `ACTORS` (`soldier`, with the crouch round's heights), `Soldier.actor`, `state.mode`;
   Sandbox is today's loadout, spawning, respawn and scoring moved out of `loadout.ts`, `respawn.ts` and `death.ts`;
   `new Sim(map, { mode })`, Sandbox by default.

*Landed* (`c2961f0` the interface, the Sandbox and the actors, `5146727` Team Deathmatch and Deathmatch, `8f9abd4`
the mode HUD, the URL options and the panel's Mode group; with the playtest round's assists, `587abfa` the sim and
`d56191c` the scoreboard and the kill feed), as planned: the golden master matched byte for byte at every step (the
Sandbox is today's rules to the bit; the assists' ledger draws no dice and their event fields are outside the logs),
and the sandbox's overlay is as it was but for the scoreboard's A column and foot line (assists). Two real modes, not
the default, prove the interface — Team Deathmatch and Deathmatch, from the "later" list — with unit tests (the
lifecycle, scoring, the limits, a draw, the freeze, the next match, determinism with bots through an end) and the
`modes-tdm` / `modes-dm` / `assists` shot scenarios (`tools/scenarios/modes.ts`, Dust Yard, real GPU, bots fighting):
TDM's bar at 2 – 1 and 3:52, Tab with K · A · D and the goal, the end at 6 – 4 ("Raiders win", the podium, nobody
moving for a second), the next match at 0 – 0 and 4:00, the last 20 s in red, a match the clock ended ("Task Force
win", 2 – 3); DM's "You 5th" beside the leader and the top three, one Tab section, "Cobra wins" at 5 with the
podium; the feed's "Player + Hawk [carbine] Viper" and "Hawk + [flash] Player [carbine] Cobra". What the packages
after it need to know:

- **Where things are.** `src/sim/teams/`: `modes.ts` (`GameModeDef`, `ModeState` — plain JSON —, `ModeOptions`,
  `ModeInPlay`; the registry `modes()` — MODES, filled on first use, as `entityKinds()` is, since the modes' modules
  lead back through the sim — `modeById`, `modeOf`, `addTestMode` for `test-` modes; what the sim asks: `loadoutFor`,
  `spawnFor`, `respawnDelayOf` (the HUD's respawn prompt asks it too), `isFrozen`, `stepMode`; `relationsOf`),
  `mode-sandbox.ts` (`SANDBOX`, and the pieces other modes share: `scoreEnemyKill`, `rulesDelay`, `flingGun`),
  `match.ts` (the matches of the modes that play to a score: `MatchState`, `startMatch`, `tickMatch`, `endMatch`,
  `nextMatch`, `clearScores`, `matchOf`, `timeLeft`, `nextMatchIn`, `Standings`), `mode-tdm.ts` (`TDM`, `teamLead`),
  `mode-dm.ts` (`DM`, `soldierLead`, `spawnAway`), `actors.ts` (`actorOf`, `stanceOf`, `SOLDIER_ACTOR`,
  `SOLDIER_STANCE`, `HasActor`). `src/sim/assists.ts` (the ledger, `assistOf`, `ASSIST`). Content:
  `content/actors.ts` (`ACTOR_DEFS`: the soldier; `DEFAULT_ACTOR`), `ACTORS` appended to `CONTENT_REGISTRIES`; the
  `everyone` team (`TEAM_DEFS`: the deathmatch's, spawn group -1 — every spawn point is its —, both sides' kits in
  violet: `FREE_FOR_ALL`, `TEAM_LOOKS` appended after the test team's, so no palette row moves). The client:
  `client/looks/mode-huds.ts` (`ModeHudModel`, `ModeScore`, `ModeBanner`, `ModeHud`, `MODE_HUDS`, `modeHudOf`,
  `modeChoices`), `mode-hud-match.ts` (`tdmHud`, `dmHud`, `ordinal`, `ranks`, `goalText`), `ui/mode-hud.ts` (the view:
  `barHtml`, `bannerHtml`, `clockText`, `ModeHudView`), `ui/mode-picker.ts` (the panel's Mode group, `modeUrl`),
  `ui/css/mode.css`.
- **The state and the tick.** `SimState.mode` (`{ id, state }`: the mode's own, made by its `setup` after the map is
  populated, again on a reset), `Soldier.actor`, `Soldier.assists`, `Soldier.ledger`; `SimOptions.mode`,
  `modeOptions` (over the mode's `options`); `createState(…, mode)`; `createSoldier(…, loadout?)` (a sim makes its
  soldiers bare and dresses them in the mode's loadout, `resetLoadout(uids, s, loadout)`; standalone, the sandbox
  kit). The mode's rules go under the options' (`{ ...DEFAULT_RULES, ...mode.rules, ...opts.rules }`), its teams
  and relations unless the options name others (`?teams=`, `?ffa` still work in any mode). The tick: while
  `frozen` (a match's end) soldiers stand where they are (velocity 0, not stepped: no move, no fire, no pin let
  go), bots do not think, the dead stay down, the world's phases go on; the mode's `tick` runs in `PHASE.Mode`,
  after the areas, before team sight. Events appended: `mode` (`what` "end" with the `winner` — a team index in
  TDM, a soldier id in DM, -1 a draw — or "start"; `match`), `death.assisterId` / `flashAssist`.
- **Where it differs from §3.9.** `onKill` scores before the `death` event (the order the golden logs hold) and
  gets the kill's assist (sim/assists.ts); what a body leaves is `onDeath`, after the event and the statuses that
  end with it (the Sandbox: the flung gun) — a zombie drops nothing, a bomb carrier drops the bomb. `spawnAt` has a
  fourth argument, `joining` (a soldier joining takes its team's points in turn; one coming back the next after its
  last: `spawnInTurn`). `setup` gets the options. `frozen` is new (the match's end; later a round's freeze time).
  There is no `onEvent`: a mode that reacts to events will register a P8 `event` hook — once, at construction
  (hooks survive a reset: registering them in `setup` would add them again every restart). A null `respawnDelay`
  keeps the dead down (`NO_RESPAWN`, sim/respawn.ts) until the mode brings them back (`respawn(ctx, s)`: round
  modes). `TeamDef.actor` is appended and `createSoldier` gives the soldier its team's; the soldier actor's
  numbers are the crouch round's and today's constants, and the sim reads them — the stance's heights, crouch
  time, speed, stride and steadiness (`stance.ts`: a function given a soldier reads its actor's, one given an amount
  the soldier's; `CROUCH` and `BODY_TOP` are the soldier's), the radius and hit points at spawn, the heal cap, the
  resistance profile (`SOLDIER_PROFILE` is gone), the speed factor — while `carries` and `brain` are data until
  zombies bring a second of each. `world.clearRound()` is not built: a new match keeps what lies about (the loose
  guns expire; racks keep theirs: a round mode that clears must refill them too).
- **The match modes.** `startMatch` copies the knobs (`scoreLimit`, `timeLimit` s, `intermission` s; 0: none) into
  the state; `tickMatch` ends the match when a side reaches the limit (a tie at the top: a draw) or the clock runs
  out (the side ahead wins, level is a draw), emits `mode` "end" and freezes play; kills stop scoring (`playing`);
  after the intermission `nextMatch` zeroes every score (`clearScores`: teams', and every soldier's kills, assists
  and deaths), forgets the team sightings, respawns everyone — dead or alive, roster order, each `touch`ed in the
  hash — and emits `mode` "start". TDM: `SANDBOX_TEAMS` (or any number), the sandbox's kit and spawning, 25 kills or
  10 min, 10 s between matches. DM: `everyone` (`relations: () => REL.Enemy`), 2 s respawns, first to 15, and
  `spawnAway`: among its spawn points with room, those whose nearest living enemy is at least `SPAWN_AWAY_SHARE`
  (0.6) as far as the best one's, one dealt by the soldier's id and deaths (no dice).
- **Assists** (the playtest round, every mode): `damageSoldier` notes an enemy's hit points in the victim's
  ledger (`noteDamage`), `applyStatus` a solid dose of a status with an `assist` amount (`noteDose`: the blinded
  whiteout, 0.5); at the kill `assistOf` gives one assist to the other enemy who took the most (41+; a tie to the
  first), else a flash assist to whoever dosed the latest solid whiteout the victim still stands in (unless it was
  the killer); none for a teamkill, a suicide or the world; the ledger empties at death and at every spawn. The
  mode credits it (`scoreEnemyKill`: the match modes only while playing).
- **The HUD.** A mode's HUD fills `ModeHudModel` — title and goal, score tiles (label, value, colour, mine, lead,
  rank), a clock (seconds, urgent in the last 30), a short leaderboard, a banner (eyebrow, title in the winner's
  colour, the local player's outcome, detail, the next match's countdown, a podium) — and `ModeHudView` prints it:
  the bar at the top centre (the sandbox's rule chips move under it, `#ui.has-mode`), the banner at the centre (the
  respawn prompt waits while it is up). The sandbox's HUD is null: nothing shows. The scoreboard's foot is the
  mode's title and goal. A mode's HUD also names the roster a page opens with (`MODE_HUDS[id].bots`: the sandbox's
  Viper, TDM 2 v 3 with the player, DM five bots; `?bots=` overrides). The page takes `?mode=`, `?limit=`,
  `?minutes=`; the panel's Mode group reopens the page in another mode (a mode is how a game is made: its teams,
  roster, rules), dropping the old roster's options.
- **Adding a mode** (capture the flag, zombies, defusal, hostages): (1) its teams, if new — `TeamDef`s in
  `content/teams.ts` with a `TeamLook` each (colours, kits: the palette's rows); an actor, if new (`content/actors.ts`:
  a zombie's hp, speed, heights, `carries: []`, a brain id); (2) a `GameModeDef` module in `src/sim/teams/`
  (`mode-<id>.ts`) and one line in `modes()`: its teams and relations, rules, options, `setup` (its state: flags,
  sites, zones spawned as entities there; a round number, money), `loadout`, `spawnAt`, `respawnDelay` (null for
  round modes: `respawn` them at the round's start), `onKill` (use `scoreEnemyKill` or score otherwise), `onDeath`
  (`flingGun`; a carried flag or bomb dropped), `frozen` (freeze time), `tick` (its clocks and win checks; the match
  machinery if it plays to a score); new entity kinds (a flag, a bomb) with their renderers; (3) a mode HUD in
  `client/looks/` (`mode-hud-<id>.ts`, one line in `MODE_HUDS`): the model from its state — tiles, a clock, a board,
  a banner. No system, sim step or HUD view changes. Tests: its lifecycle and win conditions in the sim, its HUD's
  model, a shot scenario of its HUD states.

**P7a — Looks (F7)** (presentation agent, M; from the start: the ids do not change)
1. Effects, audio, icons: `ITEM_LOOKS` for the eight (`GunLook`, grenade looks, arc colours, `SoundLook`s with the
   `ShotVoice`s, delays, cycle, draw and light), `ICONS` (the glyph paths); effects, cues, synth and the kill feed
   dispatch by look; `TRACER_SOURCES` from the hitscan items. The lint test forbids legacy id strings outside
   `content/` and `looks/`. Stills unchanged; the WAV catalog renders to the same samples.
2. Rig (after P3b.2): holds, `holdOffset`, reload and cycle styles from anchors. The pose tests unchanged.

*Landed* (`68bffd9` the effects, `c65f99c` the audio, the icons and the kill feed, `8829e18` the events and the rig —
P7a.1's end and P7a.2 —, `7586f47` the lint, `c710bf8` a gun that is only data, `d2dd492` reproducible WAV renders;
merged with P7b in `53f1c5a`), as planned: the golden master matched byte for byte at every step, the pose tests
passed unchanged, and so did the stills and the sounds. The stills of `fx-burst`, `fx-guns`, `soldier-reload`,
`soldier-switch` and `ui-fight` (65, real GPU), before and after the effects' step and before and after the rest,
differ only as two runs of the same code do (mean 0.07 and 0.06 against 0.05, ≤ 1.2 % of pixels against ≤ 0.8 %):
in the page's own animations — the radar's sweep, the HUD's hints and the hit marker easing in — never in the
world; the zoomed kill feed and crosshair are the same to the pixel. The WAV catalog (88 sounds, rendered with the
seeded tool before and after) has every length the same and every sample within 3 LSB of 16 bits, what two renders
of the same code differ by (Chrome's offline renderer is not bit-exact run to run). The `audio` scenario passes,
its tinnitus check included (radar-deafen fixed the director). What the packages after it need to know:

- **Where things are.** `src/client/looks/`: `types.ts` (`ItemLook`, `GunLook`, `GrenadeLook`, `SoundLook`,
  `ShotVoice`, `IconDef` and the style ids), `item-looks-legacy.ts` (the eight, every number the systems' tables had:
  GUN_LOOK, the shots' voices, CASING_DELAY, holdFor's tweaks, SPLASH_LOOK, ARC_COLOR …), `icons.ts` (`ICON_DEFS`:
  ui/glyphs.ts's paths, and `WORLD_ICON`), `fire-styles.ts` (`FIRE_STYLES`), `anchors-legacy.ts` (today's models'
  anchors, which P7b's models carry), `index.ts` (`ITEM_LOOKS`, `ICONS` — registries, append-only, deep-frozen,
  test looks under `test-` ids — and the lookups: `lookOf`, `fireStyleOf`, `firesPellets`, `strikeOf`, `iconOf`,
  `anchorsOf` / `itemAnchors` (a look's model's, from P7b's `MODELS`), `FALLBACK_ITEM`, `CLOUD_CANISTER`). P7b's
  `model-items.ts` reads an item's model from its look (`ITEM_MODELS` is that view).
- **Where it differs from §3.10.** The hold style and the draw sound call a knife's "blade" (a style id never equals
  an item id, so the lint can hold strings). No `crosshair` or `arc` yet (nothing reads them: every crosshair is the
  spread cone, and any throw in hand draws its arc); `short` (a belt chip's label) and `rack` (the gun a rack's shader
  drew: removed in the Arsenal polish, racks show their gun's own model) are new. Fire styles are data — `FIRE_STYLES` (muzzle sparks, pellets, what a blow strikes with) for gun,
  shotgun, melee and throw, which differ only in numbers —; a style that draws differently (a beam, a stream, the
  minigun) brings its module. The `SoundLook` is `shot` (a `ShotVoice`; no loops before P7d), `cycle` and
  `cycleDelay`, `casing` (brass, shell) and `casingDelay`, `reload` (`light`, and its last stage: a charging
  `handle`, a `slide`, the `cycle`), `draw`, `clatter`, `bounce` (solid, hollow). Hits: a blast's blood by its
  damage type (`explosive`), a pellet's and a blade's by the source item's fire style (`firesPellets`, `strikeOf`).
- **Events** name items by id: `weapon`, `kind`, `from` / `to` are `ItemId`, a blow's `source` (and `lastHit`'s) a
  string — the same strings for today's eight. Appended: `melee.item` (the blade), `explode` / `flash` / `smoke`
  `.item` (what was thrown); a thrown grenade's entity keeps the item (`item`) beside what flies (`def`), and an
  HE's blows name it as their source. `sim/items/legacy.ts`, `DamageSource` and `shownSource` are gone;
  `grenadeOf(projectile)` (sim/grenades.ts) is the one check left: only today's three grenades fly until P4.
  `WeaponId`, `GunId` and `GrenadeKind` stay in sim/types.ts for their last readers (the bots' tables, P3c; the
  grenades in flight, P4; rack markers; P7b's legacy models).
- **The rig** (P7a.2): `HOLDS` by hold style (rifle, pistol, blade, grenade; which hand carries it — `inHand` — and
  how the elbows bend); `holdOf(look)` moves it by `holdOffset` (made once per look). The grips, muzzle, port,
  magazine well, travel and kick are the model's anchors (`itemAnchors`). Reload keys come from the look's style on
  those anchors — `magReloadKeys(anchors, style)` for `mag-rifle`, `mag-pistol` and `bolt-right` (made once per look),
  the shell keys (`shell-tube`) from the anchors' support and port — timed by the item's `ReloadDef` (its own stages
  honoured); `CYCLE_TIME` and `shotCycle(look, t)` by the cycle style; a `melee` fire style swings. The soldier
  system hands the rig an item only if it has a look (else empty hands, as before).
- **The audio**: a cue's `weapon` is an item id; the synth reads its look; the smoke cloud's cue is `cloud` (the
  catalog's sound keeps its name, `smoke`). tools/render-sounds seeds Math.random per sound: renders are
  reproducible, and a change that must not move a sound is checked by comparing the WAVs (`cmp`).
- **WEAPONS** has no reader left in the game: it is a test fixture now (`tests/weapons-view.ts`, still held field
  by field to the frozen table). The roster's bot primaries are kit data (`content/kits.ts` `BOT_PRIMARIES`).
- **The lint** (`tests/looks-lint.test.ts`): today's ids appear as strings only in `src/sim/content/`,
  `src/client/looks/` and `src/maps/`, and "flash" / "smoke" also where an event is named; the six ids that mean
  nothing else are no keys or properties there either. `PENDING` lists the four files that still name them and who
  clears each: `sim/bots.ts` (P3c), `sim/grenades.ts` (P4), `sim/types.ts` (the unions), `audio/catalog.ts` (the WAV
  catalog's reference sounds: data). `tests/looks-items.test.ts` holds every look to its item.
- **Adding a gun** (Phase 3): three pieces of data, no code — `tests/looks-new-gun.test.ts` does it with a
  test-only rifle, through the real Game and every client system.
  1. *Definition*: an `ItemDef` in `src/sim/content/items-<family>.ts` (a new family file is one line in
     `content/index.ts`): its category, weight, speeds, `ammo` (an `AMMO` round, or a new one), `fire` (hitscan: its
     trigger, damage type, pellets, spread, recoil, tracers), `alt` (zoom) if scoped.
  2. *Look*: an `ItemLook` in `src/client/looks/item-looks-<family>.ts` (a new family is one line in
     `looks/index.ts`): `model`, `hold` (+ `holdOffset`), `reload` (the style its `ReloadDef` calls for: a magazine
     — `mag-rifle`, `mag-pistol`, `bolt-right` — or `shell-tube`), `cycle` if it works an action after each shot,
     `fire` (`gun`; `shotgun` for pellets), `gun` (flash, light, kick, shake, casing, magazine, smoke, tracer, exit
     wound), `sound` (its `ShotVoice`, casing and when it lands, cycle and when, reload clicks, draw, clatter),
     `icon` (an `IconDef` appended to `icons.ts`: an SVG path in the 64 × 20 frame; a mode's own in its `ModeLook`).
  3. *Model*: a `ModelDef` in `src/client/looks/model-<family>.ts` (P7b's parts kit), with its `anchors` (butt,
     muzzle, bore, support, port, magazine well, handle, travel, kick) — or a model the atlas already holds.
  The effects, the audio, the rig, the HUD, the kill feed and the pickup hint follow. To hear it in the WAV
  catalog, add its reference sounds to `audio/catalog.ts`. Give it `bot` hints (P3c) or bots never choose it.
- **What the Phase 3 guns added** (the pistols, `49af4f2`; the rifles and SMGs use it): a look by mode
  (`ItemLook.modes`: `ModeLook` — model, fire style, `GunLook`, voice — per `ItemMode` id; `lookOf(item, mode)`,
  `itemAnchors(item, mode)`, `itemModelRow(item, mode)`; `shot` and `bullet` carry `mode?` for an item with modes, the
  rig's pose `WeaponPose.mode`, a pickup's instance its own); the `suppressed` fire style (`FireStyle.tracerGlow`; a
  flash light of 0 is skipped); `HitscanAction.armourPierce` → `DamageInfo.armourPierce` (the kevlar's share is
  `1 − armourPierce`; absent, the profile's half); a revolver's `cylinder` reload style (`rig/reload-cylinder.ts`),
  `GunLook.dump` (its empties on `magOut`, and their patter) and the `cylinder` bolt sound; the mechanics' sounds
  (`SoundLook.charge` "hammer", `toggle` "selector" / "suppressor": `audio/synth-mechanics.ts`, cues `charge` and
  `toggle` from the `charge`, `busy` and `toggle` events) and hands (`ItemLook.toggle`, `rig/toggle.ts`: a can screwed
  off and stowed or fetched and screwed on; a charge draws a hammer back on the action channel); `ItemMode.label`
  (the HUD's chip, "BURST"; since the Arsenal polish also the callout under the crosshair as it changes).
- **What the heavies added** (the M249, the Negev, the M134): one CS2 conversion for every family
  (`content/arsenal/cs2.ts`: `speed`, `falloff`); `SpreadDef.tighten` (after `after` rounds of a burst the standing
  spread and the bloom shrink to `to` over `over` rounds: the Negev's laser — the P3c note's "one optional field");
  `BotHints.prespin` (a bot holds Alt on a spinning item while a foe is in sight or was lately) and `suppress` (it
  keeps firing where its foe went, for that long), and a bot treats an overheated gun as empty; the atlas's anim `lid`
  (a part hinged at its +x end's foot, raised by `travel` × action: a feed cover) and H7 `ModelDef.hose` (where a feed
  chute meets a model); the soldier shader draws the held item and what is worn for it in one loop of the model
  atlas (`entity-soldier-kit.ts` `drawCarried`: `uP[3]` = the barrels' turn, their heat, the worn model's row) and runs
  the chute between the two hoses; spinning parts glow with heat too, hot steel a dull red brightening to orange;
  `client/barrels.ts` (the heat and turn shown: the sim's heat for an item that heats, else the look's `GunLook.glow`
  shot by shot; a turn capped at `MAX_STEP` a frame); `ItemLook.pack`; holds `lmg` and `hip`; the `belt-box` reload
  (`rig/reload-belt.ts`); the `minigun` fire style (`FireStyle.every`: its light, brass, smoke and heard strikes one
  round in so many, only tracers streak); `GunLook.links` and `mag.color`; `effects-barrels.ts` (smoke off hot
  barrels, an overheat's steam); `SoundLook.spin` (a `SpinVoice`: the director's loops, `audio/spin-loops.ts` — a
  spinning gun has no shot voice) and `overheat` (cue `overheat`: `audio/synth-heavy.ts`), the reload's `cover` clack.
  The trigger fires at most a round a tick: a gun faster than 3,840 rpm would need `pullTrigger` to loop.
- **What the Arsenal polish added**: every family's speeds and falloffs through `content/arsenal/cs2.ts`
  (`tests/arsenal-cs2.test.ts`; the shotguns keep their own falloff, today's guns their own numbers); `ModeLook.icon`
  (the HUD's icon in the mode in hand) and `ModeLook.channel` (the dial's name for a toggle into that mode: "Removing
  suppressor"); every `ItemMode` labelled — the HUD's chip and `ui/mode-callout.ts` (the change called out under the
  crosshair) show it; `client/looks/cycle.ts` (a cycle style's keys, sound and casing are written for
  `CYCLE_REFERENCE` and stretched by the gun's own cycle, 60 / rpm); the atlas's `crane` channel (a part swung about
  `ModelDef.crane`, a hinge along x kept in H5, by `travel` × anim2.y — in hand the pose's `WeaponPose.crane`,
  packed in uExtra[13].w) and a revolver's chambers turned by `client/barrels.ts` (a look whose reload is
  `cylinder`); `HudModel.spin` and the spin gauge; the heat haze apart from the shock rings (the shock target's ba),
  kept off whatever the scene's alpha says is drawn over the world (the world pass writes alpha 0). `ItemLook.rack`
  is gone.

**P7b — The model atlas (F7)** (GPU agent, L; from the start)
1. `ModelDef` / `PartDef`, the atlas packer, `drawModel`, the `model` entity shader, a `models` scenario (every
   primitive, flat and solid, by day and night); today's guns and grenades as `custom` parts behind `drawModel`
   (pixel-identical). Texture unit 11 is bound in `renderer.ts` (the lead's file: a small PR).
2. The five guns and three grenades as primitive parts, side by side with the originals in the `arsenal` scenario;
   the user chooses; a bespoke part stays wherever the port looks worse.

*Landed* (`3e03971`, `a760ae1`, `e38d4ec`, `02bfa95`, `d37b7e6`, `4c191cc`, `93a7077`), as planned: the atlas and the
loop with today's eight as custom parts first, pixel for pixel (soldiers: no pixel changed; weapons on the floor: at most 1/255 on 47 pixels of a
1280 × 720 frame, float rounding of constants now read from the texture), then the showcase and the `models`
scenario, then the ports and the `arsenal`, then the switch to the ports, then the cost. What differs from §3.10's
sketch, and what the packages after it need to know:

- **The vocabulary** (`client/looks/model-types.ts`, `model-parts.ts`, `model-kit.ts`): shapes `box`, `tube`, `ball`,
  `disc`, `ring`, `cluster`, `custom` (the sketch's `bar` is a flat box or tube, `sphere` a ball); a part is placed by
  its centre, half sizes and an optional `turn` (the sketch's x0 / x1 span is the builders' way in); `h0 = h1 = 0`
  is flat, anything else solid. Details (`ribs`, `serrate`, `grid`, `holes`, `knurl`, `slots`, `bore`), 24 materials
  (`model-materials.ts`, in the atlas's row 0, not GLSL constants) with finishes (metal, polymer, wood, paint,
  rubber, glass, emissive), worn edges and glows, animations (`action`, `light`, `spin`, `heat`, `mag`, `turret`,
  `barrel`; `wheel`, `steer`, `track` reserved for vehicles). The kit's words build a gun in 15–30 parts.
- **The atlas** holds five texels a part, not three (the turn, and for a part with none its box), and a 24-texel
  header with 16 bins along x. A model's row is `modelRow(id)` = its registry index + 1; an item is drawn with its
  look's model (`ItemLook.model`, P7a; `model-items.ts` `itemModelRow`). Parts are laid in the order written: within
  a few millimetres of height a later part goes over an earlier one, so a detail comes after what it sits on (a
  sight's emitter after its tube).
- **Two builds of the loop**: the soldier shader's (`WEAPON_GLSL`, `MODEL_HELD`: solid parts met as their impostors,
  no fine noise, no turret code — from above a held gun's parts are their footprints, and the full code would cost
  the whole soldier program registers) and the `model` shader's (`MODEL_LOOP`: every primitive in full 3D).
- **Items**: the ports are drawn (`carbine`, `scattergun`, `longshot`, `sidearm`, `knife`, `he`, `flash`, `smoke`);
  each original is `legacy-<item>` (the old GLSL as a custom part), one word in its look (`item-looks-legacy.ts`
  `model`) away. Both carry the item's anchors (`anchors-legacy.ts`: the hands, the muzzle flash, the brass and the
  dropped magazine land on the drawn gun), and the rig reads them from the model (P7a).
- **Weapons on the floor** are `model` draws (`client/looks/model-draw.ts` `drawLying`); the soldier track's `weapon`
  shader is gone. A port lies on its side (`RestPose.roll` π/2: its profile — a carbine's grip and curved magazine, a
  shotgun's pump, a rifle's scope and bolt — where the originals read as sticks), on its lowest point, a soft contact
  shadow under it; a legacy model lies as today's did.
- **Not moved yet** (P7c, since moved: §5.2 P7c): grenades in flight and at rest are still the effects track's
  sprites (`entity-grenade.ts`; the ports are drawn in hand, where the glove hides most of them — `drawLying(…, scale
  1.62)` draws a port at the sprites' size, as the arsenal shows); racks still draw their own gun
  (`entity-props-yard.ts`).
- **Cost**: the loop culls in steps — the sphere round the origin, the ray clipped to the model's box, the bins its
  span crosses, each part by its own box (or sphere, turned), a part wholly under a surface already opaque — and
  meets a solid part as an impostor where the full solid would differ by under a pixel; material noise runs only
  where it shows. Measured with `arsenal-perf` (six armed soldiers and ten weapons on the floor, 1080p, the entities
  pass timed whole with and without them; the pre-atlas programs built in the same page and alternated with today's,
  nine rounds, medians; other agents' runs shared the GPU):

  | Entities pass (ms) | before the atlas | originals through the atlas | ports |
  | --- | --- | --- | --- |
  | close up (5 m): whole pass | 0.91 | 1.08 | 1.15 |
  | — the six soldiers' draws | 0.37 | 0.45 | 0.48 |
  | — the ten weapons on the floor | 0.08 | 0.15 | 0.20 |
  | play zoom (15 m): whole pass | 0.29 | 0.34 | 0.39 |
  | — the six soldiers' draws | 0.06 | 0.09 | 0.12 |
  | — the ten weapons on the floor | 0.01 | 0.03 | 0.06 |

  So the atlas costs more than the per-gun code it replaced — about 0.1 ms a frame at play zoom with sixteen guns in
  view, 0.24 ms close up (1–3 % of a 1080p frame). Where it goes: the loop's code in the soldier program (it lowers
  the program's occupancy for every body pixel: with the generic path compiled out the soldiers' draws fell to
  0.066 ms, the old code's 0.059 — hence the lean `MODEL_HELD` build), and the ports' fuller shapes (a gun on the
  floor shows its profile, two to three times the old stick's pixels; a lean model shader measured no faster). If
  the budget tightens: floor weapons instanced (one draw per shader) or at a lower detail under ~30 px, and the gun
  in hand drawn as its own entity after its soldier (depth composites it; the soldier program then holds no gun
  code at all).
- **Adding a gun** (Phase 3): one `ModelDef` in a family file (`model-guns-rifles.ts`, …) from the kit's words, ≤ 32
  parts, anchors from its grip; one line in `models.ts`, its look names it (`ItemLook.model`); `arsenal` (its `ITEMS`
  list) shows it in hand and on the floor, `models` every primitive and material. A vehicle or an emplacement: §3.10 "Vehicles and emplacements from the same format".

**P7c — Entity renderers (F7)** (S; after P1.5, and P5.1 for smoke)
1. `ENTITY_RENDERERS` and the `entities` client system; dummies, pickups, projectiles and smoke drawn through it (the
   same calls and order); `entity` / `entityEnd` drop per-entity caches. Stills unchanged.

*Landed* (`4c0cff6` the renderers, `0073246` the thrown pose's tests, `77840b4` one camera view a frame, `07993eb`
P4's plain shell moved in, `f3d8feb` the HE's size; the `renderers` and `renderers-perf` scenarios before them), as
planned but for smoke
(P5.1 has not come): the world's entities are drawn by kind, and grenades and racks' guns are now drawn with their
items' models. The golden master matched byte for byte at every step (client work only). What the packages after it
need to know:

- **Where things are.** `src/client/renderers/`: `types.ts` (`EntityRenderer`, `RendererFactory`), `index.ts`
  (`ENTITY_RENDERERS`: the per-track lists concatenated; `renderers-looks.ts` today), one file per kind — `dummy.ts`,
  `pickup.ts`, `projectile.ts` —, `thrown.ts` (how a thrown thing is turned and drawn: `ThrownPose`, `drawThrown`),
  `shell.ts` (the plain shell of a projectile with no model), `orient.ts` (the atlas's turns as quaternions:
  `fromTurn`, `toTurn`, `slerp`), `fog.ts` (`seenByEye`). The system: `client/systems/entities.ts`, first in the looks
  list; `__echo.ext.entities.stats()` (drawn and hidden by kind, what each renderer keeps).
- **Where it differs from §3.10.** `EntityRenderer` is `kind`, `attach?`, `update?(ctx, frame)` (once a frame, seen or
  not: a dummy's rig and its tracer clock), `visible?`, `draw(ctx, frame, e, pose, out, cam)` (the frame's camera view
  handed down: one `Camera.view()` a frame, not one an entity), `drawAfter?` (what entities leave behind that is not
  an entity yet: the smoke canister), `forget?(id, gone)` (called on `entity` — an id a restart reuses starts
  afresh — and on `entityEnd`), `reset?`, `held?` (what it keeps: the stats, the bounded-memory test), `dispose?`.
  Renderers are made once per game by factories (they keep per-entity state). The default fog of war is the effects'
  rule: drawn unless the local eye cannot see it at `pose.z` and it is not the local player's own or a friend's
  (`friendly`, P6a); what belongs to no team (-1: a dummy, a weapon on the floor) always is, so nothing hides that did
  not. A rack (`rack`) has no renderer: the prop is the props system's, its gun a `pickup`.
- **The same calls and order.** Dummies `drawDummy` (5, shadows 4), weapons on the floor `drawLying` (3), grenades'
  bodies 7 and footprints 1. The system runs in the looks list, so among equal orders its draws come after the
  soldiers' and the effects' (a dummy's shadow after a soldier's, a grenade's footprint after the arc dots' shadows:
  both dark). Racked guns are new: 2.5, over their rack (2), under loose weapons (3).
- **What moved.** Dummies (the rig, the tracer-timed wobble and fall, `dummyReset`) and weapons on the floor with the
  drop lag (the gun a soldier lets go of as it dies waits for its fall: the pickup renderer keeps its own tracer
  clock on the same events) left the soldier system, whose stats lost `dummies` and `drops`. Grenades left the
  effects (`drawGrenades`, `FxEnv.headings` and `canisters` are gone); `drawGrenade` stays as the sprite grenades were
  drawn as before (the arsenal's originals), and the effects keep the arc, the trail and the bounces. P4's plain shell
  for a projectile with no model (a test rocket, a 40 mm round, a mortar shell) moved from `systems/projectiles.ts`
  into `renderers/shell.ts`; the effects there keep the motor's flame, light and smoke, the glow trail and the glint.
  The rack shader's painted gun is gone, and `ItemLook.rack` with it (removed in the Arsenal polish): an empty rack
  shows empty until it refills — it showed its gun all along.
- **Thrown grenades** are their look's model (`ItemLook.model`) at `GrenadeLook.scale` (1.62, the sprites' size; the
  HE's 1.8, its round body reading smaller than the sprite's egg; `tube` is gone), placed from the sim's `z` (the
  body's lowest point) as a capsule of the model's bounds. In the air they tumble end over end along their heading
  (pitch = −angle); down on the floor (the sim rolls them, vz exactly 0, or they rest) they lie on their side —
  landing faster than `ROLL_SPEED` (0.5 m/s) they roll, the axis across the path, turning with the sim's angle;
  slower, they flop flat the way they came down and slide to a stop. They settle from one pose to the next over
  `SETTLE` (0.16 s, a slerp), and when a wall or a blast turns them; a canister rolling back off a wall keeps its axis
  and rolls the other way. The footprint is the grenade shader's shadow mode as before, sized from the model and
  foreshortened by the drawn pitch. A smoke grenade's pose is kept one frame past its `entityEnd`, so the `smoke`
  event hands it to the canister, which lies under its cloud as the grenade came to rest.
- **The model shader** judges its fog of war at `uP[3].z` (`ModelPlace.floor`: the floor a thing lies on — a rack's
  top — or the height it flies at), where it used to judge every model on the ground.
- **Smoke clouds** became area entities (P5.1) while this landed, and no renderer draws them yet: the effects draw
  the puffs (`effects-blasts.ts` `drawSmokes`, over `world.sightBlockers()`) and the projectile renderer the canister
  (`drawAfter`, over the same clouds). The hook: an `area` renderer beside the others (`renderers-looks.ts`) that
  draws a cloud's puffs where `drawSmokes` does now (the puffs are lit particles emitted each frame, so `draw` emits
  them) and its canister — handed over at the `smoke` event from the pose the projectile renderer keeps a frame past
  `entityEnd`, as `canisters` takes it now —, then fire and gas by their looks.
- **Stills** (before on `main` just before this landed, after on the branch; the same scenes on the real GPU, compared
  by `tools/perf-diff.ts`): in the new `renderers` scenario the range's dummies (wobbling, falling, down) and the
  weapons on the floor are the same pixel for pixel at noon, golden hour and night; the racks show their guns' models
  (1.7–1.9 % of a 3 m close-up's pixels differ) and show empty once their gun is taken; grenades differ only where they
  are (0.1–0.3 % of a 2.5 m close-up), now in 3D — tumbling in flight, rolling or lying flat, the canister under its
  cloud —, and at play zoom 0.01 %. In `fx-he`, `fx-flash`, `fx-smoke`, `fb-throw` and `fb-push` the world is the
  same but for the grenades' bodies (the rest of the difference is the HUD, which other tracks changed between the
  two builds, and the radar's sweep, which runs on real time).
- **Cost** (`renderers-perf`: sixteen grenades at rest and nine weapons on the floor on the range's earth, 1080p, the
  entities pass timed whole and without the `model` and `grenade` shaders; two runs each way, alternating, five rounds
  a run, on a GPU other agents' shot runs shared — the least of each, which the sharing only ever adds to):

  | Entities pass (ms) | before (sprites) | after (models) |
  | --- | --- | --- |
  | close up (5 m): whole pass | 0.198 | 0.254 |
  | — the grenades and guns (whole − without both shaders) | 0.176 | 0.230 |
  | play zoom (15 m): whole pass | 0.139 | 0.158 |
  | — the grenades and guns | 0.053 | 0.061 |

  So sixteen grenades drawn as models (the HE still at 1.62 then) cost about 0.05 ms more than their sprites close up
  and 0.01–0.02 ms at play zoom (under 1 % of a 1080p frame); the medians moved more, with the shared GPU. The CPU
  side is the loops that moved, plus a quaternion blend per grenade.
- **Drawing a new entity kind** (a mine, a drone, a vehicle), once its sim kind exists (§3.3):
  1. a renderer in `src/client/renderers/<kind>.ts`: `kind` its id; `draw` turns the entity and its interpolated
     pose into draw calls — a model of the atlas through `looks/model-draw.ts` (`drawModel`, `drawLying`;
     `thrown.ts` `drawThrown` for what tumbles and rolls), or its own entity shader (`render/glsl/entity-*.ts` plus
     one line in its track's `entities-<track>.ts`);
  2. what it keeps per entity (a rig, a pose it eases) in a map it clears in `forget` and `reset` and counts in
     `held`; its own events in `attach` (unsubscribed in `dispose`); what moves between ticks in `update`;
  3. `visible` only where the default fog of war does not fit (a mine seen by its team only, an area always);
  4. one line in `renderers-looks.ts`, or in its track's own list (`renderers-<track>.ts`, merged in `index.ts`);
  5. a test through the entities system (`tests/renderers.test.ts`: `harness({ entities: true })`) and its moments in
     a shot scenario (`renderers` shows each kind at noon, golden hour and night).
  Its kind's `interpolate` flag decides whether its pose glides between ticks; nothing else needs to know it.

**P7d — Status looks and loops (F7)** (M; after P2.3)
1. `STATUS_LOOKS`; `LOOPS` and their budget in the audio director; HUD status icons and the channel bar; a
   `statuses` scenario.

*Landed* with Phase 6's equipment (track/equipment: `36f6e4b` the items, the crate, channel breaks and the bots,
`bb3d9f4` the channel dial, the status row and the keys, `6f74c50` the kit on the soldiers, the crate's renderer and
night vision's and the mask's views, `2332c55` the status looks on the bodies, `98d0256` the hands, `e8977bd` the
sounds). The golden master matched byte for byte throughout (no golden script carries the kit). What the packages
after it need to know:

- **Where things are.** Sim: `content/items-equipment.ts` (the five items, `SUPPLY_DEFS`; the `SUPPLIES` registry,
  appended to `CONTENT_REGISTRIES`), `sim/supply/` (the `supply` kind: `SupplyDef`, `SupplyEntity`, `RESTOCKS`,
  `roundsShort`), `sim/bot-kit.ts` (`kitStep`, `kitEquip`, `goggled`), `ChannelBreaks` (items/types.ts) with
  `hurtChannel` (items/channel.ts). Client: `client/looks/status-looks.ts` (`STATUS_LOOKS`, `statusLookOf`,
  `STATUS_ICONS`, `STATUS_VIEWBOX`), `client/looks/equipment/` (the looks, icons and models), `client/kit-worn.ts`
  (`KitWorn`, `wornKit`, `packKit`), `client/renderers/supply.ts`, `client/rig/kit-hands.ts`,
  `client/systems/kit-view.ts` and `status-fx.ts` (`swayOf`), `render/glsl/entity-soldier-worn.ts` (`SOLDIER_WORN`:
  the mask, the goggles, the wrap; `wornOf`), the composite's night vision and status layers (`glsl/post.ts`
  `nightVision`, `uPost7`, `uPost8`), `ui/channel-bar.ts` (`ChannelBar`, `channelOf`, `channelLabel`),
  `ui/status-row.ts` (`StatusRow`, `WornRow`, `statusChips`, `wornChips`), `ui/css/status.css`, `audio/
  synth-equipment.ts`, `audio/status-sounds.ts` (`StatusSounds`), `audio/catalog-equipment.ts`.
- **The channel bar** is the one for every channelled action: it reads `Soldier.busy` and nothing else. A new
  channel (a mine planted, a bomb defused) shows by itself as "Placing …" / "Using …" / the item's name; its look may
  name it (`ItemLook.channel`: `label`, `off` for a worn toggle taking it off) and say how the hands work it
  (`channel.hands`: `wrap`, `case`, `set-down` — down on one knee, `ActionPose.kneel` —, `face`, `brow`: a new style
  is a case in `rig/kit-hands.ts`). A channel broken short says why (the `busy` event's appended `reason`:
  "released", "moved", "hurt"), and the dial goes red with it.
- **Channel breaks** (`ConsumeAction.breaks`, `DeployAction.breaks`: `{ speed?, hurt? }`, copied into `Busy.speed` and
  `Busy.hurt` at the start): faster than `speed` (m/s) cancels ("moved"), a blow that lands ("hurt": `applyDamage`
  calls `hurtChannel`) — never a status's own pulse (`DamageInfo.pulse`, appended; the status phase sets it), so a
  bleeding soldier can bandage.
- **Worn doses hold longer**: a dose a worn passive scales (`passive.doses`) now holds as much longer as it is deeper
  (`applyStatus`: an explicit hold × the scale) — night vision's 1.6 makes a flash's whiteout deeper and 60 % longer.
- **Status looks** (`StatusLook`): the HUD's chip (`icon`, `label`, `color`, `hud`), what shows on the body (`body`:
  `fire` — lit flames, glow licks, smoke, embers and a shadowed flickering light that spills even where the body is
  hidden —, `drips` — droplets that land as blood through the effects' stamping, a trail of them with the distance
  walked —, `haze`, `pulse`, `wobble` — the rig's `RigInput.sway`), the local player's screen (`screen`: `burn`,
  `gas`, `bleed` → `PostParams.burn`, `gas`, `bleed`) and sound (`sound`: `crackle`, `cough`, `heartbeat`). A new
  status is one entry; nothing else names a status.
- **Where it differs from the plan.** No `LOOPS` registry: the status sounds are one-shots the director plays on its
  own clocks each frame (`StatusSounds`: a crackle every 0.18–0.3 s at a burning body within 28 m, a cough every
  1.2–2.6 s, the local heart and breath) — the voice budget covers them; a true loop (an engine) can still come as the
  heavies' `SpinLoops` did. The scenario is `equipment-status` (and `equipment`), not `statuses`.
- **The worn kit on the soldier** is packed into two floats (`packKit`: uP[2].z — the skin's old slot — and uP[3].w;
  uP[3].xyz are the held model's spin and heat and the worn pack's row, the heavies'). Which part is drawn is the worn
  slot's (the face a mask, the eyes goggles), not the item's.
- **Night vision's cost**: see Phase 6 below; its view is the composite's only (no extra pass).

**P8 — Hooks (F8)** (S; after P2.1, P6b)
1. `sim/hooks.ts`; the points in `step`, `applyDamage`, `heal`, spawn, death, item use, interact and `emit`; the
   bots' hearing is the first event hook; tests (order, veto, cancel, determinism with hooks, snapshot and restore
   with `state.script`).

### 5.3 Order and parallelism

```
P0 ──┬──► P1.1–1.3 ──┬──► P1.4–1.7 ──────────┬──► P4.1 ──┬──► P4.2
     │               └──► P2.1–2.4 ──────────┤           └──► P5.1–5.2 ──┐
     ├──► P3a ────────────────────────► P3b (needs P1.5) ──┬──► P3c ─────┼──► Phase 3 guns (+ P7a.1, P7b.1)
     ├──► P6a.1 ──► P6a.2                                  ├──► P6b ──► P8
     ├──► P7a.1 ───────────────────────────────────────────┴──► P7a.2
     └──► P7b.1 ──► P7b.2          P7c after P1.5 / P5.1 · P7d after P2.3
```

| Wave | In parallel | Agents |
| --- | --- | --- |
| 1 | P0 | the lead |
| 2 | P1.1–1.3 · P3a · P6a.1 · P7a.1 · P7b.1 | 5 |
| 3 | P1.4–1.7 · P2 (from P1.3) · P6a.2 · P7b.2 | 4 |
| 4 | P3b · P4.1 · P7c | 3 |
| 5 | P3c · P4.2 · P5 · P6b · P7a.2 · P7d | 6 |
| 6 | P8 | 1 |

**Critical path to the new guns** (Phase 3): P0 → P3a → P3b → P3c, with P7a.1 and P7b.1 beside it. Plain guns can
start once P3b and P7a.1 land (a new gun needs a definition, a look and a model); bursts, suppressors and the M134
need P3c.3. Phase 4 needs P2.3, P3c.3, P4 and P5; Phase 5 needs P4, P5 and P3c.3; Phase 6 needs P2.3, P3c.3 and P7d;
Phases 7 and 8 open with the seats framework (§3.8) and, for 8, P2.4.

**Who owns what** while the packages run (ARCHITECTURE.md's rules still apply; the splits in P0.4 make most of these
disjoint):

| Package | Owns | Shared, append-only |
| --- | --- | --- |
| P1 | `sim/world/**`, `sim/sim.ts`, `sim/dummies.ts`, `sim/drops.ts`, `sim/grenades.ts` (world side), `sim/blast-push.ts`, `sim/placements.ts`, `client/interpolate.ts`, the soldier system's dummy and drop drawing, `effects-grenades.ts`'s reading of grenades | `sim/state.ts`, `sim/events.ts` |
| P2 | `sim/damage/**`, `sim/damage.ts`, `sim/death.ts`; reads in `bot-blind.ts`, `effects-post.ts`, `rig/blind.ts`, `audio/director.ts` | `sim/state.ts`, `sim/events.ts` |
| P3a–c | `sim/items/**`, `sim/content/items-*.ts`, `sim/weapons*.ts`, `firing.ts`, `melee.ts`, `spread.ts`, `reload.ts`, `switching.ts`, `loadout.ts`, `pickup.ts`, `grenade-hand.ts`, `soldiers.ts`, the weapon choice in `bots.ts`, `client/controls.ts`, `client/aim.ts`, `ui/format.ts`, `ui/hud-view.ts`, `tests/sim-fixtures.ts`, the scenario kits | `sim/command.ts`, `sim/state.ts`, `sim/events.ts` |
| P4, P5 | `sim/projectiles/**`, `sim/areas/**`, `sim/blast.ts`, `sim/smoke*.ts`, `sim/los.ts` (signature kept) | `sim/state.ts` |
| P6a–b | `sim/teams/**`, `sim/types.ts` (`Team`), `sim/bot-senses.ts`, `sim/respawn.ts`, the team parts of `ui/*`, the palette in `entity-soldier-skins.ts` (with the soldier track) | `sim/state.ts` |
| P7a–d | `client/looks/**`, `client/renderers/**`, `effects-guns.ts`, `effects-impacts.ts`, `effects-palette.ts`, `client/tracer.ts`, `audio/cues.ts`, `audio/synth-guns.ts`, `audio/catalog.ts`, `ui/glyphs.ts`, `ui/killfeed.ts`, `render/glsl/entity-model.ts`, `model-atlas.ts`, `entity-weapon.ts` | `render/renderer.ts` (texture unit 11: the lead) |
| P8 | `sim/hooks.ts`; the hook points in the files above, after their packages | — |

`sim/state.ts` is where everyone appends; each package appends its own commented block at the end of `SimState` /
`Soldier`, and the lead merges.

---

## 6. Testing strategy

- **The golden master** (§5.1) at every step of the migration; after it, the same logs guard today's weapons while
  new content lands.
- **Unit tests per module**, written first: the registry (duplicates, order, freezing, the content hash); the world
  (spawn, remove, compaction, phase order, the same-tick rules of §3.3); the spatial hash against brute force
  (randomised positions, radii, layers, moves between syncs, `verify()`); bodies (lines against circles and boxes
  with height bands); `applyDamage` (hooks, scales, armour, facing armour as tables of `throughArmour` and `faceHit`,
  thresholds); statuses (stacking, hold and decay, whole-point pulses, immunity, cleansing, death); each behaviour with
  test-only items (every trigger kind, spin and heat locks, modes, each reload kind, channels cancelled by switching,
  zoom, detonation); the inventory (give, swap, stacks, belts, the wheel, Q's fallbacks); each motion (no tunnelling
  at top speed — the grenade tests' method —, arming, impact, swept bodies; the predicted arc equals the flight); areas
  (drift on `windAt`, carving, smothering, statuses not through walls); relations (two teams, free-for-all, neutral
  hostages); Sandbox equals today (the golden master) and a toy mode.
- **Invariants**: `hash(JSON.parse(JSON.stringify(state))) === hash(state)`; snapshot → restore → run on equals run
  on; two sims with the same seed and commands hash equal every tick through a five-minute soak with every kind
  active; no NaN anywhere in the state; entity counts stay under their caps; `verify()` of the hash every tick in
  soaks.
- **Content lint** (one test file): unique ids per registry; every reference resolves (ammo, projectile, area, status,
  damage type, entity kind, category, model, icon, sound look); every item has a look, every entity kind a renderer
  (or says it is invisible), every status and team a look (with a palette row per skin); numbers finite and in range;
  legacy id strings only under `content/` and `looks/`.
- **Tuning tables as tests**: time to kill for each gun at 5, 10, 20 and 40 m, bare and armoured; shots to kill each
  vehicle face by weapon. They change only on purpose, in a tuning commit that says so.
- **Visual**: a shot scenario per package in its track's file — `models` (every primitive), `arsenal` (every gun
  held, dropped and fired, golden hour and night, as a contact sheet), `statuses`, `areas` (smoke, fire and gas in
  wind), `projectiles` (rocket trail, 40 mm, mortar), later `vehicles` and `drone`; each fails on a console error or
  when what it shows did not happen, as today; "unchanged" steps compare stills with `tools/perf-diff.ts`.
- **Audio**: `tools/render-sounds.ts` renders every sound look; level checks (no clipping, loudness bounds) as the
  audio tests do today.
- **Performance**: the max-load bench (§7) in the perf scenarios and a CPU test of sim milliseconds per tick.

---

## 7. Performance

| Resource | Budget at the max load | Today | How |
| --- | --- | --- | --- |
| Sim tick (64 Hz) | ≤ 1 ms with 32 soldiers (100 zombies in that mode) and ~500 entities | a fraction of 1.3 ms JS per frame | the hash; phases O(phases × n); no allocation in queries |
| Client JS per frame | ≤ 3 ms | 1.3 ms | renderers cull to the view before building draws; no per-frame garbage |
| GPU at 1080p | ≤ 8 ms on the target machine | 2.5–3.5 ms | below |
| Entity draws | ≤ 150 a frame | 54 in the staged fight | cull, sort by shader, instancing, LOD |
| Shadowed lights | 16 (unchanged) | 16 | priorities; rate limits per source |
| Particles | 6,000 pooled + 1,024 per frame | same | tiers; per-emitter caps |
| Sight-blocking areas | 16 (the uniform budget) | 16 | `AreaDef.max` |
| Voices | 56 one-shots + 12 loops | 56 | nearest first |

- **Entity counts**: loose pickups ≤ 32 (`MAX_DROPS`) plus spawns; projectiles ≤ 64 live; smoke ≤ 16, other areas
  ≤ 32; mines as many as their soldiers carry (no cap since the gadgets playtest: `maxOwned` only on the drone and the ammo box); vehicles, emplacements ≤ 16 each; drones ≤ 4 a team; breakable props
  ≤ 300 (they have no phase: never stepped).
- **The spatial hash**: 4 m cells, synced per phase with an integer compare per thing, queries into reused arrays.
  Beside it a **static prop index**: `GameMap` buckets `stems`, `posts` and `obstacles` per tile at load, so
  `traceLine` tests only the stems of the tiles its DDA visits and `moveCircle` only the props its circle overlaps.
  Today every line tests every stem and every move every prop — fine among Dust Yard's few palms, not among Dust
  Valley's hundreds of props, where bots' sight tests every pair of soldiers every tick.
- **Bots on big maps**: A*'s `maxNodes` (4,000) cannot cross a 200-tile map; long trips go over a waypoint graph
  (the map's waypoints, placements and road graph) with A* between neighbours and paths cached per goal; sight
  candidates come from the hash's view-rectangle query; new brains stagger their expensive senses by id (zombies
  think every fourth tick).
- **Entities on the GPU**: today every entity costs a program switch and a draw. With many: cull before the list
  (done: `visibleEntities`), sort by shader within an order band (fewer switches), instance many small same-shader
  entities (pickups, mines, projectiles, rotor discs: one draw per shader, parameters in a texture), LOD (bodies and
  models under ~24 px lose small parts and the rim; zombies a cheaper body), per-part bounds in the parts loop, a
  vehicle's quad fitted to its hull. The model atlas is small (256 models × 96 texels RGBA32F ≈ 400 KB).
- **Lights**: an M134 at 3,000 rpm would ask for 50 flash lights a second — the minigun style lights every third shot
  and holds one sustained light while firing; a beam is two or three point lights along it; fire shares a light per
  3 m; explosions keep their priority.
- **Particles**: one M134 casing in four; a flamethrower's stream ≤ 150 live particles, recycled along it; fire areas
  emit by area and distance to the camera (nothing off screen); the existing tiers thin cosmetic bits first.
- **Events**: an M134 emits ~150 events a second — cheap in the sim; the client merges (a burr loop instead of 50 shot
  cues, a tracer every third).
- **Big maps' memory** (for the Dust Valley round): the decal map is 16 texels per tile per layer — 3 MB for Dust
  Yard, 64 MB per layer for 256 × 256 tiles — so it wants pages round the camera or a lower far resolution; the
  wall-distance texture (16 MB at 256 tiles) is fine; a broken tile rebuilds only its neighbourhood (± 2 tiles).
- **Hashing** walks the whole state (~10,000 values at the max load): tests and desync checks only, never per frame.

---

## 8. Risks

| Risk | Likelihood / impact | Mitigation |
| --- | --- | --- |
| Behaviour drifts during the migration: tick order, RNG draw order, collision resolution order, same-tick spawns, the order of float operations | high / high | the golden master at every step; phases mirror today's order; queries keep today's orders where they matter (movement bodies, pushes); no arithmetic rewritten while it moves |
| Test and scenario churn: hundreds of references to `slots`, `activeSlot`, `state.smokes`, `"carbine"` | certain / medium | helpers in fixtures and kits; the churn lands in the commit that changes the shape; string ids never change |
| Parallel agents collide in shared files (`state.ts`, `events.ts`, `sim.ts`, fixtures) | high / medium | P0.4's splits, the ownership table, appended blocks, waves; the lead merges |
| Behaviours grow flags for single items until they are the old `if` chains again | medium / high | one behaviour per mechanic; a flag only one item uses is a smell, so a new behaviour; the lint test keeps ids out of behaviour code |
| Presentation cost with many SDF entities (vehicles, zombies, pickups) | medium / high | the atlas with per-part culling, LOD, instancing, sorting; the max-load bench; GPU time tracked per package |
| The five guns look worse as parts | medium / medium | custom parts first (pixel-identical), ports reviewed side by side, bespoke parts kept where better |
| Fixed GPU budgets (16 lights, 16 smokes, the uniform block) | medium / medium | priorities, rate limits, per-definition caps; the layout stays append-only |
| Floating point differs across engines (Bun's JavaScriptCore, browsers' V8) | certain / low for this plan | server-authoritative snapshots, no lockstep; `fmath` if ever needed |
| The portal gun cuts across movement, physics and lines | medium / medium | one `transit` query at three call sites, tests per integrator; no bot pathing and no view through portals (documented) |
| Vehicles block the sim's sight but not the GPU's eye row | medium / medium | vehicle boxes join the occlusion pass as casters (the eye and light rows, as props did in M6) with the CPU reference and the agreement test extended; until then they block bullets and bots, and the fog draws them seen (documented) |
| Big maps: A*, decal memory, props in every line | high / medium | the waypoint graph, paged decals, the static prop index (§7) |
| Crouch lands mid-migration and moves the heights | medium / low | crouch before P3a.2, or P3a.2 adopts its helpers; `ACTORS` (P6b) takes its numbers |
| State shape changes break saved snapshots or scenario dumps | low / low (nothing is released) | `state.version`; scenarios read through accessors |

### Open questions (with what I'd pick)

1. **Categories.** M249 and Negev as primaries (as in CS), the M134 as heavy? — Yes.
2. **Reserves.** Per gun, travelling with it (CS, and today), rather than pools per ammo type? — Per gun; ammo types
   still set penetration and a launcher's projectile, and the ammo box refills every carried gun.
3. **Weight.** An 8 kg allowance so today's loadouts keep their speed, then slower per kilogram? — Yes.
4. **Gas mask.** A toggle that takes a second and narrows the view (Battlefield 1) rather than always on? — Toggle.
5. **Riot shield.** Raised automatically with a pistol or a blade in hand, bash on V (Gadget)? — Yes.
6. **Vehicle controls.** Tank style (W / S throttle, A / D steer) on the keyboard and arcade on a pad, a setting for
   both? — Yes.
7. **Vehicles and the fog of war.** Block the eye row on the GPU in Phase 8 (casters), or only the sim's sight? —
   Both, in Phase 8.

This file is the plan; each package updates ARCHITECTURE.md's contracts as it lands and ticks its F-task in
ROADMAP.md.

