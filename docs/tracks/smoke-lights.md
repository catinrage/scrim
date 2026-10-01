# Smoke vs lights — light through smoke

The user's report (ROADMAP Phase 0):

> flash lights are fully visible in the smoke, which is a bug

What was wanted: a flashlight (or a lamp, a muzzle flash, burning debris) whose light passes through a smoke cloud is
dimmed and scattered by it, the way real smoke behaves — the beam lights the smoke itself, strongest near the light;
no clean, bright pool behind or under the cloud; bullet tunnels and HE holes let light through; lit points inside or
under smoke are veiled from the camera like bodies are; halos inside smoke soften instead of shining through.

## What showed through (reproduced on the GPU: `smoke-lights`, before)

- **Every lit surface ignored smoke.** The light rows (`glsl/occlusion.ts`) walked tiles and props only, so a
  flashlight, lamp, muzzle flash, blast or burning debris lit the floor, walls and bodies beyond and under a cloud at
  full strength. Measured: the floor behind a small cloud in a flashlight's beam kept 100 % of the beam (luma 94.4
  lit v 72.8 moonlit, the same with the cloud); behind a cloud in the floodlight's beam 58.8 v 58.0 clear; a muzzle
  flash at a cloud's heart lit the courtyard round the cloud, palm shadows and all.
- **The beam's floor pool under the cloud's rim** showed through the thin rim puffs as a crisp wedge.
- **Every puff was lit by every light alike** (`smokeLamps`, per corner, capped at 1.6): the floodlight turned a whole
  cloud into a flat white ball, the arcade's lanterns a flat orange one; with 3–4 m quads lit per corner, a
  flashlight's glow landed on whichever puff had a corner in the beam, not where the beam entered.
- **Props and lamp halos inside a cloud** were not veiled (bodies, grenades and particles were, smoke round).
- Bloom amplified all of it; it was never the cause.

## The model

The cloud is the veil's volume ([smoke.md](smoke.md)): across it `smokeExtent` density with the soft rim
(`VEIL.inner` … `VEIL.outer`), less the carved holes (the veil's soft edge; a tunnel dug from inside shut at its
root); up it full to `VEIL.full` (1.9 m over its ground), fading to nothing at `VEIL.top` (2.8 m).

- **Light reaching a surface** keeps `exp(−SMOKE_LIGHT.extinction · ℓ)`, ℓ the metres of full-density smoke on the
  straight path from the light: its stretch in the full layer whole, in the fading band half (the smoothstep's mean),
  above it nothing — so a street lamp over a cloud lights its top and reaches the floor under it only through the
  column, and the floodlight (3.2 m) comes down into it. `extinction` 2.5 /m, well under the view's 7: smoke
  scatters most of what it stops forward, on along the beam (7 × (1 − 0.9 albedo × 0.7 forward) ≈ 2.6). A flashlight
  1 m outside a full cloud keeps 89 % half a metre into its rim, 53 % a metre in, 11 % at the dense core's edge
  (1.75 m), 0.1 % at the heart, nothing beyond.
- **The smoke's own glow** takes the unscattered beam plus the light scattered on and on inside the cloud
  (`glowTransmit`: `SMOKE_LIGHT.diffuse` 0.45 of it, fading `diffuseReach` 4× slower): the cloud glows deeper in and
  softly where the beam has died, with no hard edge (the same flashlight lights the smoke at 70 % a metre in, 32 % at
  the core's edge, 9 % at the heart). It saturates softly (`glowKnee`, `glowMax` 1.6 HDR).

## Where it is done

| What | How |
| --- | --- |
| Which lights (CPU) | `markSmokeLights` in the FrameBuilder: a light gets smoke rows only if its reach touches a cloud's disc (and, for a cone, the disc reaches into the cone); `LightView.smokeMask` (bits of `FrameView.smokes`), `smokeGround`. Most lights touch no smoke and cost nothing |
| Smoke rows (GPU) | The occlusion pass, above the occlusion rows (`OCC_TEX_ROWS`): per light and angle three RGBA16F texels — where the ray first enters and last leaves the light's clouds within its reach (s0, s1) and the smoke crossed at ten steps, (k/10)^1.5 of the way (short where the light enters the smoke, where the glow is). Drawn only while a light crosses smoke. `client/smoke-light.ts smokeRow` is the CPU reference: 0 of 6,144 texels differ per light (worst 0.008 m) |
| Every lit surface | `pointLights` × `lightSmoke(i, p)`: the floor, walls and tops, bodies, props, lit particles, the local player's smoke colour; the mist's lamp beams (`mistLamps`) stop at a cloud too |
| Under a cloud (scene) | The lamps' pools there are seen only through the smoke over them (`gLightVeil` = `smokeVeil`, as a body is veiled), and the smoke's glow shows instead: `smokeGlow` × (1 − veil) × the cloud's lumps (`smokeLumps`: the glow between the puffs as uneven as they are) |
| The cloud's puffs | Per fragment for the lights crossing smoke (`smokePuffLamps`: the beam lights the smoke where it enters, fading, a lamp inside a cloud a ball of it), culled per puff in the vertex shader (`smokeLampMask`: reach, cone, and at most what the quad's point nearest the light gets through the smoke); per corner for the others |
| Props and halos | `propOut` veils a prop inside a cloud and writes the floor's depth once mostly hidden (the puffs cover it); lamp halos × `haloThrough` (the mist and the veil where the lamp hangs) |
| Free without smoke | The lean program copies (`NO_WEATHER` + `NO_SMOKE_LIGHT`, render/weather-free.ts) are drawn while neither the weather shows nor a light crosses smoke (`lightsCrossSmoke`); the occlusion pass then draws the 17 occlusion rows only |

Carves come for free: the rows walk the veil's holes, so a fresh bullet tunnel down a beam lets it through (the
floor along the tunnel lit, luma 107 → 137) until it refills, and an HE's hole clears the heart for light as for
sight.

## Performance

GPU medians (ms, timer queries, `__scrim.ext.perf.bench(120)`), 1920 × 1080, RTX 3070 Laptop (WSL d3d12),
`smoke-lights-perf`: night, the courtyard under the arcade's lanterns, four soldiers with their flashlights on (two
aimed into the cloud), the floodlight reaching in — 13 lights, 7 of them crossing the cloud. Every frame is benched
with the light through smoke on and off (`FrameBuilder.smokeLights` false: no light marked, the rendering before this
round), alternately in one session, 7 rounds; "added" is the median of each round's on − off (two sessions agreed
within 0.01 ms per pass). The GPU was shared with other agents' runs throughout, which is why the comparison is made
in one session.

| | occlusion | scene | entities | lit particles | frame |
| --- | --- | --- | --- | --- | --- |
| no smoke, off | 0.013 | 0.968 | 0.193 | 0.029 | 1.376 |
| no smoke, on | 0.013 | 0.981 | 0.196 | 0.029 | 1.392 |
| **added** | 0.000 | −0.001 | 0.000 | 0.000 | −0.005 |
| a cloud, off | 0.013 | 0.990 | 0.208 | 0.136 | 1.527 |
| a cloud, on | 0.014 | 1.225 | 0.234 | 0.446 | 2.105 |
| **added** | 0.001 | 0.249 | 0.029 | 0.310 | 0.585 |
| a cloud with 8 tunnels and a blast hole, off | 0.013 | 1.038 | 0.218 | 0.985 | 2.425 |
| the same, on | 0.054 | 1.239 | 0.244 | 1.097 | 2.804 |
| **added** | 0.041 | 0.201 | 0.026 | 0.112 | 0.379 |

- **No smoke costs nothing**: the lean programs are drawn and the occlusion pass draws its 17 rows only. The lean
  scene program built from the tree before this round, compiled into the same page and benched alternately with
  this one's, measured the same (3.062 v 3.052 ms, 10 benches each, on a contended GPU). Before the lean copies left
  the smoke-light code out, the scene was ~0.02 ms (2 %) slower without smoke: the code's register pressure.
- **With smoke and lights crossing it** (this is a stress case: 7 lights on one cloud): the scene's +0.25 ms is the
  light on surfaces read through the rows (0.08), the smoke's glow under the cloud (0.09), the veil over the points
  lit (0.03) and the full programs' size, the weather's code included (0.05) — a shader lab of variants, alternating in
  one session. The lit particles' +0.31 ms is the cloud's puffs lit per fragment; it was +1.0 ms before the per-puff
  cull (reach, cone, and an upper bound of the glow at the quad's nearest point) and the rows read with only the
  texels a point needs. The smoke rows themselves: 0.001 ms, 0.04 ms with nine holes carved.
- Tried and dropped: an angular early-out before reading the rows (inside a cloud's angle as the light sees it, past
  its near edge) — nothing measurable.

## Scenarios and tests

- `bun tools/shot.ts smoke-lights <dir>` (night, Dust Yard, fog of war off): the player's flashlight into a small
  young cloud (the floor behind it measured: fails if more than 30 % of the beam is kept) and into a full one, a burst
  down the beam (fails unless the tunnel lets it through), the tunnel closed; the floodlight through a cloud (fails
  unless the floor behind it darkens); an arcade lantern inside a cloud; Viper firing from a cloud's heart. Each
  station with and without smoke; the GPU's smoke rows against the CPU's for every light crossing smoke (fails over
  1 % of texels).
- `smoke-lights-perf`: the table above (`SMOKE_LIGHTS_PERF_ROUNDS`); self-contained, so the same file runs on a build
  without the fix.
- `tests/smoke-light.test.ts` (23): clear air; a flashlight through a cloud (bright at the rim, gone past the heart,
  monotonic); the rows' reading against the exact integral (400 random points, two clouds and a tunnel: within 0.06);
  a fresh tunnel down the beam, closing, filled; a tunnel across it; a shooter's own tunnel shut at its root; an HE's
  hole; a lamp above the smoke (its top lit, the floor under it through the column); a lamp inside a cloud; a thinning
  cloud; per-light culling (reach, cones aimed away and past the edge, inside a cloud, gone and unborn clouds, marking
  and ground); the row's layout; `rowDepth`'s bands and slope; the glow's diffuse tail and knee; the GLSL twin's
  numbers and rules; the lean copies; `packFrame`; the FrameBuilder's marks.
- Kept green on the GPU: `occlusion` (every occlusion row 0 of 2,048 texels off the CPU), `fb-carve` and
  `fb-he-smoke` (the eye row against the sim's line of sight in carved smoke), `smoke-veil` (tags hidden at the
  heart).

## Tuning knobs

`SMOKE_LIGHT` in `client/smoke-light.ts` (the GLSL reads them): `extinction`, `diffuse`, `diffuseReach`, `glow`,
`glowMax`, `fade`, and the rows' `samples`, `spread`, `substeps` (the reader assumes a spread of 1.5, tested);
`SL_CULL` (the per-puff cull) and `SL_GLOW_Z` (where the glow over a point is taken) and `smokeLumps` in
`glsl/smoke-light.ts`.

## Contract changes

- `render/frame.ts`: `LightView.smokeMask?`, `smokeGround?` (appended).
- `render/frame-uniforms.ts`: `uLightD`'s y, z, w (smoke rows 1 / 0, ground, mask; were 0); `uSmokeLit` appended.
- `render/occlusion-layout.ts`: `SMOKE_ROW_TEXELS`, `SMOKE_ROW0`, `OCC_TEX_ROWS`; `OcclusionMap.readSmokeRows(i)`
  (`readRows` unchanged: the occlusion rows only).
- `render/weather-free.ts`: `withoutWeather` also defines `NO_SMOKE_LIGHT`; `lightsCrossSmoke`; the renderer draws
  the full programs while `weatherOnScene(view.weather) || lightsCrossSmoke(view.lights)`.
- `client/frame-builder.ts`: `markSmokeLights` after the light budget; `FrameBuilder.smokeLights` (debug, perf proof:
  false marks no light, the rendering before this round).

## Files of other tracks edited (surgically)

- world+light: `glsl/lighting.ts` (`pointLights`, `occRow`'s texture height), `glsl/occlusion.ts` (the smoke rows'
  branch), `glsl/scene.ts` (the veil and the glow), `render/occlusion.ts`, `render/occlusion-layout.ts`,
  `glsl/entity-props.ts` (`propOut`, `haloThrough`), `entity-props-lamps.ts`, `entity-props-street.ts` (halos).
- weather: `glsl/weather-mist.ts` (`mistLamps`), `render/weather-free.ts`; `tests/weather-mist.test.ts` and
  `tests/weather-state.test.ts` (the pinned lines they check).
- effects: `glsl/particles.ts` (the per-puff mask, the puffs' per-fragment lamps).
- smoke: `glsl/smoke-look.ts` (`smokeLamps`, `smokePuffLamps`).
- lead: `render/frame.ts`, `render/frame-uniforms.ts`, `client/frame-builder.ts` (`markSmokeLights`),
  `render/renderer.ts` (one line), `tools/scenarios/smoke.ts` registers the two scenarios (the smoke track's list).

## Open issues

- The rows see the smooth volume, not the puffs' lumps: the glow's edges inside a cloud follow the cloud's round
  profile (the scene's glow between the puffs takes their lumps; an arcade lantern beside a cloud lights a crescent of
  it whose inner edge is fairly straight).
- The fading band counts half its smoke: a light grazing a cloud's top (the floodlight, 3.2 m) lights more of the top
  than real billows would let it.
- Light cones stay 2D (heights unlimited), as before; a beam in smoke shows its cone's edges.
- Rain drops lit by a lamp beyond a cloud still glow (the precipitation's own light loop reads no rows).
- The sun's shadow still ignores clouds ([smoke.md](smoke.md)).
- With several lights crossing a cloud the full programs are drawn, the weather's code included (its uniform tests
  keep its work away, not its size).
