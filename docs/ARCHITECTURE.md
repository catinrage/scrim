# Echo Strike — architecture

How the code is laid out, how a frame flows, the contracts between parts, and who owns which file. Read
[PLAN.md](../PLAN.md) for *what* we build; this file is *where* it goes. Keep it current when a contract changes.

## Data flow

```
 Input ──► CommandSampler ──► Command (one per soldier per 1/64 s tick)
                                  │
                                  ▼
                   Sim.step(commands)  ── pure TS, seeded, deterministic ──►  SimState  (plain data)
                                  │                                           SimEvents (typed emitter + per-step log)
                                  │ events (synchronous, read-only)
             ┌────────────────────┼─────────────────────┬──────────────────────┐
             ▼                    ▼                     ▼                      ▼
      effects system        audio system         soldier rig system       HUD / UI system       ← ClientSystems
             │                    │                     │                      │                  (client/systems/)
             └──────────── draw(ctx, frame, DrawLists) ─┴──────────────────────┘
                                  │   entities, lights, shocks, decals, post layers, sky, fog
                                  ▼
                        FrameBuilder ──► FrameView ──► Renderer (WebGL2)
```

One rendered frame (`client/game.ts`, `Game.advance`):

1. poll the gamepad, update the aim point (cursor unprojected at chest height, or the right stick);
2. latch this frame's presses into the `CommandSampler` (no tap is lost between ticks);
3. `FixedStep.advance(real dt × time scale)` → N ticks; each tick: `Interpolator.capture(state)`, build the local
   command, `sim.step(commands)`;
4. every system's `update()`; particles advance;
5. camera follows the interpolated soldier, leaning toward the aim point;
6. `FrameBuilder.build()` resets the draw lists and transient post layers, calls every system's `draw()`, culls and
   budgets lights → `FrameView` → `Renderer.render()`.

Render pipeline (`render/renderer.ts`): occlusion rows (hook) → decal stamps (hook) → scene ray cast (writes depth) →
alpha entities → lit particles → additive entities + glow particles → afterimage capture → shock → six-level bloom →
composite.

## Module map

| Path | What |
| --- | --- |
| `index.ts` | Bun dev server (HTML import of `src/index.html`) |
| `src/main.ts` | Boot: renderer, input, `Game`, `window.__echo`, `?manual` / `?live` |
| `src/core/` | Ported from Sonic Sense: `events` (typed emitter), `rng`, `math`, `noise`, `input` (new bindings, wheel, right mouse, stick aim) |
| `src/sim/` | The simulation — no DOM, no WebGL, no wall clock, no `Math.random` |
| `src/sim/types.ts` | Tick rate (64 Hz), units, ids (`Team`, `Slot`, `WeaponId`, `GrenadeKind`), body constants |
| `src/sim/command.ts` | `Command`, `BUTTON` bits, edge helpers, `sanitizeCommand` |
| `src/sim/state.ts` | `SimState`, `Soldier`, `Grenade`, `SmokeCloud`, `DroppedWeapon`, `Dummy`, `SimRules` |
| `src/sim/events.ts` | `SimEventMap` (every event in the plan) and the `SimEvent` union |
| `src/sim/sim.ts` | `Sim`: `step(commands)`, `addSoldier`, `stateHash`, `events`, `log` |
| `src/sim/soldiers.ts` | Movement (accel 40 m/s², quick stop, walk = ½), spawning, what is in hand |
| `src/sim/weapons-data.ts` | Weapon table from PLAN §4 (names, grips, rates, spread, recoil) |
| `src/sim/map-types.ts` | Map vocabulary: solid heights, floor/wall materials, flags, surfaces, props, markers, `MapDef`, `MapData` |
| `src/sim/map-parser.ts` | ASCII + legend → `MapData` (built-in characters listed in `BUILTIN_LEGEND`) |
| `src/sim/game-map.ts` | Tile queries (`isSolid`, `heightAt`, surfaces, `obstacles`) for collision, A*, hitscan, grenades |
| `src/sim/collision.ts`, `pathfinding.ts` | Copied from Sonic Sense (`moveCircle`, A*) |
| `src/sim/random.ts`, `hash.ts` | RNG stored in the state; FNV hash of plain data |
| `src/maps/` | Map definitions + registry (`test-yard` for M0; Dust Yard in M1) |
| `src/client/game.ts` | `Game` (implements `ClientContext`): loop, commands, systems, camera, render |
| `src/client/loop.ts` | `FixedStep`: accumulator, `alpha`, `timeScale` (slow motion), step cap |
| `src/client/interpolate.ts` | `Interpolator`: previous-tick poses by entity id |
| `src/client/controls.ts` | `CommandSampler`: input → `Command`, latching presses |
| `src/client/camera.ts` | Sonic Sense camera: height 20.4, 15-tile view, look-ahead 30 % (≤ 5 tiles), shake, kick, scope push |
| `src/client/system.ts` | `ClientSystem`, `ClientContext`, `FrameInfo` — the plug-in contract |
| `src/client/systems/` | The systems, and `index.ts`, their registry |
| `src/client/frame-builder.ts` | `FrameBuilder`, `EntityList`, `LightList`, `DrawLists` |
| `src/client/particles.ts` | Pooled CPU particles (ported); two pools: `glow` and `lit` |
| `src/client/post.ts`, `sky.ts`, `settings.ts`, `perf.ts`, `debug.ts` | Post defaults, time of day, sandbox settings, adaptive resolution, `window.__echo` |
| `src/render/frame.ts` | `FrameView` and everything in it — the renderer's only input |
| `src/render/frame-uniforms.ts` | The std140 `Frame` block: layout table → GLSL + `packFrame` |
| `src/render/renderer.ts` | Passes, targets, program build queue (`ProgramRegistry`), adaptive `renderScale` |
| `src/render/gl.ts` | Copied from Sonic Sense (programs, textures, render targets) |
| `src/render/level-textures.ts` | Tile texture + wall-distance field |
| `src/render/occlusion.ts`, `decals.ts` | Hooks: occlusion rows (M1/M6), world decal map (M3) |
| `src/render/glsl/` | `common` (header, `WORLD` samplers + tile decode, noise, SDF, `projectWorld`), `lighting`, `materials`, `scene`, `post`, `particles`, `entity-common`, `entities` (registry), `entity-*` |
| `src/ui/`, `src/audio/` | Not created yet: the ui and audio tracks add them |
| `tools/shot.ts`, `tools/build.ts` | Playwright screenshots (scenarios: basic, walls, move, live, custom), production build |
| `tests/` | `bun test`: parser, collision, loop/interpolation/commands, sim determinism, camera, render contracts, frame builder |

## Contracts

### Sim (`src/sim/`)

- **Input** is only `Command`s: `ReadonlyMap<soldierId, Command>` per `step()`. Missing soldiers idle; bots will get
  their commands *inside* the sim (`sim/bots.ts`, M5) so a server runs them too. Commands are sanitised.
- **State** is `SimState`: plain JSON-safe data (no classes, Maps, typed arrays). Every field the plan needs already
  exists (hp, armour, team, velocity, aim, inventory + ammo, draw/reload/fire timers, burst, spread, recoil, scope,
  grenade hold, flashlight, flash-blind, last hit, score, respawn…). Add fields, never repurpose them.
- **Events** go through `sim.events` (typed `Emitter<SimEventMap>`) and `sim.log` (this step's `SimEvent[]`).
  Handlers run synchronously inside `step()` and must not mutate the sim.
- **Determinism:** fixed `TICK_DT = 1/64`; randomness only from `state.rng` (`nextRandom`) or stateless
  `shotJitter(soldier, shotIndex)`. `stateHash()` hashes the whole state; `tests/sim.test.ts` guards it.
- **Planned modules** (sim track): `hitscan.ts` (DDA vs tiles, then circles), `weapons.ts` (fire/reload/switch
  state machine over `weapons-data.ts`), `damage.ts`, `grenades.ts` (2.5D physics, 4 sub-steps; exports a pure
  `predictArc()` the client draws while a grenade is held), `los.ts` (line of sight, smoke), `bots.ts`, `dummies.ts`.

### Maps

ASCII rows plus a legend. Built-in characters (`BUILTIN_LEGEND` in `map-parser.ts`):

| Char | Tile | Char | Marker (on sand) |
| --- | --- | --- | --- |
| `.` `,` `_` `:` `=` | sand, packed earth, paving, stone, planks | `A` `B` | team 0 / team 1 spawn |
| `-` `;` | covered paving, covered stone | `D` | training dummy |
| `n` `x` `s` | low (0.95 m): sandstone, crate, sandbags | `w` | bot waypoint |
| `#` `X` | wall (2.2 m): sandstone (trim), crate stack | `P` `L` `F` `o` `O` `R` | palm, lantern, floodlight, barrel, well, rack |
| `H` or space | tall (3.0 m) sandstone block (trim) | `^` `v` | dome, vent (make the tile a tall roof) |
|  |  | `a` | awning (on covered paving) |

A legend entry is `{ tile?: TileSpec, marker?: Marker }` and may not shadow a built-in. Tile heights are stored in the
tile texture as bytes of 1/80 m, so the standard heights are exact and doors can sit anywhere in between.

### Renderer (`FrameView`, `src/render/frame.ts`)

- `camera`, `time`, `dt`; `sky` (sun direction/colour/softness, sky and ground ambient, covered ambient, AO strength,
  time of day, wind, heat); `fog` (eye, enabled, outside dim/desaturate/cool, 150° focus cone);
  `lights` (≤ 16: position + height, colour, radius, cone, `shadowRow`); `shocks` (≤ 8: ring or heat haze);
  `entities`; `glow` and `lit` particle batches; `decals` (new stamps); `post`.
- **Uniform block** (`frame-uniforms.ts`): one layout table generates both the GLSL `Frame` block and `packFrame`'s
  offsets. Append fields at the end only. Post parameters go to the composite as plain uniforms.
- **Entity shaders** are a registry (`glsl/entities.ts`): a new look is a new `entity-*.ts` exporting a fragment
  shader built on `ENTITY_PRELUDE` (`over()`, `finish()` lit by `LIGHTING`) plus one line. Parameters: `uEnt`,
  `uHalf`, `uP[4]`, `uExtra[16]` (rig joints).
- **Particles:** 12 floats each (pos+size, rgba, vel+stretch+kind). Glow kinds: glow, spark, ring, streak. Lit kinds:
  puff, dust, chunk, droplet.
- **Post layers:** `flash`, `whiteout` + `afterimage` (+ `captureAfterimage` for one frame), `damage` + `damageDir`
  (world angle toward the source; the camera never rotates), `lowHp`, `scope` (+ radius, centre uv), `fade`.
  Transient layers are zeroed each frame; systems raise them with `Math.max`.
- **Texture units** (`TEX_UNIT` in `glsl/common.ts`): 0 tiles, 1 wall distance, 2 occlusion, 3 decals, 4 scene,
  5 bloom, 6 shock, 7 bloom source, 8 afterimage. 9+ are free for hooks.

### Hook points (documented in each file)

| Hook | Where | Milestone / track |
| --- | --- | --- |
| Occlusion rows (light shadows, eye LOS) | `render/occlusion.ts` `OcclusionMap.update(view, level)`; read via `occReach()` / `lightShadow()` in `lighting.ts` | M1 / M6, world+light |
| Sun shadow ray march | `sunShadow()` in `glsl/lighting.ts` (uses `heightAt()` from `WORLD`, penumbra from `uWallDist`) | M1, world+light |
| Fog of war | `visibility()` / `applyFog()` in `glsl/lighting.ts`; `DrawLists.fog` | M6, world+light |
| Materials | `glsl/materials.ts` (`floorMat`, `wallFaceMat`, `wallTopMat`) | M1, world+light |
| Decal map | `render/decals.ts` `DecalMap.stamp(stamps, level)`; read by `applyDecals()` in `materials.ts` | M3, effects |
| Extra GPU programs | `ProgramRegistry.request()` from a hook's constructor (shares the parallel build queue) | any render hook |
| Client behaviour | a `ClientSystem` + one line in `client/systems/index.ts` | every client track |
| Sandbox options | `client/settings.ts` fields; `ClientContext.applySettings()` | ui |

### Client systems (`src/client/system.ts`)

```ts
interface ClientSystem {
  name: string;
  attach?(ctx: ClientContext): void;                       // subscribe to ctx.sim.events
  update?(ctx: ClientContext, frame: FrameInfo): void;     // advance own state (dt is slow-mo scaled)
  draw?(ctx: ClientContext, frame: FrameInfo, out: DrawLists): void;
  dispose?(): void;
}
```

`ClientContext` gives read access to the sim, the camera (`shake`, `kick`, `scopePush`), settings, the two particle
pools, the local soldier id, input, and `setPaused` / `setControlsEnabled` / `applySettings`. `FrameInfo` carries
`dt`, `realDt`, interpolated `time`, `alpha`, the `Interpolator` and the local aim point. Draw order follows the
registry order (sky first).

### Debug API (`window.__echo`, `client/debug.ts`)

`ready`, `debugStep(seconds, fps?, command?)`, `hold(command | null)`, `teleport(x, y, id?)`, `setAim(x, y)` /
`setAim(null)`, `camera({ x, y, viewHeight, height } | null)`, `timeOfDay(hours | "noon" | "golden" | "night")`,
`slowMotion(1 | 0.5 | 0.25)`, `dump()`, `soldier(id?)`, and `game` for anything else. `?manual` never starts the
real-time loop (time moves only through `debugStep`); `?live` runs it. Shader or GL errors show in `#fatal`.

## File ownership (parallel tracks)

Tracks work in separate git worktrees. **Own** = edit freely. **Shared** files change only by the rule given; anything
marked *lead* is changed by the integrator (ask, or send a small PR).

| Path | Owner | Rule for others |
| --- | --- | --- |
| `src/sim/**` (except the shared files below), `tests/sim*.test.ts`, weapon/grenade/bot tests | **sim** | read only |
| `src/sim/types.ts`, `command.ts`, `state.ts` | sim | shared: append fields / ids only |
| `src/sim/events.ts` | sim | **append-only registry** (new events, new optional fields) |
| `src/sim/map-types.ts` | world+light | **append-only registry** (materials, flags, props, markers) |
| `src/sim/map-parser.ts`, `src/maps/**` | world+light | `maps/index.ts` is an append-only registry |
| `src/sim/weapons-data.ts` | sim | read only (HUD names, rig grips, audio character) |
| `src/render/glsl/lighting.ts`, `materials.ts`, `scene.ts` | **world+light** | read only |
| `src/render/level-textures.ts`, `occlusion.ts`, `client/sky.ts`, `client/systems/sky.ts`, `map-lights.ts`, `render/glsl/entity-props*.ts` (new) | world+light | read only |
| `src/render/renderer.ts`, `frame.ts`, `frame-uniforms.ts`, `glsl/common.ts`, `gl.ts` | lead | `frame.ts` / `frame-uniforms.ts` append-only (end of layout) |
| `src/render/glsl/entities.ts` | lead | **append-only registry**: one line per entity shader |
| `src/render/glsl/entity-common.ts` | soldier | shared: additive helpers only |
| `src/render/glsl/entity-soldier*.ts`, `entity-weapon*.ts` (new), `client/systems/placeholder-soldier.ts` → `soldiers.ts`, `client/rig/**` (new) | **soldier** | read only |
| `src/render/decals.ts`, `render/glsl/particles.ts`, `render/glsl/post.ts`, `client/particles.ts`, `client/post.ts`, `client/systems/effects*.ts` (new), `entity-grenade*.ts` (new) | **effects** | `post.ts` defaults shared: append-only |
| `src/audio/**`, `client/systems/audio*.ts` (new) | **audio** | read only |
| `src/ui/**`, `src/index.html` (`#ui`), `src/styles.css`, `client/settings.ts`, `client/systems/hud*.ts` (new), `src/core/input.ts` bindings | **ui** | `settings.ts` append-only fields |
| `src/client/game.ts`, `loop.ts`, `interpolate.ts`, `controls.ts`, `frame-builder.ts`, `system.ts`, `camera.ts`, `perf.ts`, `debug.ts`, `src/main.ts` | lead | request changes; camera API (`shake`, `kick`, `scopePush`) is public |
| `src/client/systems/index.ts` | lead | **append-only registry**: one line per system |
| `src/core/events.ts`, `rng.ts`, `math.ts`, `noise.ts` | lead | frozen (copied from Sonic Sense) |
| `tools/shot.ts` | lead | scenarios: append-only (each track adds its own) |
| `tools/build.ts`, `index.ts`, `package.json`, `tsconfig.json` | lead | ask |
| `docs/ARCHITECTURE.md` | lead | each track updates its own rows / hook entries |

**Append-only registries** (add at the end, never renumber, rename or remove): `sim/events.ts`, `BUTTON` in
`sim/command.ts`, `sim/map-types.ts` (`FLOOR`, `WALL`, `TILE_FLAG`, `PropKind`, `Marker`), `maps/index.ts`,
`render/glsl/entities.ts`, `client/systems/index.ts`, the `LAYOUT` table in `render/frame-uniforms.ts`, `DECAL_KIND`
in `render/decals.ts`, particle kinds in `client/particles.ts`, `client/settings.ts`, `tools/shot.ts` scenarios.

## Conventions

Bun for everything; strict TypeScript (`noUncheckedIndexedAccess`); modules of 200–400 lines (800 max); no
`console.log` in game code (tools may log); `bun test`, `bunx tsc --noEmit` and `bun run build` green at the end of
every milestone, with shot-harness screenshots (`bun tools/shot.ts <scenario> <outDir>`; one browser at a time).
