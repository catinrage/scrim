# Scrim — roadmap after the sandbox

> **Superseded on 2026-10-01** by [the plan](plan/README.md), from Phase 9 onward. Kept as the record of what was built
> and of the decisions taken on the way.

The sandbox (PLAN.md M0–M6) is done. This file is the plan for what comes next: the decisions taken with the user, the
architecture every new feature builds on, and the task queue. Keep it current: tick tasks off, add new ones at the end
of their phase.

## Decisions (agreed with the user)

- **Direction.** CS was the inspiration, not the limit: Scrim grows into a combined-arms sandbox (vehicles, heavy
  weapons, gadgets), keeping the tactical, readable top-down feel. Looks and visuals are a first-class requirement for
  every item: each gets its own model, animations, effects and sounds, as good as the soldiers and the world.
- **Flashbangs** are two effects. *Light* = direct glare (facing) + reflected glare (distance; much stronger indoors /
  under cover); a wall between you and the flash blocks it. *Bang* = distance only (ringing, muffle, a short daze),
  weakened through walls. Partial flashes show as partial whiteouts. Bots follow the same rules. Rough targets: 3 m in
  the open — facing ~3–4 s full white, side-on ~70 % for ~2 s, facing away ~40 % for ~1 s.
- **Emplacements first, then vehicles.** Mounted machine guns, a mortar (operated from a fixed mortar pit) and a
  piloted quadcopter drone (the camera switches to the drone; your soldier stands vulnerable; it spots enemies for the
  team, drops a grenade, can be shot down) fit the current game as is.
- **Vehicles** need a much bigger map: cars, a Humvee with a gunner turret, a tank. Each has a driver and a gunner seat
  (bots included), burns and explodes into a burning wreck, is hurt a little by small arms and a lot by several
  anti-tank weapons. The helicopter is skipped for now (awkward from a straight-down camera at 20 m); the drone gives
  the fun at small scale.
- **Crouch**: hold C (not Ctrl: Ctrl+W closes the browser tab; toggle in Settings); slower, silent, more accurate;
  bullets travel chest to chest, so a crouched soldier behind a low wall is covered — peek over it, stand up to shoot.
- **Weapon names**: real model names (as the user asked: AK-47, AWP, FN F2000, M134 …) live only in data, so they can
  be renamed in one place.

## Architecture for what's next (the foundation)

The M0 contracts were sized for the sandbox: two teams, four fixed slots, a closed `WeaponId` union, three grenade
kinds and one array per object type in `SimState`. The next features would turn that into special cases, so the
foundation phase replaces them with **definitions + registries**. The rules:

1. **Everything is a definition in a registry.** Items (guns, melee, throwables, deployables, consumables, equipment),
   entity kinds (projectiles, areas, mines, vehicles, emplacements, drones), vehicles, damage types, status effects,
   teams and game modes are plain data objects registered by id. Behaviour is looked up by the definition's kind
   (a fire behaviour, a step function), never by `if (id === "…")`. Adding a gun = one definition + its look.
2. **One generic entity store in the sim.** New world objects are entities `{ id, kind, pos, vel, angle, owner, team,
   hp, data }` in one store with a kind registry (step, collision shape, damage response, serialisation) and a spatial
   hash for queries. Existing arrays (grenades, drops, smokes, dummies) migrate onto it over time.
3. **One damage model.** Every hit is a `DamageInfo` (type — bullet, pellet, explosive, fire, gas, melee, laser,
   crush —, amount, penetration, source, position, direction); targets have resistance/armour profiles (soldier armour,
   vehicle armour by facing, later breakable walls). Lasting effects are **status effects** (burning, bleeding, gassed,
   blinded, deafened, dazed) from a registry, with durations and stacking.
4. **Inventory by categories, not fixed slots.** Primary, secondary, melee, grenade belt (several kinds with counts),
   equipment (gas mask, night vision, shield …), consumables (bandage, medkit, ammo), heavy/special. Weight changes
   speed. Keys map to categories; the HUD and the rig read the definitions.
5. **Frameworks for the shared mechanics**: projectiles (rockets, 40 mm, flares, shells, bombs, thrown items: gravity,
   drag, thrust, arming, fuse, impact behaviours), areas (fire, gas, smoke: shape, lifetime, wind drift, interactions
   such as smoke putting out fire), deployables (mines, tripwires, satchels, emplacements), seats and mounts (vehicles,
   emplacements, the drone's pilot link).
6. **Teams and game modes are pluggable.** A team registry (N teams: name, colours, skins, spawns, relations) and a
   `GameMode` interface (setup, loadouts, spawning, respawn, scoring, win conditions, per-tick hooks). Sandbox is the
   first mode; the rules live in its config.
7. **Presentation is data too.** The client has registries keyed by definition id: parametric SDF models (a gun is
   assembled from receiver, barrel, stock, magazine, optics, bullpup layout, suppressor, drum/belt, spinning barrels…;
   vehicles from hull, wheels/tracks, turret, lights), hold styles for the rig, fire-effect styles (muzzle, tracer,
   casing, beam, stream), sound recipes and HUD icons. A new item ships with its look in its own files.
8. **The sim stays pure and deterministic, driven only by commands** (multiplayer later runs it on a server), and every
   extension point emits typed events and exposes hooks — the seed of the future scripting API.

### Built for what's coming later (not scheduled yet)

The user listed these so the foundation leaves room for them; nothing here is implemented now, but for deathmatch and
team deathmatch (any number of teams), delivered early with the game modes (P6b: `?mode=dm`, `?mode=tdm`).

| Later | What the foundation gives it |
| --- | --- |
| Zombies & zombie mode | Entity kinds with AI + `GameMode` (waves, infection) + N teams |
| Capture the flag, deathmatch, team deathmatch, multiple teams | `GameMode` interface + team registry (N teams, relations); deathmatch and team deathmatch landed with P6b, a new mode is a `GameModeDef` + a mode HUD (foundation §5.2 P6b) |
| Advanced map editor | Maps as data: layers (tiles, heights, materials) + typed placements (spawns, props, entities, vehicles, emplacements); the ASCII format stays a loader |
| Console (CS-style) | A command/cvar registry over settings and the debug API |
| Breakable walls and objects | Damage model on tiles/props (resistance profiles, damage states) + map textures updatable at runtime |
| Hostages, bomb defusal | Entity kinds (hostage AI, bomb/sites) + `GameMode` |
| Buildings, turrets, dispensers, suppliers, wall types, barbed wire | Deployables + entity kinds + damage model + placement rules |
| Multiplayer, custom server, safe custom scripts, asset loading | Deterministic command-driven sim, visibility-based sending, typed events + hook layer as the scripting surface (sandboxed), asset/definition registries loadable from data |

## Task queue

Status: `[x]` done · `[~]` in progress · `[ ]` queued. Phases run mostly in order; independent tasks inside a phase
run in parallel.

### Phase 0 — in flight
- [x] Weather: wind, mist (shorter sight for all), rain (wet ground, puddles, masked footsteps), thunder, snow
  (build-up, footprints), blizzard — sandbox panel presets; mist veils entities too
- [x] Team skins: 4 factions per team, pick yours in Settings › Kit, random for bots; bodies no longer fall into walls;
  corpses are judged visible where they lie
- [x] Crouch: hold C (Ctrl+W would close the browser tab) or toggle; slower, silent, more accurate; chest-to-chest
  bullets, so a crouched soldier behind a low wall is covered; bots crouch; a kneel, a crouch-walk, a tighter ring
  ([tracks/crouch.md](tracks/crouch.md))
- [x] Flashbang rework (`sim/flash.ts`): light → `blinded` — direct glare by facing and distance plus reflected glare
  by distance, much stronger indoors (a roof over the flash, walls close round it), blocked by a wall — and bang →
  `deafened` (ringing, muffle) and a short `dazed`, by distance only, half through a wall; partial whiteouts show as
  they are; bots under the same rules, their panic scaled by the amount. 3 m in the open: facing a full whiteout
  (3.2 s at 90 %+), side-on 67 % (~2.5 s), away 40 % (~1.2 s); 10 m: 60 / 32 / 10 %; under a roof at 3 m:
  100 / 90 / 82 %
- [x] Flashed players can't see name tags: the name tags (and their health bars), damage numbers and the pickup hint
  fade with the whiteout (`glareFade`); the world's ping rings are whited out with it; the HUD's panels stay
- [x] Hit zones: a round's offset from a body's centre picks centre ×1.25, body ×1, graze ×0.75 (three equal bands:
  the average, and so the time to kill, unchanged); a solid (centre) hit has heavier amber marker ticks, an amber
  number, a deeper thump and tick
- [x] Smoke vs lights: flashlight beams and lamp light are fully visible through smoke (bug). Smoke should dim and
  scatter the light along its path (a glow in the cloud, no clean pool behind it), and light halos inside smoke are
  veiled — per-light smoke rows in the occlusion pass (lights whose reach touches a cloud, culled on the CPU), the
  light on every surface dimmed by the smoke on its path, the cloud glowing where a beam enters it, pools under a
  cloud and lamps and halos inside one veiled; free without smoke ([tracks/smoke-lights.md](tracks/smoke-lights.md))
- [x] Radar spotting, CS-style: the radar shows an enemy only while your team sees it, then a mark where it was last
  seen, fading over 3 s. Team sight is the sim's (`sim/team-sight.ts`, deterministic, for bots and a server later):
  each tick, the enemies any living member has on screen, eye to eye, weather and smoke included — or that wear a
  `spotted` status a member dosed — with where and when each was last seen (`state.sightings`, the `sighting`
  event); the local eye adds what is on its actual screen (a scope, a lookout, a wide window). Teammates always
  show; sound pings and name tags keep their rules ([tracks/ui.md](tracks/ui.md), [tracks/sim.md](tracks/sim.md))
- [x] Friendly fire toggle (F1 › Rules), off by default
- [x] The radar under a flashbang: it washes out with the local player's whiteout, as the world does — bleached under
  a glowing white wash (white at a full whiteout, partly through a partial one), an afterimage of what it showed at
  the pop fading with it, a bloom round the disc (`ui/radar-glare.ts`)
- [x] Explosion deafness: an HE blast's bang doses `deafened` by distance like the flashbang's (`sim/bang.ts`:
  whole within 3 m, out by 14 m, half through a wall; later every explosive payload): the audio muffles and rings
  ~4 s at arm's length and recovers smoothly; bots hear less meanwhile. The audio director now hears every sim
  event (the bang's ringing and the crouch's rustle had never played) ([tracks/audio.md](tracks/audio.md))

### Phase 0b — playtest round (2026-09-29)
- [x] Unscoped snipers are a gamble: fired without the scope, a sniper's spread is wide and grows with the pointer's
  distance (`Command.aimDist`): a close hip shot can land, a far one rarely does; the crosshair shows it (a ring at
  the pointer, wider the farther it is). Item data (a hip spread and a spread per metre of aim), every sniper and the
  Longshot, no per-id code — `SpreadDef.hip` (base + perMetre × aim distance, capped: the AWP 0.05 + 0.007/m to
  0.25, the auto-snipers 0.035 + 0.005/m to 0.18, the SSG 08 0.02 + 0.003/m to 0.12, the Longshot 0.09 + 0.005/m
  to 0.22); moving and bloom on top, scoped unchanged; the crosshair's hip ring (`hipRingPixels`: the lateral
  spread at the pointer). The golden `gun-longshot` re-recorded (its five unscoped shots only)
  ([arsenal-hip](../tests/arsenal-hip.test.ts))
- [x] Aim punch: a hit jolts the victim's aim — a small decaying offset in the sim (away from the hit's side, by
  damage, halved by armour), so the next shots stray; the crosshair and the soldier's facing show it and settle in
  ~0.3 s; bots flinch under the same rule (`sim/punch.ts`: `Soldier.punch` added to the aim wherever the hands
  use it; the round's `AmmoDef.punch` per point of damage — handgun and SMG rounds 0.045°, buckshot 0.05°, rifles
  0.07°, snipers 0.08°: an AK body hit ~2.5°, a Glock's ~1.4° —, halved through armour, stacking to 6°; the way the
  round crosses the facing, a seeded side from dead ahead; a critically damped spring, 46 % left at 0.1 s, 3 % at
  0.3 s. The client replays it from `hit.punch` as each tracer lands (`client/shown-punch.ts`): the body's facing,
  the crosshair and the scope's circle turn with it) ([sim-aim-punch](../tests/sim-aim-punch.test.ts),
  [feel-punch-client](../tests/feel-punch-client.test.ts))
- [x] Tracers under canopies: a round at chest height passes under palm fronds, awnings and roofs — anything above it
  covers the tracer, as it covers soldiers (today the tracer is drawn over the palms' leaves)
  (the overhead layer, [tracks/overhead.md](tracks/overhead.md): palm crowns, awnings, lanterns and the roof layer
  are drawn after the particles under them — tracers, flashes, sparks, blood mist, smoke —, the particles above every
  canopy after it; grenades and shells in flight write their depth)
- [x] Idle breathing: a soldier standing still breathes — a slow chest rise, a slight weapon sway, now and then a
  small weight shift — millimetres, out of step between soldiers; cosmetic (the aim doesn't move)
  (`client/rig/breath.ts`: chest 4 mm and shoulders 3 mm more, 12–16 breaths a minute by the soldier's seed; the gun
  wanders under 0.35° and lifts with each breath; a weight shift of 12 mm every 8–12 s, a 10° glance once in 7–11 s;
  crouched slower and smaller, after a run faster and deeper for ~6 s; in 0.4 s after it stops, out at once when it
  moves, fires, reloads or switches. The rig now allocates nothing per frame: a live pose written in place)
  ([rig-breath](../tests/rig-breath.test.ts))
- [x] Bot difficulty: Easy / Normal / Hard / Expert in F1 › Bots (and `?difficulty=`): reaction time, aim error and
  tracking, spray control, awareness, utility; Normal is today's bots (`BOT_DIFFICULTIES`, data: reaction, turn
  rate, aim error and settling, tracking lag, bursts, pauses, recoil control, taps at range, hearing, pre-aiming,
  corner checks, HE grenades for Hard and Expert, strafing, crouching; `rules.botDifficulty`, per team
  `rules.teamBotDifficulty`; the golden master unchanged at Normal; median time to kill a still enemy at 8 m: Easy
  3.3 s, Normal 1.4 s, Hard 1.0 s, Expert 0.5 s)
- [x] Assists and K · A · D: an assist for 41+ damage to a victim someone else kills, or for flashing them (CS2's
  rules), tracked in the sim; the scoreboard shows kills, assists and deaths; the kill feed names the assister —
  a damage ledger per life in the sim (`sim/assists.ts`, every mode: enemies' hit points and solid whiteouts, emptied
  at every spawn and death); one assist to the other enemy who took the most off the victim, 41+, else a flash
  assist to whoever dosed the whiteout it died in (`StatusDef.assist`: 0.5), never the killer's own; none for a
  teamkill, a suicide or a death to the world; `Soldier.assists`, `death.assisterId` / `flashAssist`; the
  scoreboard's K · A · D; the feed's "Killer + Assister [icon] Victim", a small flashbang before a flash assister;
  the golden master unchanged (scenario `assists`)
- [x] Smoke stays out of walls (bug): a cloud fills the space it is in — over low cover, through doorways and round
  corners — but never through or over a wall or a tall block; its look is clipped at walls (no haze on wall tops or
  in the next corridor); sight follows the same shape — every area floods the tiles it can reach from its centre
  (`sim/areas/flood.ts`: octile steps, no corner cutting, never through or over a wall or a tall block), sight's dense
  spans leave out what lies outside the flood, and the frame carries it (`SmokeView.flood`, `uSmokeFloodA/B`) to the
  veil, the smoke's density and glow, the light rows and the eye's row, softly cut just before a wall's face; the puffs
  are cut there too (P5; scenario `areas-walls`: the GPU's eye row and the sim's sight agree from both sides)
- [x] Explosions stay out of walls (bug): a blast (HE, and every explosive payload after it) doesn't reach through a
  wall — damage, pushes, fire and debris, scorch, light — only along open lines and round a doorway's edge — one reach
  rule for the blow, the pushes and the hole in smoke (`blastReaches`: an open line, or one from eight points 0.4 m
  round it), so mines, rockets and shells inherit it; a blast's fire, smoke and dust start on its side of a wall and
  every soft quad and the scorch are cut at walls (`glsl/wall-cut.ts`); a low block still shields what lies low behind
  it (P5; the golden master's `grenade-yard` re-recorded: its last HE no longer carves two clouds past a wall)
- [x] Roofs and covers shown faintly (bug: today they are invisible, yet stop the rain and cast shadows): arcade
  roofs, covered floors and awnings are drawn as a faint, low-alpha layer — their frame and a hint of their surface,
  rain beading on them — so a player knows something is overhead; fainter over their own soldier; never hides the
  action under it
  (the roof layer, [tracks/overhead.md](tracks/overhead.md): every covered tile's roof at its height — the skin a hint
  of its floor's material (clay tiles, planks, tin, canvas), beams and the outline stronger, stronger still at night,
  cut away round the local soldier; the rain falls onto it, beads and splashes there, snow lies on it; awnings keep
  their canvas, bead and glow over a lantern)
- [x] Solid soldiers (F1 › Rules, on by default): soldiers can't walk through each other — they slide round one
  another; bots step aside or path round a teammate in the way; off, they pass through as before (`sim/separate.ts`:
  bodies were already circles to the mover; now `rules.solidSoldiers`, `?solid=0`, overlaps from spawns, portals and
  squeezes eased apart a step a tick instead of popping, and bots steer round a soldier they are closing on —
  `avoid`, keeping right head-on — before giving way; then a personal space: soldiers keep 0.8 m apart, the actor's
  `crowdRadius`, while walls, cover and rounds meet the 0.3 m body, and the one nearer a passing place gives way; 5 v 5
  for 3 × 3 min on each map: held up by a soldier once on Dust Valley and 4 times on Dust Yard, the longest 1.05 s:
  `bun tools/crowd.ts`)
- [x] The blast fireball (HE, satchel, AT mine) is overexposed and still drawn across walls (the deployables agent's
  finding): clip it at walls like the rest of a blast, and tone it down (every payload's fireball: fire — its balls,
  licks and heart flash — is cut at a wall at any height, over a wall's top only a thin lip, `glsl/wall-cut.ts`
  `fireCutNear`; its balls and licks never drift past a wall, above its top neither, `effects-blasts.ts`
  `fireWithin`; its ring on the floor is cut too; the balls burn orange with yellow hearts, not white; sizes per
  payload kept; test in `smoke-walls.test.ts`)
- [x] Moonlight (F1 › Light, 0–100 %, default today's night): scales the moon and the night sky's ambient (the day
  untouched, dusk and dawn blend; a faint starlight at 0, where lamps, flashlights, fires, flares and flashes carry
  the world; night vision amplifies a moonless night back to a full moon's picture). Fair: `rules.gloom` makes a
  dark-sight rule for everyone — bots, team sight, the fog of war — past 5 m on a moonless night (10 m at half) a
  soldier is seen only while lit (its flashlight, a muzzle flash, burning, a lamp's pool, a flare's or fire's light,
  someone's beam); night vision sees in the dark (`sim/dark-sight.ts`, `Soldier.lit`)
  ([sandbox-moonlight](../tests/sandbox-moonlight.test.ts))
- [x] Take control of any soldier (F1 › Bots › Take control): click a soldier on screen, enemy or ally, or pick one
  from the list; the body left becomes its team's bot, and everything local follows the new one — camera, HUD, radar
  and team sight, fog of war, name tags, kill feed, audio; "Back to <your name>" returns (`Sim.takeControl`, a
  sandbox action that moves the bot brain; `ui/take-control.ts`) ([sandbox-control](../tests/sandbox-control.test.ts))
- [x] No reloads (F1 › Rules, `?noreload=1`): magazines never run dry — a shot, a launch, a laser's cell, a
  chainsaw's fuel spend nothing (`spendRound`), heat and spin still apply
  ([sandbox-noreload](../tests/sandbox-noreload.test.ts))

### Phase 1 — Foundation (blocks phases 3–8)
- [x] F0 Design: `docs/design/foundation.md` — concrete interfaces, migration plan (work packages P0–P8), file layout
- [x] P0 Groundwork: registry helpers (`sim/registry.ts`), a golden-master event log of today's behaviour
  (`tests/golden/`: fifteen scripts, byte-for-byte logs), pure file splits (`death.ts`, `pickup.ts`, `grenade-hand.ts`)
- [x] F1 Sim entity store + kind registry + spatial hash (P1: `sim/world/` — dummies, grenades, weapons on the floor,
  racks and item spawns are entities on one store, stepping in phases; the sim's queries go through a 4 m hash;
  `placements.ts` turns item placements into item spawns)
- [x] F2 Damage model + status effects (burning, bleeding, gassed, blinded, deafened, dazed) + healing (P2:
  `sim/damage/` — `applyDamage` with damage types, resistance profiles, the damage hook, facing armour; statuses as
  data in the state, ticked in the status phase, with mods for movement, spread and bots; `heal`; the tile layer for
  breakable walls — every material unbreakable yet)
- [x] F3 Items v2: definitions + fire/use behaviours + ammo types + inventory by categories + weight; migrate the
  current 5 weapons and 3 grenades with identical behaviour
  - [x] P3a Items: definitions and behaviours (sim only) — `ITEMS`, `CATEGORIES`, `AMMO` (`src/sim/content/`),
    today's eight as definitions (`WEAPONS` a view of them), the trigger gate and the hitscan, melee, throw and zoom
    behaviours (`src/sim/items/`), `stepHands`, `Wielder`; the golden master unchanged byte for byte
  - [x] P3b The inventory by categories: item instances (`src/sim/items/inventory.ts`: their own uids, a gun keeps
    its magazine and uid on the floor), keys 1–7 by category (5–7 for heavy weapons, deployables, consumables), belts
    (the grenades: 4 again for the next kind), the wheel and Q over categories, `give` (`Sim.give`); the HUD's key
    strip and belts; the golden master unchanged byte for byte
  - [x] P3c Weight (an 8 kg allowance: today's speeds kept, heavier is slower), the bots' item hints
    (`ItemDef.bot`: the weapon choice runs over everything carried), `Command.aimZ` / `item` / `equip` / `seat` and
    `BUTTON.Gadget` (V), one vertical aim (a given aim point, else chest to chest), and the mechanics every later item
    is data for — bursts, charges, spin-up, heat and overheat (the HUD's heat bar), fire modes and the `toggle`
    behaviour, worn equipment toggled by `Command.equip` (a gas mask's immunity, night vision's doses, batteries),
    regen, `consume`, `deploy`, `detonate` — each proven by test-only items; the golden master unchanged byte for
    byte
- [x] F4 Projectile framework (P4: `src/sim/projectiles/` — `PROJECTILES` (content: HE, flash and smoke as three
  definitions with every number the grenade code had), `MOTIONS` (bounce: today's grenade physics; ballistic: gravity
  and drag solved exactly, a skip; rocket: a motor to its top speed with a little wobble, the client's smoke-trail
  hook) and `PAYLOADS` (blast, flashbang, area, none — for the mines, satchels, barrels and wrecks to come too); each
  tick's path swept against the world and the bodies in the way (no tunnelling at 150 m/s), arming (a dud before),
  impact and proximity triggers, the launcher behaviour (the trigger gate, then what the ammunition names, level or at a
  pitch solved to come down on the aim point: a 40 mm's low arc, a mortar's high one), `launch` and `incoming` events;
  a plain look for what has none and the `proj-test` scenario; proven with test-only rockets, 40 mm rounds and mortar
  shells; the golden master byte for byte, the grenade scenarios as they were (foundation §5.2 P4)
- [x] F5 Area framework (fire, gas, smoke) with wind and interactions (P5: `src/sim/areas/` — one `area` entity kind
  and `AREAS` (`content/areas.ts`): smoke (every number the grenade code had; `state.smokes` became
  `world.sightBlockers()`), a Molotov's burning `fire` (it lies on the floor where it broke, burns whoever stands in
  it, creeps on planks and earth), `fire-patch`es, a toxic `gas` rolling on the wind (`gassed` unless masked), a
  `flare` (by night it shows its thrower's enemies near it) and a mode's `zone`; every area floods the space it is in,
  never through a wall; statuses dosed and credited, friendly fire deciding; smoke smothers fire (CS2); rain and a wet
  ground damp it (`rules.rain`, `wet`, `dark`); `area` / `areaEnd` events; the looks (`client/looks/area-looks.ts`,
  the `areas` system: a pool's fuel and its flames in slices with smoke rising, the gas's wisps, the flare's red core,
  sparks, smoke and light); recipes for the Molotov, gas grenade, flamethrower and flare in foundation §5.2 P5; the
  golden master byte for byte but the one wall re-record; scenarios `areas`, `areas-look`, `areas-walls`,
  `areas-perf`)
- [x] F6 Team registry (N teams) + `GameMode` interface; Sandbox as the first mode
  - [x] P6a Teams: `TEAMS` (raiders, task force; `src/sim/content/teams.ts`) and the teams in play,
    `state.teams`, with a relation matrix, `state.relations` (allies, enemies, neutral; a team hostile to itself is a
    free-for-all): every friend-or-foe rule — friendly fire, blasts, the bots' sight and hearing, scoring, team
    sight — and the client's (the fog of war, tags, the radar's friends, the effects) asks it (`src/sim/teams/`);
    spawns by a team's spawn group; the team looks (`TEAM_LOOKS`: colours, ring, the soldier palette's rows) dress any
    number of teams — the scoreboard, the kill feed, the radar, the panel's bots per team; `?teams=`, `?ffa`. Proven
    with a test-only third team and a free-for-all (tests; `teams-three`, `teams-ffa`); the default sandbox, the
    golden master and the stills unchanged (foundation §5.2 P6a)
  - [x] P6b Game modes: `GameModeDef`, `MODES`, `ACTORS`, `state.mode`; Sandbox as the first mode — a sim is made
    with its mode (`new Sim(map, { mode })`, the Sandbox by default: today's loadout, spawning, respawn and scoring
    moved behind the interface, the golden master byte for byte), which gives its teams and relations, rules,
    loadouts, spawn points, respawn delays, scoring, what a death leaves, its own state and clock, and may freeze
    play (`src/sim/teams/modes.ts`); `ACTORS` (`soldier`: the crouch round's heights and speeds, radius, hit points,
    speed, profile) and `Soldier.actor` (its team's); the mode HUD — one generic model (a match bar, a leaderboard,
    the end banner) that every mode's HUD fills (`MODE_HUDS`, `ui/mode-hud.ts`); `?mode=`, `?limit=`, `?minutes=`,
    the panel's Mode group. Two real modes delivered early (from "later"): **Team Deathmatch** (`?mode=tdm`: team
    scores to 25 or 10 minutes, respawns, the end banner, the next match after an intermission) and **Deathmatch**
    (`?mode=dm`: everyone on their own, spawns away from the others, a leaderboard, first to 15) (foundation §5.2 P6b;
    scenarios `modes-tdm`, `modes-dm`)
- [x] F7 Client presentation registries: parametric gun/item models, hold styles, fire-effect styles, sound recipes,
  HUD icons; entity-kind renderers
  - [x] P7a Looks: `ITEM_LOOKS` and `ICONS` (`src/client/looks/`) — today's eight dressed in looks (model, hold and
    its offset, reload and cycle styles, fire style, the gun's flash, casing, kick and exit wound, the grenade's
    size and arc, the sound look with each gun's shot voice, the icon); events name items by id; the effects, the
    audio, the rig (holds, reload and cycle keys from the model's anchors), the HUD and the kill feed read an item's
    look, never its id (a lint test holds it); a test-only gun that is only data fires, reloads, switches, drops and
    is drawn, heard and shown in the kill feed; the golden master, the pose tests and the stills unchanged, the WAV
    catalog the same samples. A new gun is a definition, a look and a model (foundation §5.2 P7a)
  - [x] P7b The model atlas: a model is plain data — primitive parts (box, tube, ball, disc, ring, cluster; flat or
    solid; custom GLSL as the escape hatch) with materials, surface patterns and animations — packed into one texture
    and drawn by one GLSL loop, in the soldiers' hands and on the floor (`src/client/looks/`, `render/model-atlas.ts`,
    `render/glsl/model*.ts`); today's five weapons and three grenades ported to parts (a gun on the floor lies on its
    side and shows its profile), the originals kept a line away; the format ready for vehicles and emplacements (a
    hull, wheels, a turret turning about its pivot, a gun pitching with it, lights: `show-turret`). Scenarios
    `models`, `arsenal`, `arsenal-perf`.
  - [x] P7c Entity renderers: the world's entities drawn by kind (`src/client/renderers/`: one renderer per kind in
    per-track lists, `ENTITY_RENDERERS`; the `entities` client system walks the world, interpolates, applies the fog
    of war once and drops what a renderer keeps per entity with its entity): training dummies and weapons on the floor
    as before; a rack's gun is its item's model lying on the rack, and an empty rack shows empty until it refills;
    thrown grenades are their items' models — tumbling end over end in flight, dropping onto their side as they land,
    rolling across their path or lying flat where they flopped, settling from one pose to the next — with their
    footprints cast along the sun, and a smoke grenade's canister lies under its cloud as it came to rest; what flies
    without a model is a plain shell. The effects keep the arc, the trails and the glints. Scenarios `renderers`,
    `renderers-perf` (foundation §5.2 P7c, with the recipe for drawing a new entity kind)
  - [x] P7d Status looks and the shared channel bar: each status looks, sounds and shows as its look says
    (`STATUS_LOOKS`, `client/looks/status-looks.ts`) — burning: flames licking up the body, smoke and embers off it,
    a flickering light round it, the crackle, a hot flickering edge on the local screen; bleeding: drips that land as
    blood and a trail of drops behind a body on the move, the heart thudding at low health, the edges throbbing red
    with it; gassed: a sickly haze round the body, a cough, and on screen a yellow-green cast, a blur and tears;
    mending: a soft green ring and motes; dazed: the body reeling; blinded and deafened as they were — and a HUD row
    of their icons over the health, each ringed by its time left (a wound's stacks beside it). One channel dial for
    every channelled action (`ui/channel-bar.ts`, read from `Soldier.busy`: a mine or a defusal shows by itself): an
    amber ring round the item's icon under the soldier, the action's name and the seconds left, a flare when done,
    red with why when broken ("Moved — hold still", "Hit — interrupted") (foundation §5.2 P7d; scenarios
    `equipment-status`, `equipment-kit`)
- [ ] F8 Hook layer over sim events (pre/post step, damage, spawn/death, item use)

### Phase 2 — A much bigger map (can start now, in parallel)
- [x] "Dust Valley", the default map (`?map=dust-yard` for the old one): 192 × 128 m, eight times Dust Yard, a desert
  valley between rock ridges. The task force's base in the west (motor pool with painted bays, helipad, MG bastions,
  mortar pits, drone station), the raiders' walled town in the east (bazaar, plaza, old courtyard, tunnel, mortar
  yard, armoury), 150 m apart; the highway through a checkpoint and a crossroads, the north road through a village
  and its mosque, a track past a walled villa, ruins, an oasis, rock outcrops, a wadi. Built as data by the map
  builder (`src/maps/builder`: layers + shapes → the parser's `MapDef`, the seed of the editor). 34 typed placements
  (`sim/map-placements.ts`: 2 tanks, 3 Humvees, 5 pickups, 3 cars, 9 MG nests, 3 mortars, 2 drone stations, 7 items)
  and a connected road graph (19 nodes, 20 edges, 6–10 m wide, room to turn a tank at every junction). New
  materials: asphalt with painted lines, concrete, gravel, natural rock, painted bays; street lamps. The radar zooms
  (M: near, far, whole map) and draws roads and placements. Bots patrol it (a 4 v 4 soak). At 1080p it costs about
  what Dust Yard does: GPU 1.7–2.3 ms a frame (scene 1.3–1.4 ms v 0.9–1.3), JS 0.8–1.0 ms a frame (v 0.9–1.3),
  measured with `valley-perf` on a shared GPU.
- [ ] Draw what the placements stand for once it exists (vehicles, emplacements, the drone station; Phases 7–8): until
  then they show on the radar and in the tests only. The emplacements are drawn and manned now (Phase 7); the vehicles
  and the drone station wait for theirs.

### Phase 3 — Guns (CS2-style arsenal)
- [x] Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver — CS2's
  damage, rates, magazines, reloads, draw and run speeds (4.88 m/s; the Deagle 4.76, the R8 4.64), calibres (9 mm,
  .45, .357 SIG, 5.7, .50 AE, .44 Magnum), range modifiers as falloff per 10 m, its armour penetration
  (`armourPierce`: through kevlar the Five-SeveN and the Tec-9 kill in four body rounds, a Glock in eight). A body's
  centre is this game's headshot: the Desert Eagle (86) kills with one centre hit within 10 m and two body hits to
  27 m; the R8 (86, falloff 0.92) one centre hit to 15 m, but its hammer comes back for 0.4 s before each aimed round
  (a charge that goes off as it fills, the model's hammer drawn back with it, its click) — Alt fans it, a round a
  quarter second, wide and wild. The USP-S kills in three body rounds to any range, suppressed (a spark of a flash, no
  light, a faint tracer, a cough 10 dB under a Glock, bots hear it within 10 m); Alt screws its can off or on over
  1.5 s (the off hand turning it, carrying it to and from the pouch; bare: a .45's flash and bark, wider, harder
  kicking; drawn without the can, dropped without it). The Glock's selector on Alt (bursts of three at 1100 rpm, a
  half-second's rest). The CZ75-Auto sprays twelve in 1.2 s; the Tec-9 spams, steady on the move. Every pistol a
  learnable recoil pattern with seeded jitter and the Sidearm's spam penalty (`perShot` bloom); bot hints. Models of
  parts at real proportions: the Glock's boxy slide on a polymer frame, the USP-S's long ribbed can, the P2000's
  chamfered nose and hammer, the P250's slanted nose on a grey grip module, the Five-SeveN's slim slide over a flat
  dark earth frame, the Tec-9's vented shroud and magazine ahead of the guard (the off hand holds it), the CZ75-Auto's
  compensator and spare magazine (held likewise), the stainless Desert Eagle's railed triangular barrel, the R8's
  fluted steel cylinder ahead of the hand, top rail and walnut grip. Each its own flash, kick, brass (the 5.7's
  long and pale; none from the R8, whose cylinder reload — muzzle up, swung out, the eight empties spilling, a
  speedloader, snapped shut — dumps them) and voice (the Five-SeveN's whip, the Tec-9's crackle, the Deagle's boom,
  the R8's double crack), icon, and the HUD names the mode (`ItemMode.label`: the chip after the name, "BURST"). The looks follow
  a gun's mode (`ItemLook.modes`, `lookOf(item, mode)`: shots say theirs) — the M4A1-S uses them too
  ([arsenal-pistols](../tests/arsenal-pistols.test.ts),
  [arsenal-pistols-mechanics](../tests/arsenal-pistols-mechanics.test.ts),
  [arsenal-pistols-looks](../tests/arsenal-pistols-looks.test.ts), scenario `arsenal-pistols`)
- [x] SMGs: MAC-10, MP9, MP7, MP5-SD, UMP-45, P90, PP-Bizon — CS2's damage, rates, magazines and reloads, speeds
  from its units and range modifiers at the rifles' scale, after 4 m of full damage: deadly close (a spray kills
  within 0.3 s at 4 m; running at full speed each kills faster than the Carbine at 8 m — a third of a rifle's moving
  penalty), weak far (first rounds true but in a cone 5–9× a rifle's, patterns that start slow and then walk a spray
  off, 7–9 body rounds by 30 m where the Carbine needs 4; its bursts win there). CS2's armour penetration
  (`armourPierce`): through kevlar the MP7's 4.6 mm and the P90's 5.7 kill in six body rounds, the MP9 and the Bizon
  in seven. The UMP-45 kills in three .45 rounds up close, the MAC-10's spray swings hardest, the MP5-SD's barely:
  it is suppressed — the suppressed style, a pinprick flash, no light, a faint tracer and never a bright one, a
  whisper 11 dB under the Carbine, heard by bots only within 10 m (`SENSES.hearSilenced`: any silenced gun). Bot
  hints: they close in to ~10 m and keep the SMG, not the sidearm, at 30 m; one of each lies on Dust Valley (the
  MAC-10 in the bazaar, the P90 in the tunnel, the MP9 in the command post …). Models: the MAC-10's steel box,
  strap and wire stock, the MP9's tan two-tone and two grips, the MP7's rail
  and sloped nose, the MP5-SD's fat can and drum sight, the UMP-45's grey box and smoked straight magazine, the
  P90's wedge shell, thumbhole and smoked top magazine showing its brass (its reload lifts it off the top: a well
  over the bore is worked from above), the Bizon's olive helix under the barrel; each its own voice (the MAC-10's
  buzz, the UMP-45's thump) and icon ([sim-smgs](../tests/sim-smgs.test.ts),
  [sim-smgs-feel](../tests/sim-smgs-feel.test.ts), [looks-smgs](../tests/looks-smgs.test.ts), scenario `arsenal-smgs`)
- [x] Shotguns: Nova, XM1014, Sawed-Off, MAG-7 — CS2's pellets, rates, magazines and speeds in the Scattergun's
  terms (full damage to a falloff start, then gone fast): one still shot kills unarmoured to 5 m (Nova, 9 × 13),
  3.5 m (XM1014, 6 × 16 at 171 rpm: two quick ones to 6 m), 3.5 m (Sawed-Off, 8 × 18, the widest cone, nothing past
  12 m), 5.5 m (MAG-7, 8 × 15, the tightest, a 5-round box swapped whole); CS2's armour penetration (the MAG-7
  and the Sawed-Off still kill armoured with one close in, the Nova and the XM1014 take two); pumps rack after every shot, tubes load
  shell by shell; wide bursts of flame (`GunLook.burst`), red, black and green hulls, each pump its own tone
  (`SoundLook.cycleTone`); models: a polymer Nova, the XM1014's gas pistons, a bird's-head Sawed-Off with its shell
  saddle, the MAG-7's box in its grip ([arsenal-shotguns](../tests/arsenal-shotguns.test.ts), scenarios
  `arsenal-long`, `arsenal-shotguns`)
- [x] Rifles: Galil AR, FAMAS, AK-47, M4A4, M4A1-S, SG 553, AUG, FN F2000 — CS2's damage, rates, magazines,
  reserves and reloads, speeds from its units (225 → the Carbine's 4.7 m/s), its range modifiers at this game's
  scale (^1.34: the M4A4's 0.97 is the Carbine's 0.96 per 10 m), loaded weights, CS2's armour penetration
  (`armourPierce`): unarmoured the AK and the M4A1-S kill in three body rounds (0.2 s), the rest in four; through
  100 kevlar CS2's armoured chest shots (AK, M4A1-S, SG 553, AUG 4; M4A4, Galil, FAMAS 5), the AK's centre hits
  still three; the AK keeps its three-round kill to 26 m, the M4A1-S to its range, the FAMAS falls to five by 40 m.
  Each a learnable sway a magazine long (`sway`: the climb of CS2's sprays as a drift, then its swings; the AK's the
  widest, the M4A1-S's the softest) with seeded jitter; first-shot accuracy in CS2's order. The FAMAS's selector on
  Alt (three-round bursts, tight); the SG 553 and the AUG scope on Alt; the M4A1-S suppressed as it comes (a faint
  trace, bots hear it within 10 m) and its can screwed off or on over 1.5 s (bare: an M4's flash and bark, less
  reach, more kick; drawn without the can). Bot hints (the AK's bursts short, the scoped rifles opening fire from
  78 m). Models of parts: the AK's walnut, stamped receiver and banana magazine, the M4A4's quad rail, foregrip and A2
  sight, the M4A1-S's slim handguard and long can, the Galil's skeleton stock, bent handle and sight tower, the
  FAMAS's carrying handle and folded bipod, the SG 553's amber magazine and scope on rings, the AUG's green shell,
  loop guard and foregrip, the F2000's sculpted sand shell, optic and forward chute; each its own flash, casings (the
  AK's steel), voice (the AK's harsh doubled crack, the M4A4's bark, the M4A1-S's thump) and icon; on Dust Valley's
  racks and item spawns ([sim-rifles](../tests/sim-rifles.test.ts), [looks-rifles](../tests/looks-rifles.test.ts),
  scenarios `arsenal-rifles`, `arsenal-rifles-perf`: the entities pass 0.35 ms at play zoom with six rifles in hand
  and twelve on the floor, as with the Carbine's port)
- [x] Snipers: SSG 08, AWP, G3SG1, SCAR-20 — CS2's damage (the game's scale is CS2's), rates, magazines, reloads
  and speeds; two scope levels each. The AWP (115, .338, 4.4 m/s, 6.5 kg) kills unarmoured through the centre at
  any range and through the body to 110 m, a graze does not; the SSG 08 (88, .308, 4.76 m/s, forgiving on the move)
  through the centre out to 35 m; the auto-snipers (80, 7.62 × 51, 240 rpm) are a two-tap. Against kevlar, CS2's armour penetration
  (`armourPierce`): the AWP's 97.5 % still kills through the body, the SSG 08 and the auto-snipers take two. A scope that slows (`ZoomAction.speed`, CS2's scoped speeds): the AWP keeps
  half its speed scoped, the auto-snipers 0.56, the SSG 08 all of it; running scoped still spoils the aim. Bolt-actions work their bolt (a light one and a heavy one: `cycleTone`) and
  reload by it; the G3's reload ends in the HK slap far forward on its cocking tube. Long flashes, bright tracers,
  the AWP's thunder; models: the AWP's thumbhole stock, monopod and big scope, the SSG's skeleton stock and thin
  barrel, the G3's classic lines and drum sight, the SCAR's railed flat-dark-earth upper
  ([arsenal-snipers](../tests/arsenal-snipers.test.ts), scenarios `arsenal-long`, `arsenal-snipers`)
- [x] Heavy: M249, Negev, M134 minigun — the machine guns CS2's (damage 32 / 35, 750 / 800 rpm, belts of 100 / 150
  with 200 / 300 spare, 5.7 s belt reloads, 195 / 150 units, range modifier 0.97, armour penetration 80 / 71 %, 5.56 /
  7.62 NATO) through the families' one conversion (`content/arsenal/cs2.ts`: the rifles and SMGs import it too), their
  real weights loaded (8.5 / 10.5 kg: 4.0 / 3.3 m/s with the kit, a rifle 4.7); heavy on the move, but a bloom that
  stops early, so planted or crouched a belt keeps landing round a spot; the Negev's spray wild for ten rounds, then a
  laser (`SpreadDef.tighten`: a tenth of its cone, its kick flat). The M134 (the heavy category, key 5) spins up for
  0.7 s on Fire or Alt (Alt spins it without firing) and fires only at full spin: a round every tick (3,840 rpm, the
  64 Hz brrrt; every second a tracer), 18 damage, 7.62 NATO; it overheats after 6.9 s of continuous fire (440 rounds)
  and locks while it cools (~2.9 s; the HUD's heat bar); hip only, a wide cone that narrows to 70 % while held; 18 kg:
  2.7 m/s. Unarmoured the Negev kills in three body rounds (0.15 s), the M249 in four (0.24 s), the spun minigun in six
  (0.08 s, if they land); through kevlar both machine guns in four. Bots fire long bursts, keep firing where a foe
  ducked out of sight (`BotHints.suppress`), keep a minigun spinning while they expect contact (`prespin`), and treat
  an overheated gun as empty. Models of parts: the M249's olive pouch off the left, railed feed cover, perforated heat
  shield, carry handle and folded bipod; the Negev's skeletal stock, big black box, big handle and long barrel; the
  M134's six barrels (they spin with it: `client/barrels.ts`), motor, delinker and carry handle, and the ammo pack its
  gunner wears with a feed chute to the gun (`ItemLook.pack`, `ModelDef.hose`); feed covers rise in the belt reload
  (anim `lid`), barrels glow a dull red brightening to orange (anim `heat`; spinning ones too) and smoke after long
  bursts, an overheat bursts into steam. Holds `lmg` (low on the sling) and `hip`; the `belt-box` reload; belts throw
  their links (`GunLook.links`); the `minigun` fire style (a flame every round, its light every third, brass every
  second, only its tracers streak: `FireStyle.every`). Voices: the M249's rattle, the Negev's heavier chug, a feed
  cover's clack; the minigun's loops (`audio/spin-loops.ts`: the motor's whine up and down, the buzz-saw roar pulsed
  at 64 Hz, the brass raining) and its overheat's hiss. On Dust Valley: the M249 in the checkpoint's MG nest, the Negev
  in the town gate's, the M134 on the compound's forecourt ([arsenal-heavy](../tests/arsenal-heavy.test.ts),
  [looks-heavy](../tests/looks-heavy.test.ts), scenario `arsenal-heavy`)
- [x] Sandbox "give weapon" loadout picker; racks and spawns for the new guns — the F1 panel's Give group
  (`ui/give-picker.ts`): every item from `ITEMS` by family (by tag, else category; a family's new guns show up by
  themselves), icon and name, a click gives it through `Sim.give` (the one in hand lit), Refill ammo through the new
  silent sandbox action `Sim.refill` (magazines and reserves full, used-up grenades back); racks hold any item
  (`ItemId`, no longer the legacy `GunId`) and Dust Valley's hold the families' guns ([ui-give](../tests/ui-give.test.ts))
- [x] Arsenal polish (the family agents' leftovers): one CS2 conversion for every family (`arsenal/cs2.ts`: run speed
  5 − 0.012 × (250 − u), falloff r^1.34 per 10 m — the pistols, the snipers and the shotguns' speeds moved onto it: the
  AWP 4.4 m/s, a pistol 4.88; every gun held to CS2's numbers through it); guns lying on rippled sand rest on it, crisp:
  the heat haze (the noon shimmer, a fire's, a blast's) shimmers the ground only — the shock pass keeps it apart from
  the rings, and the scene's alpha is the coverage of what is drawn over the world, so guns, bodies, grenades and
  props stay still and whole; the HUD icon follows the gun's mode (`ModeLook.icon`: the USP-S and the M4A1-S bare);
  `ItemLook.rack` removed; the R8's cylinder turns a chamber a shot (with the hammer, or just after a fanned shot:
  `client/barrels.ts`) and swings out on its crane in a reload (the atlas's `crane` channel, `ModelDef.crane`); bolt
  and pump timings per gun, from its cycle (`client/looks/cycle.ts`: the AWP's heavy bolt, the SSG 08's quicker one, a
  Nova's pump, their sounds and casings in time with the hands); the two suppressors screw on in the same 1.5 s; a
  spin gauge beside the heat bar for anything that spins up (the M134); a gun's mode change called out under the
  crosshair with its icon ("BURST", "SUPPRESSOR OFF": `ui/mode-callout.ts`), every mode labelled and the HUD's chip
  its label, the can's channel named on the dial ("Removing suppressor"), a firmer selector click and a can turning
  on its thread ([arsenal-cs2](../tests/arsenal-cs2.test.ts), [looks-mode-icons](../tests/looks-mode-icons.test.ts),
  [looks-cycle](../tests/looks-cycle.test.ts), [arsenal-r8-cylinder](../tests/arsenal-r8-cylinder.test.ts),
  [ui-mode-callout](../tests/ui-mode-callout.test.ts))

### Phase 4 — Melee and special weapons
- [x] Machete · chainsaw (continuous, revving) — data (`content/melee.ts`) and the melee behaviour, no per-id code.
  The **machete** slashes a 120° arc 1.35 m past a body's edge and cleaves (every body in it: `MeleeAction.cleave`),
  90 of the new `blade` damage type (twice the knife's slash), which bleeds (0.02 stacks a point); Alt raises it (a
  0.3 s wind-up: a committed channel, `windup`) and chops straight ahead for 130 (twice the knife's stab) and a daze. The **chainsaw** revs up under the throttle (spin,
  fed by its tank: `SpinDef.fuel`) and then cuts everything within 1.2 m every 1/16 s through the trigger gate (12 a
  pulse of `blade`: ~192 a second, bleeding; a high two-stroke whine that screams under throttle), a unit of fuel a pulse (100 in the tank, 6 s of cutting; a reload
  refuels it from a gas can); 7 kg, 4.35 m/s, it turns at 3.2 rad/s (`ItemDef.turnRate`), and bots hear it from 55 m
  (`MeleeAction.heard`); bots take it up within 7 m of a foe and charge in revving (`BotHints.charge`). Looks: the
  machete's blackened latin blade and walnut grip, a bright band streaming off its edge as it swings, the chop raised
  over the head; the chainsaw's orange two-stroke with its chain running round the bar (the `chain` animation channel,
  driven through barrels.ts), low in both hands, the arms buzzing with it, blue-grey exhaust, sparks off walls, a
  spray and red mist off bodies, the can over its cap as it refuels. Sounds: the machete's shing, sweep, chop and wet
  hits; the saw's engine loop (a putter idling, a howl and the chain's scream under throttle, bogging and chattering
  as it bites: `audio/engine-loops.ts`) ([sim-melee](../tests/sim-melee.test.ts), scenario `melee`)
- [x] Laser rifle (beam, heat, burns, light) — a heavy item (key 5, `content/laser.ts`) whose Fire is the `beam`
  behaviour (`sim/items/beam.ts`): a line under the one line rule every tick while held, stopped by walls, the floor,
  the first body and a raised shield's plate, on through linked portals (`beam` events); 6 a pulse, 16 pulses a second
  (an unarmoured kill in about a second, 1.2 s through kevlar), a `burning` dose after 0.35 s on one body, no cone
  but a wander on the run; heat locks it after 3.5 s of beam (2.3 s lockout), the energy cell is its magazine (5 s of
  beam, a 2.6 s swap). Bots fight with it, hear it hum within 20 m and let it cool before it locks
  (`BotHints.cool`). The look (`client/systems/beams.ts`): an emerald glow round a white-hot emissive core (new
  particle kinds), a LINE LIGHT along it (`LightView.line`, `glsl/common.ts` `lightFrom`: every light loop — surfaces,
  smoke, mist, rain — lights from a beam's nearest point) so it lights the floor and walls along its length and glows
  in smoke and mist, the emitter's glow, a splash light where it strikes, molten spots cooling to scorch (face
  decals), sparks, dripping slag, the side vent's steam jet on an overheat; the model (a graphite shell, the cell on
  the stock, a finned heat sink glowing with heat, focusing coils, the emitter's lens), its icon; its loops (a hum
  charging up, a crackle, a sizzle where it burns: `audio/beam-loops.ts`) and the vent's blast
  ([sim-laser](../tests/sim-laser.test.ts), scenario `laser`). Not done: a charged pulse on Alt; the GPU cost unmeasured
- [x] Flamethrower (stream, burning, fire patches) — the M2 (`content/fire-gas.ts`, heavy, key 5, 17 kg): Fire held
  pours burning fuel sixteen pulses a second (the `stream` behaviour, `sim/items/stream.ts`): five rays arced over a
  narrow cone (`stream-arc.ts`: bowed up half a metre, coming down where the cursor is on the floor, 3–9.5 m out),
  stopped by the first wall, post, roof, floor or body (friends pass it with friendly fire off); whoever it reaches
  takes 3 fire a pulse and `burning` 3; where it comes down a `fire-patch` starts (never within a patch's radius of
  its own). A 160-unit tank (10 s), one spare, a 5.5 s refill. Bots take it up over their rifle within 7 m
  (`BotHints.close`). Looks: the wand at the hip with its tanks on the back and the hose, the pilot light and the
  igniter glowing; the stream drawn blob by blob along the sim's arc (`client/systems/stream-fx.ts`, `stream-blobs.ts`,
  lit kind `Stream`: turbulent licks cooling to black smoke at their rims), bending like a hose's as it sweeps,
  splashing and climbing walls, its smoke, burning drops, scorch and wall soot, a flickering shadowed light, heat
  haze. Sounds: the pilot's hiss, the roar and crackle while it pours, a whump as it catches and a sputtering tail
  (`audio/fire-loops.ts`, `synth-fire.ts`) ([sim-flamethrower](../tests/sim-flamethrower.test.ts), scenario `fire-gas`)
- [x] Portal gun (portals on walls; soldiers, projectiles and grenades pass through) — blue on Fire, orange on Alt,
  one pair each, on wall faces with room for the opening (else the bolt fizzles); soldiers, grenades, rockets and
  bolts go through with their velocity and facing turned, rounds fly on out of the other end (3 hops), sight and
  sound carry through (one rule for the fog of war, team sight and bots), and each end shows a live window on the
  floor of the view round the other end. Trails, tracers and poses break at the one `transit` signal
  ([tracks/portal.md](tracks/portal.md); tests `sim-portals*`, `portal-client`, `portal-teleport`; scenarios `portal`,
  `portal-through`)
- [x] Riot shield (blocks bullets from the front, pistol only, bash) — CS 1.6's tactical shield: a primary (key 1,
  `ItemDef.shield`: data) held on the left arm with the sidearm in the right hand (`pair`; none: the shield alone,
  Fire bashes). Right click swings it between two stances over 0.3 s (its modes' `plate`, a toggle's channel): **in
  front** — a plate 0.45 m out covering 110°, from the shins (0.3 m) to the top of the body standing and all of a
  crouched one; the pistol cannot fire (a trigger pulled behind it flashes SHIELD UP); 80 % pace — and **aside**, at
  the left flank, covering a little of it; the pistol fires as ever; 95 %. The HUD's mode callout and chip say SHIELD
  UP / SHIELD ASIDE. V bashes in either stance (a 7.5 m/s shove and a daze). Anything else in hand (key 2: the pistol
  alone, its own right click back) slings it on the back, where it stops rounds from behind. A rifle taken up swaps
  it out onto the floor, as any primary. Rounds meet the plate in their line under the one line rule and stop on it
  (`plateAlong`: the tracer ends on the plate), blades and fists from where it stands land on it, a blast from its
  side gets 40 % through, everything from the open sides gets through. It takes 650 and shatters (the `block` event,
  `broke`). Bots walk straight in behind it, swing it aside to fire their pistol when they have the shot and back in
  front when they have none, and bash up close. Looks: clear polycarbonate leaning back (its face and "RIOT" stencil
  read from above), a black rubber rim, a viewport; a splat or a star crack left on the plate where each round
  struck, sparks and a puff off it, shards when it breaks; the arm on its grip, the swing aside, the pistol past its
  edge, the plate thrust out in a bash, slung on the back. Sounds: rounds' thunk and ping, a shell's spatter, a
  blade's scrape, the crack and crash of it breaking, the bash, its straps as it swings
  ([sim-shield](../tests/sim-shield.test.ts), scenario `melee`)
- [x] Taser — an X26-style sidearm (key 2, `content/taser.ts`), data on the frameworks: its cartridge is its magazine
  (one loaded, three spare, a 2 s swap at the front: the `cartridge` reload); Fire launches the probes (a projectile at
  55 m/s, level) on 5.6 m of wire (`ProjectileDef.tether`: the wire's end stops them dead and they drop, spent), going
  off only on a body (trigger `body`; a wall or the floor: they drop there) — they reach about 6 m. The `stun` payload
  puts 5 of the new `shock` damage type (no kevlar stops it) into the body and doses the new `stunned` 3 s: a status
  that `holds` its bearer (`Sim.stepHeld`: down on its knees, braking to a stop, no steering, turning or hands — their
  timers wait, a pinned grenade stays in hand), `blocks` a second stun while it runs, and leaves it `numb` 2.5 s as it
  fades (`then`; numb blocks stuns too): nobody is chain-stunned. A raised shield's plate takes the probes. Alt is a
  drive stun (`MeleeAction.stun`: arm's reach, 3 and 1.5 s, 2 s between two, no cartridge needed). A `tase` event
  says where the current went in and for how long. Bots take it up over their guns against a foe within 6 m the stun
  can still take, fire, and finish it with their guns or knife (`BotHints.stuns`, `sim/bot-stun.ts`). Looks: the
  yellow-and-black X26 (its black ribbed cartridge, red laser and LED lenses, the CID screen), in hand and on the
  floor; the probes flying on two thin lacquered wires (a new lit `Wire` particle kind) from the cartridge's face,
  sagging to the body they struck while the current runs, lying slack on the floor a while once they drop; a blue-white
  spark, a breath of nitrogen and the cartridge's confetti tags at each shot; the stunned body crackling with arcs,
  spitting sparks, throwing a flickering blue light (the `shock` status look), its rig kneeling, arched rigid, fists
  clenched, shaking with the pulses (`rig/shock.ts`); the drive stun jabbed out in both hands; the spent cartridge
  dropped at the bay; tased yourself, the view shakes. Sounds: the cartridge's pop, the clack-clack-clack of the
  current (19 pulses a second) while the stun lasts, the drive stun's arc (`audio/synth-taser.ts`); its kill-feed icon
  and the HUD's Stunned and Numb chips ([sim-taser](../tests/sim-taser.test.ts))

### Phase 5 — Explosives, throwables, deployables
- [x] RPG (rocket, smoke trail, backblast; anti-tank) · grenade launcher (40 mm impact grenades) — as data on P4's
  projectiles (`content/arsenal/launchers.ts`): the **RPG-7** (heavy, key 5, 7 kg; one PG-7V in the tube, two spare,
  a 3 s reload at the muzzle: the rocket fetched off the back and pushed in, the hammer cocked) fires a rocket on the
  rocket motion — 35 m/s out of the tube, its motor to 125 m/s in half a second, a slight wobble, its fins holding it
  up against 0.9 of gravity (`ThrustDef.lift`: fired level at chest height it meets nothing of the floor within
  30 m) — armed after 2 m (point-blank a dud that drops), self-destructing after 4.5 s, and on impact a big anti-tank
  blast (150 out to 5.5 m, penetration 0.95: it beats a tank's side; full damage to the wall tiles it reaches, for
  when walls break). Its **backblast** is real (`sim/items/backblast.ts`): a 6 m cone of hot gas behind the tube
  that hurts, shoves and deafens whoever stands in it — teammates as friendly fire allows (shoved either way) —,
  shielded by walls, and a wall within 3 m behind throws it back at the shooter (up to 55 and a shove forward; low
  cover under the tube does not). The **M32 MGL** (heavy, 6 kg; a six-round cylinder, semi-automatic, loaded a round
  at a time — a press with a round in cuts the reload short and fires) lobs 40 mm HE rounds at 32 m/s on the low arc
  solved for the aim point (1.8 m high at 30 m, 100 m at most), armed after 5 m (a dud bounces off harmlessly), a
  medium blast on impact (80 out to 3.2 m). Bots use them (`sim/bot-launchers.ts`, `BotHints.minRange`/`splash`):
  taken up over the rifle against two or more foes within the blast or one behind cover, never point-blank (the
  sidearm then), never with a wall or a friend behind the tube (a step forward off the wall first). Looks: the RPG-7
  of parts (the dark tube and its flared venturi, varnished birch heat shields, bakelite grips, the PGO-7 on its
  bracket, the PG-7V's olive arrowhead — gone from the mouth once fired, in the hands and on the floor: the look's
  `showsLoad`), the M32 (the fat parkerised cylinder and its flutes, the railed handguard, the reflex sight, FDE
  furniture), the rocket in flight (its fins spring out after 0.045 s; it spins) and the 40 mm round
  (`PROJECTILE_LOOKS`, drawn along their flight: `renderers/flying.ts`); the launch (a flash and a ball of fire, a
  shadowed light, smoke rolling off the muzzle: `effects-launchers.ts`), the backblast's cloud of dust and grey smoke
  born big and billowing out behind — splashing off a wall and engulfing a shooter it is thrown back at —, the
  rocket's flame, light and exhaust and its long white trail laid every 16 cm that swells, lingers 7 s and drifts on
  the wind, the 40 mm's faint wake, and blasts sized by what went off (`BlastLook`: the RPG's a third bigger than an
  HE, the 40 mm's three quarters); sounds (`synth-launchers.ts`): the RPG's whoosh-bang, a rocket tearing past the
  listener (`audio/flyby.ts`), the M32's thunk and the cylinder's click, their reloads, blasts by size; icons. One of
  each on Dust Valley (the M32 at the supply dump, the RPG under the raiders' armoury portico). Tests
  `sim-launchers`, `sim-backblast`, `sim-bot-launchers`, `looks-launchers`; scenario `arsenal-launchers`
- [x] Molotov (fire area; smoke puts it out) · gas grenade (toxic cloud; the gas mask counters it) · flare — the
  Molotov and the gas grenade on the grenade belt (`content/fire-gas.ts`; the flare is the deployables track's): the
  bottle breaks at its first contact — the floor on the cursor, a wall, a body — and spills a burning pool (`fire`)
  that floods round the floor and never past a wall, which a smoke grenade puts out; the canister rests and vents a
  toxic cloud (`gas`) that drifts on the wind and gasses (the mask keeps it off). Bots keep out of fire and gas
  (`sim/bot-hazards.ts`: they walk out, slide round the rim, plan round it). Looks: a green bottle with a rag lit as
  the pin comes out, burning in the hand and in flight, glass and burning fuel flying and a whoomph where it breaks
  (`client/systems/throwables-fx.ts`); the olive canister lying under its cloud jetting gas. Sounds: the lighter,
  the burst and whoomph, the canister's hiss, a fire's roar and crackle ([sim-fire-gas](../tests/sim-fire-gas.test.ts),
  [sim-bot-hazards](../tests/sim-bot-hazards.test.ts), scenario `fire-gas`)
  - [x] Flare: a grenade (key 4) struck (its fizz) and thrown lit — burning in the air, a light and sparks — that
    burns 40 s where it comes to rest (the areas' `flare`: its flickering red shadowed light, sparks and red smoke on
    the wind; by night its thrower's enemies in its light are spotted for the team); its stick lies there, its end
    lit; bots throw one at night where they lost an enemy
- [x] Freeze grenade (the user: "add freeze grenade") — a cryo canister on the grenade belt (`content/cryo.ts`), thrown
  as the HE with a 1.5 s fuse. Its new `burst` payload (`sim/projectiles/burst.ts`, a `burst` event) doses the new
  `frozen` 2 s on whoever stands within 2 m that its line reaches (the blast's rule: never past a wall) — `holds`, and
  the new `rigid`: stopped dead in its stance, no moving, turning, firing, throwing or using; 5 of the new `cold`
  damage — then `thawed` 3 s, when no freeze takes (no chain-freezing). It leaves the new `frost` area: a freezing
  vapour rolling out to 4.5 m for 6 s (thinning over its last 2) that doses `chilled` (40 % run speed, half the turn
  rate — a bot's, and anyone's aim through the new `swing` mod —, a 30 % slower trigger through the new `fireRate`, 3 s
  past leaving it). Frost puts out Molotov pools and fire patches (`smotheredBy` is now a list) and burning soldiers
  (the new StatusDef `cleanses`); fire melts it and a blast takes half its strength (AreaDef `thaw`). Bots walk round
  frost (a hazard is now a status that hurts, holds or slows) and lob it (`sim/bot-lobs.ts`, `BotHints.lob`) at the
  middle of a group, at a foe holding its spot or manning a gun, 6–18 m off. Looks: the white canister with glowing
  frost-blue bands and rimed vents; the burst's white-blue flash and light, ice shards and crystals, a ring of vapour
  rolling out low (`client/systems/cryo-fx.ts`); the vapour as a low lit volume rolling out and curling (the gas pass,
  given its height, roll and swirl); feathery frost spreading over the ground and up the foot of the walls, glinting,
  melting back to wet ground (`render/frost.ts`, its own small program); a frozen soldier in a faceted shell of ice
  with spikes and a crust round its feet, breathing white, its pose held, cracking and falling away in shards as it
  thaws; a chilled one's frost sheen and breath (`status-ice.ts`, the small `ice` entity program); thermal reads frost
  and iced bodies cold. Sounds: the burst's crystalline crack and hiss, ice creaking, the thaw's shatter
  (`audio/synth-frost.ts`); its icon and the HUD's Frozen, Thawed and Chilled chips ([sim-freeze](../tests/sim-freeze.test.ts),
  [sim-bot-freeze](../tests/sim-bot-freeze.test.ts), [cryo-looks](../tests/cryo-looks.test.ts), scenario `freeze`)
- [x] Mines: anti-personnel and anti-tank · laser tripwire mines on walls · satchel charge (remote) — the `mine`
  entity kind (`src/sim/deployables/`) with its definitions as data (`MINES`, `content/deployables.ts`: body, arming,
  trigger — a body near it, a heavy weight, a body crossing its beam —, a bounding leap, the payload, who sees it, a
  2 m spacing). The **AP mine** planted at the feet (1.5 s kneeling), armed after 2.5 s (a click and a blink), popped
  out of the ground by an enemy within a metre to burst at waist height; hidden: an enemy sees it only within 2.5 m,
  then his team knows it (`seen`). The **AT mine**: 900 kg to set off (never a soldier; vehicles to come), a huge
  blast of penetration 1 that hits tiles. The **tripwire** on the wall in front: a red laser to the far wall (9 m at
  most) — faint by day, bright at night, glowing in smoke, mist and dust —, a claymore's fan (`BlastPayload.cone`)
  along it. The **satchel**: a thrown bag that sticks and waits (a projectile with trigger `command`), set off by
  its Alt or by V whatever is in hand (`items/gadget.ts`), a big blast with tile damage. Blasts set a mine off where
  it lies, chains included; rounds aimed at a tripwire's box (`Target.band`: bodies in a band of heights; the cursor
  on one aims at it) set it off too, but pass a land mine by (the gadgets playtest: `MineBody.roundsPass`, AP and
  AT). No cap on how many a soldier has out (the gadgets playtest; the drone and the ammo box keep `maxOwned`);
  owner credit with each item's icon; bots lay mines in choke points, shoot the known tripwires in their way, steer
  wide of the rest. Models, a renderer (sunk into the dirt, rings for
  its team, a warning ring when found), effects (digging dust, the pop, the fan, fragments, a big charge's column) and
  sounds (the dig, the arming click and beep, the pop, the click, the detonator, a tripwire's hum). Scenarios
  `deployables`, `deployables-perf` ([sim-deployables](../tests/sim-deployables.test.ts),
  [sim-satchel-flare](../tests/sim-satchel-flare.test.ts), [sim-bot-mines](../tests/sim-bot-mines.test.ts),
  [renderers-mine](../tests/renderers-mine.test.ts))

### Phase 6 — Equipment and consumables
- [x] Bandage (stops bleeding) · medkit · ammo box · gas mask · night vision (post mode) — as data on P3c's mechanics
  (`content/items-equipment.ts`): the **bandage** (key 7, hold Fire 2 s: bleeding stops, 10 hp back; the left forearm
  held across, the roll wound round it in three turns, a white wrap left on the arm till the next life; the paper's
  rip), the **medkit** (4 s: 50 hp over 6 s as `mending`, ends bleeding and burning; the case low in front, the
  dressings to the chest and thigh; its zip and clasp) — a run or a hit breaks either (`ChannelBreaks`: a bleeding
  soldier's own pulses do not) —; the **ammo box** (key 6, 1.2 s down on one knee: an olive can set on the floor at
  the cursor; its crate, open with the belts of brass inside, tops up every friend who walks up to it — magazines and
  spare rounds — six times, then lies empty; `sim/supply/`, `RESTOCKS` the hook for a mortar pit's shells); the **gas
  mask** (`X`, 0.9 s: pulled on over the face with the off hand, the gun dipped; blocks `gassed`; its snout and filter
  drum on the soldier, and for the wearer the view through its two eyes, fogging a little with each breath, the breath
  heard through the filter); **night vision** (`N`, 0.5 s: tipped down from the brow; a 150 s battery recharging while
  off; the goggles on the soldier, their lenses glowing green by night) with a real post mode — the scene's light
  through an image intensifier (the dark lifted, contrast kept), green phosphor, grain and scintillation heavier in
  the dark, the tube's round field, lights blooming hard, a green flare as it warms up — and a flash through it whiting
  out 1.6× deeper and longer. Models, icons, sounds (`audio/synth-equipment.ts`); the F1 Give lists them. Bots
  bandage, heal, drop their box for a friend short of rounds, pull the mask on in gas and wear goggles at night
  (`sim/bot-kit.ts`) (foundation §4 Phase 6 and §5.2 P7d; tests `sim-equipment`, `sim-bot-kit`, `ui-channel`,
  `kit-worn`, `audio-status-sounds`; scenarios `equipment`, `equipment-kit`, `-status`, `-nv`, `-mask`, `-perf`)
- [x] Thermal goggles (the user: "add thermal goggles as well as night vision item, quadcopters are equipped with them
  too") — the eyes' other item (`content/items-equipment.ts` THERMAL_GOGGLES: the slot holds one pair, taking one swaps
  the other; `N`, 0.5 s; a 120 s battery): its wearer sees in the dark and through smoke — its eyes, a bot's, its
  team's sight, a gunner's, a drone overhead (`sim/thermal-sight.ts`; walls still stop it) — and a flash blinds it half
  as much (NV: 1.6×). The view (glsl/post.ts `thermalView`): a cold world in dim blue-greys, heat in an iron palette
  topped white — from a small heat pass (`render/heat.ts`, its own program built on first use: stamps into a half-size
  target, a body's heat masked by the scene's coverage) fed by `client/systems/thermal.ts` from the sim's data: bodies,
  corpses cooling over ~20 s, barrels after firing, fires, pools, flares, blasts, flashbangs, beams, streams,
  footprints, engines, burning hulls and wrecks; gas a faint cool haze, smoke thin (the frame's clouds at 12 %, the
  fog of war and tags see through them). The goggles on the helmet with a dark germanium lens; icon, model, sounds (the
  core's hum, the shutter's clack). Bots bring them down at night and with smoke about. The drone's `N` cycles its
  camera off → NV → thermal (`sim/drone/feed.ts`), the feed's chip CAM / NV / THERM ([sim-thermal](../tests/sim-thermal.test.ts),
  [thermal-view](../tests/thermal-view.test.ts), [sim-drone-nv](../tests/sim-drone-nv.test.ts); scenario `thermal`)

### Phase 7 — Emplacements and drone
- [x] Mounted machine gun nests (E to man, arc, overheat; bots can man them) — the seat and mount framework
  (`sim/seats/`: seats and mounts as data on any entity kind with a crew, `Command.seat`, a mount fired through the
  soldier's own trigger, reload and heat code; the recipe for vehicles in the track doc) and the M2 nest: a .50 on a
  tall tripod behind the bags, ±60° at 1.6 rad/s, 550 rpm, 85 a body round, a 150-round belt and a 7 s box change, a
  learnable wander as it fires, locking after ~70 rounds; the gunner a body exposed over the bags, ducking behind them
  (and holding fire) on Crouch. Drawn from parts — the gun turned with its mount, its barrel glowing and shimmering as
  it heats, the belt off in a box change, the brass piling up under it, the gunner's hands on the spade grips —, its
  flashes lighting the nest at night, its thud, the feed cover's slam, the steam as it locks; the HUD shows the gun.
  Bots go to man a free nest of their side now and then, hold its sector (their own sight or the team's), fire bursts
  and let the barrel cool behind the bags, and leave when flanked or bored. Dust Valley's nine nests are real
  ([tracks/emplacements.md](tracks/emplacements.md); [sim-emplacements](../tests/sim-emplacements.test.ts),
  [sim-bot-emplacements](../tests/sim-bot-emplacements.test.ts), scenario `emplacements`)
- [x] Mortar pit (targeting view, flight time, incoming whistle, shell types) — an M252 81 mm, all round, its crew
  kneeling behind the bags; twelve shells a stack (1 HE, 2 smoke), one every 3 s; the high arc solved for the aim point
  at 42 m/s (least range ~12 m at its 88° arc, most ~175 m), 5–8 s flights, each shell landing in a circle that grows
  with the range (`ProjectileAction.dispersion`); HE a big blast; the falling whistle on `incoming`, 1.8 s out, near
  where it lands. The targeting view: the camera pulled up and leaning far toward the aim, the range rings, the circle
  and the flight time, what the team knows of its enemies (`state.sightings`), the team's shells in the air with their
  countdowns, a panel in the HUD's language. The tube pitched to its arc on its bipod and baseplate, crates of finned
  shells, the loader fetching the next; the launch's flash, smoke and dust ring, the clank and thoomp; the shell's streak
  and gathering shadow; the crater's earth, dust and scorch. Bots shell what their team has spotted, never onto their
  friends, with the same dispersion. Dust Valley's three pits are real ([sim-mortar](../tests/sim-mortar.test.ts),
  [mortar-client](../tests/mortar-client.test.ts)). An ammo box's crate restocks a nest or a pit
  (`sim/seats/restock.ts`). Not yet: an illumination round, a gun shield
- [x] Piloted quadcopter drone (camera switch, spotting, grenade drop, battery, can be shot down) — a remote seat on
  the seats framework: the kit (key 6) sets the quad down and its soldier kneels over the controller, a body left in
  the world; or E at a Dust Valley drone station's table (two, one by each base: charging, docking, restocking). The
  camera switches to the drone's feed (noise, colour split, scanlines, static as the link weakens, night gain) under a
  ground-station HUD (compass, height, battery, link, hull, payload, drop reticle, the pilot's mark). WASD with
  inertia and lean, the wheel for height (7–14 m), E hands back and it flies home and lands. 75 s battery; a 60 m link,
  a fifth less per wall, lost beyond it. Its camera spots enemies in a wide cone that no roof, crown or smoke hides
  (team sight: the radar, the mortar's view); two HE grenades dropped on an impact fuze, with `incoming`. A body at
  altitude: aimed-up rounds (the player's aim takes it under the pointer) bring it down spinning in smoke to a wreck,
  the feed cutting to snow; bots see and hear drones and shoot them. Its rotors' buzz, rotor wash, its sun shadow, nav
  lights and strobe ([tracks/drone.md](tracks/drone.md); [sim-drone](../tests/sim-drone.test.ts),
  [sim-drone-spot](../tests/sim-drone-spot.test.ts), [sim-drone-shot](../tests/sim-drone-shot.test.ts), scenario
  `drone`). Not yet: a bot pilot, the feed post's cost measured

### Phase 8 — Vehicles
- [x] Vehicle framework: definitions (chassis, wheeled/tracked drive, seats, weapon mounts, armour by facing, damage
  states), physics and collisions, enter/exit and seat switching, driving camera, burning wrecks — the `vehicle` kind
  driven by its `VehicleDef` (a `wheeled` drive; a tracked one comes with the tank) ([tracks/vehicles.md](tracks/vehicles.md))
- [ ] Car and pickup · Humvee with an M2 gunner turret · tank (cannon + coaxial MG) — the pickup (a civilian's faded
  paint or a technical's) and the Humvee with its M2 gunner have landed; the tank is ON HOLD (the user, 2026-09-30:
  "lets ignore tanks for now")
- [ ] Anti-tank balance: small arms chip, AT weapons kill; bots driving (road graph) and gunning

### Phase 9 — Integration
- [ ] Bots use the new weapons, items and emplacements · balance pass · performance pass with many entities · docs
- [x] Team pings, Dota 2's (the user, 2026-10-01: "ping a spot … on the player and their allies' view and the
  mini map/radar") — `Command.ping` (kind, spot, target) and `state.pings` (sim/pings.ts, the PINGS registry): middle
  click or Alt + left click pings, held (or Z) the wheel — Enemy here, Go here, Defend here, Need help, Danger;
  "Enemy spotted" rides an enemy the side sees, "Item here" a weapon or a vehicle; the side's only, 3 per 4 s, ~5 s;
  markers over the fog of war with edge arrows, the radar, a chime at the spot; bots go, check, hold, come to help
  (sim/bot-orders.ts) and ping enemies they spot for a side with a player
- [x] Realistic fire everywhere (the user, 2026-10-01: "realistic fire") — fire is drawn as volumes
  (`client/fire-volume.ts`, the small `fire` entity program `render/glsl/entity-fire.ts`): one quad per fire whose
  fragments march the view ray through it. Flames rise as distinct tongues off roots (patches of fuel burning
  hardest, wandering and flickering, with gaps where the ground or hull shows), torn at their edges and tips; they
  lean on the wind, sway, lean in at a pool's or hull's edge and cling to walls, so from above each shows its length:
  a yellow-white heart at its root, a saturated orange body, a deep red tip (a blackbody ramp made for the tone
  curve), under a soft soot crown; their height and brightness breathe with their shadowed light (`fireFlicker`);
  brighter by day, dimmer by night (`fireSeen`). Solid tongues, each step's density integrated exactly (no dither,
  no grain, no terraces). Molotov pools and patches (cut at their flood); burning bodies (trailing a body that runs);
  burning engines and wrecks (tongues from openings and edges, a thick black column beside them, haze); blasts' and
  vehicles' fireballs (`client/systems/fireballs.ts`: a short white-hot core, orange tongues, a dark rolling cloud,
  then the smoke). Embers spiral up and drift (`Particles` `swirl`/`airX`/`airY`); plumes steam in rain and glow from
  below at night; pools leave soot up the walls they lick. The small 2D flames (stream, wick, drips, flashes) share
  the ramp. Bounded: capped volumes a frame, none off the view; a Molotov pool and a burning wreck at 1080p ≈ 0.7 ms
  of GPU; litParticles' FXC estimate drops 3.5 s → 2.9 s ([fire-volume](../tests/fire-volume.test.ts),
  [fire-look](../tests/fire-look.test.ts), scenario `fire-look`)
