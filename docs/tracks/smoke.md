# Smoke round — what smoke hides, and how it looks

The user's report (with a screenshot of Viper standing in a smoke cloud, body, team glow, rim light, name tag and
health bar all plain to see):

> when fog of war is off, I can clearly see enemies in the smoke, which is wrong; maybe I could only see them in low
> alpha at the edge of the smoke, not when they are in it. Make it look realistic, without sacrificing performance.

## Why he showed

- A soldier writes its depth (so brass under it is hidden), and the cloud's puffs are flat quads at 0.3–2 m drawn
  after the entities: every puff lower than the body's surface failed the depth test, so only the few puffs above
  ~1.8 m covered him, and those were 72 % opaque at best.
- His emissive team colour, rim light and weapon light were drawn at full strength; lit bits the pool draws after the
  cloud (brass, blood, a muzzle flash's star, dust) sat on top of the smoke.
- Name tags, health bars and radar blips only asked the fog of war (`canSeeSoldier`), which is always true with it off.

## The veil (`client/smoke-veil.ts`, GLSL twin `render/glsl/smoke-veil.ts`)

The camera looks (almost) straight down, so what hides a point is the smoke on the view ray from it up out of the
cloud. A cloud is a volume built on the sim's own numbers:

- across it: `smokeExtent` density with a soft rim — full out to `VEIL.inner` (0.5) of the radius, none at
  `VEIL.outer` (1.0); less the carved holes' openness (the sim's `carveOpenAt` rule, `CARVE.edge` rim);
- up it: full from the ground the cloud stands on to `VEIL.full` (1.9 m), smoothstep to nothing at `VEIL.top`
  (2.8 m) — the column integral is in closed form (`veilColumn`);
- T = exp(−`VEIL.extinction` (7/m) × optical depth), the depth taken along the view ray (tilted toward the camera,
  the density read half way up the column).

At the heart a soldier's head gets T ≈ 0.003, 0.75 m in from the rim (where the sim's line of sight stops) ≈ 0.2,
at the rim 1. `tests/smoke-veil.test.ts` holds the profile, the column integral, carves, the camera's tilt, the
bubble and the GLSL constants.

**Where it applies (GPU, per pixel):**

| What | How |
| --- | --- |
| Soldiers, corpses, dummies, dropped weapons (`bodyOut`, `entity-soldier-common.ts`) | The whole output × T (albedo, rim, team glow, weapon light, silhouette edge); below `VEIL.depthCut` (0.85) the body writes the floor's depth, so the cloud's puffs cover it as they cover the floor round it |
| Shadows and team rings (`entity-soldier-shadow.ts`) | × T on the floor |
| Grenades on the floor or in flight, their shadows (`entity-grenade.ts`) | × T (`veiled()`) |
| Lit bits (`glsl/particles.ts` lit VS): brass, blood, chips, magazines, wall marks, dust, the muzzle flash's star, a tracer's core | alpha × T per vertex; not the cloud's own puffs, blast smoke or fire |
| Glows (glow VS/FS): glow, sparks, streaks, the muzzle flash's glow | scattered: the shape blends into a soft, dimmer glow of its quad as T falls. Tracer halos (their own tunnel), rings, flames and sound pings are untouched |

- **Carves** (CS2): a fresh bullet tunnel or blast hole opens the column, so whoever stands in it shows for as long as
  it is open. A tunnel dug **from inside** a cloud (the sim carves from the shooter's centre) stays shut round its
  root (`VEIL.root`: opening from 0.45 to 0.95 m along it), for the veil and for the cloud's look alike: an enemy
  firing from the heart of a cloud is not shown by his own tunnel; his muzzle flash lights the smoke from inside and
  his tracer runs down the tunnel. Tunnels dug from outside open at the rim, as before. The sim's line of sight is
  unchanged.
- **The local player**: round the local eye the smoke thins (`VEIL.bubble`: 60 % thinner within 0.5 m, none from
  1.3 m) — for the veil and for the cloud's puffs — so you see yourself and whoever is right by you (the sim's line of
  sight sees 0.75 m into a cloud). The local player's body never fades below `VEIL.localMin` (0.55): what the smoke
  hides of him turns into the smoke's lit colour (`smokeLitAt`), and he keeps a depth over the puffs so they do not
  bury him. His ring does the same.
- **Free without smoke**: every entry point tests `SMOKE_COUNT` (a uniform) first; a cloud a point is outside of costs
  one distance test.
- **Fog of war on**: nothing changes for hidden enemies (line of sight hides them); the veil applies to everything
  seen inside smoke too.

## The HUD (`ui/game-ui.ts`, `ui/floaters.ts`)

`tagVeil(clouds, team, viewerTeam, x, y, view)`: the CPU veil at eye height over the soldier (camera tilt, ground,
the local eye's bubble), through `tagOpacity` (none below T 0.15, whole from 0.6). An enemy's name tag and health bar
fade with his body and are taken down once only a ghost of him shows; his radar blip goes with it. Teammates keep
their tags (their bodies are veiled like anyone's). Damage numbers and hit markers still show. The tag's opacity is
written only when it changes by 0.02 or more.

## The look (`render/glsl/smoke-look.ts`, `client/systems/effects-blasts.ts`)

No particles were added; the cloud's 28 puffs are shaped and lit differently:

- drawn **lowest first** (`lowestFirst`), so the camera sees the cloud's sunlit top over its depths;
- **firm and opaque at the heart, softer and thinner at the rim** (`smokeCore` in the vertex shader; `PUFF_ALPHA`
  0.72 → 1): the smoke looks as thick as the veil makes it;
- the finest lumps are the cloud's own, **drifting on the wind** across its puffs (`uEnv` wind), so the rim frays and
  drifts (blast and muzzle smoke keep their old shape);
- **lit through the cloud**: each puff corner's sun is dimmed by the smoke it crosses to get there (4 samples toward
  the sun through the veil's volume, down to 30 %), its sky by the smoke above it (down to 60 %): the sunny side and the
  tops glow, the far side and the depths are shaded — volumetric at golden hour, a soft grey relief at noon;
- **lamps, flashlights and flashes light the smoke from any side** (four level normals, capped at 1.6 so a corner by
  a light does not blow white): at night a flashlight's beam or a muzzle flash lights the cloud from inside.

## Performance

GPU medians (ms, timer queries) at 1920×1080 on the RTX 3070 Laptop (WSL d3d12), before = main at `6d7df59`,
after = this branch; both built side by side and run alternately.

`smoke-perf` (golden hour, 4 soldiers, 3 of them in the cloud; 5 rounds each):

| | entities | lit particles | scene | sum of passes |
| --- | --- | --- | --- | --- |
| no smoke, before | 0.217 | 0.020 | 0.899 | 1.32 |
| no smoke, after | 0.217 | 0.020 | 0.895 | 1.32 |
| a cloud, before | 0.222 | 0.124 | 0.900 | 1.43 |
| a cloud, after | 0.224 | 0.141 | 0.897 | 1.45 |

`perf` with `PERF_QUICK=1` (the staged 3 v 3: smoke with bullet tunnels, an HE, 16 shadowed lights, ~3,000
particles; two rounds each after the last change):

| | entities | lit | glow | scene |
| --- | --- | --- | --- | --- |
| before | 0.24 | 1.02, 1.02 | 0.02 | 1.06–1.07 |
| after | 0.24 | 1.06, 1.04 | 0.02 | 1.07 |

No measurable cost without smoke; +0.002 ms on the entities and +0.02–0.04 ms on the lit particles with a cloud. A
first version tested the tunnels' roots per fragment (reading each hole's cloud) and cost the stress fight 0.07 ms;
the vertex shader now finds the rooted holes once per puff (`carveRootMask`). The frame totals the timer reports swing
by ±0.5 ms between rounds on this machine (the driver's gaps between passes); compare passes.

## Scenarios and tests

- `bun tools/shot.ts smoke-veil <dir>`: Viper walks past a cloud's rim, into, through and out of it with the fog of
  war off, then on; a bullet tunnel shows him (open, closing, closed); a teammate and the local player inside it; night
  at the rim and the heart; Viper firing from the heart by night and at golden hour. Logs his tag's opacity at each
  station; fails when a tag shows at the heart or the teammate's is hidden.
- `smoke-look`: the player inside a cloud, Viper at its rim, Hawk by the player, at golden hour, noon and night.
- `smoke-perf`: the table above (`SMOKE_PERF_ROUNDS`).
- `tests/smoke-veil.test.ts` (16): heart ~0, rim a ghost, outside 1, monotonic; smokeExtent's swell and thinning;
  above the top, a cloud on a crate top; a tunnel opens and refills; a shooter's own tunnel keeps its root shut; a blast
  hole; clouds add up; the camera's tilt; the bubble; the local minimum; the column integral against a sum; the
  profile; the GLSL constants; tag opacity; teammates keep their tags, enemies fade.

## Tuning knobs

`VEIL` (extinction, inner / outer, full / top, carveEdge, root, localMin, bubble, depthCut) and `TAG_VEIL` in
`client/smoke-veil.ts` (the GLSL reads them); `SMOKE_SELF_SUN`, `SMOKE_SUN_MIN`, `SMOKE_SELF_SKY`, `SMOKE_SKY_MIN`,
`SMOKE_LAMP_MAX` and `smokeBody`'s rim numbers in `glsl/smoke-look.ts`; `PUFF_ALPHA` in `effects-blasts.ts`; the glow
scatter (`scattered()` in `glsl/particles.ts`).

## Files of other tracks edited (surgically)

- soldier: `render/glsl/entity-common.ts` (the prelude includes `SMOKE_VEIL`: additive), `entity-soldier-common.ts`
  (`veilBody`, `smokeLitAt`, `gVeilFloor`; one call at the end of `bodyOutAt`), `entity-soldier.ts` (the local player's
  floor), `entity-soldier-shadow.ts` (one line).
- effects: `render/glsl/particles.ts`, `render/glsl/smoke-carve.ts` (`carveRootMask`, `carveOpen`'s roots),
  `render/glsl/entity-grenade.ts`, `client/systems/effects-blasts.ts` (`PUFF_ALPHA`, `lowestFirst`).
- ui: `ui/floaters.ts` (`renderTags` takes an opacity), `ui/game-ui.ts` (`smokeVeil` for tags and blips).
- feedback: `tests/feedback-sight.test.ts` (the pinned `carveOpen` call).
- lead: `tools/scenarios/index.ts` (one line).

## Open issues

- ~~Smoke does not stop light~~: fixed in the smoke-lights round ([smoke-lights.md](smoke-lights.md)): lamps,
  flashlights and flashes are dimmed by the smoke on their path (per-light smoke rows), and a cloud's puffs are lit per
  fragment by the lights crossing smoke. The sun's shadow still ignores the cloud (no cloud shadow on the ground):
  that would be `sunShadow`.
- Puffs are lit per corner by the lights that cross no smoke (a light close to one lights its whole quad, capped).
- A tunnel is cut through the whole column (the sim's carves are 2D, as the look already drew them), so from above a
  fresh tunnel shows the floor and whoever stands in it; physically the smoke over a tube at chest height would still
  hide him.
- With the fog of war on, an enemy's muzzle flash inside a cloud is hidden outright by the effects' fog rule (the
  eye cannot see the point), not shown as a glow; with it off it is the scattered glow above.
- The GPU sees at most `MAX_CARVES` (32) holes, the newest; the CPU veil every hole the sim keeps (16 per cloud).
- Spectating with no local soldier, the bubble stays where the eye last was.
- At noon the cloud reads as a soft grey relief against the bleached sand (the sun overhead lights every top alike).

## Fix round: the cloud drifts

PLAN §3 says the cloud "swells for 2 s, drifts and blocks sight". It now does, in the sim: `stepSmokes` moves each
cloud's centre by `SMOKE_DRIFT` (0.092, 0.038) m/s — the direction of the effects' `DRIFT`, slower, about 1.5 m
over its life — and its carves with it, as long as the centre stays over ground as high as the canister's (it slides
along a wall, never climbs off or onto a crate). `SmokeCloud.originX / originY` (appended) keep where the canister
lies: the effects draw it and its first-seconds hiss there. Nothing else changed: the sim's line of sight, the eye
row (`smokeDisc`), the veil (CPU and GPU: `groundAt` of the centre, the canister's ground by the rule above) and the
puffs all read the cloud's centre from the state, so they stay in step. `tests/smoke-drift.test.ts`.
