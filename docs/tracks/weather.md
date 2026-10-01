# Weather round — rain, snow, thunder, wind, mist

The user's request:

> rain, snow, thunder, wind, mist/fog — each one as realistic as possible

without sacrificing performance, and playable at every commit (the user play-tests `main` live).

## In the sandbox panel

`F1` › **Weather**: a preset (Clear, Windy, Mist, Rain, Storm, Snow, Blizzard), its **Intensity** (0–1, default 0.8),
the **Wind** (0–18 m/s, named on the Beaufort scale; picking a preset moves it to the preset's own, `PRESET_WIND`) and
**Wind from** (a compass bearing). All four are remembered with the preferences (`ui/prefs.ts`). A change never pops:
each part of the sky eases toward its target at its own pace (`BLEND`: rain starts in a few seconds, mist rolls in
over ten), and the ground keeps a memory (it wets, floods, dries, whitens and melts over minutes).

## What each weather does

Numbers at the default intensity (0.8). *Sight* is the sim's `rules.visibility`: bots see no enemy farther, and the
player's fog of war stops there too (both are capped anyway: bots at 40 m, the player's eye at 48 m). *Hearing* is
the share of their range at which bots hear running steps.

| Preset | Wind | Sight | Hearing | What you see and hear |
| --- | --- | --- | --- | --- |
| Clear | 2 m/s | — | 100 % | The old default breeze. Nothing is drawn, nothing plays, and the scene is drawn without the weather's code (below). |
| Windy | 9 m/s | 50 m | 85 % | Palms and awnings thrash, gusts come and go (slow noise, a little veer); sand streams over the sand and packed earth in snaking wisps carried in broader sheets; a sand-coloured haze (flashlight beams and floodlight cones show in it); gusts in the wind bed; smoke drifts faster; a thin deck of cloud. |
| Mist | 0.8 m/s | 12.5 m | 100 % | Ground mist in drifting banks with clear lanes between them, pooled against walls and in corners, thinner under the roofs, thickest on the floor and thinning upward (a 2 m scale height): everything stands in it at its own height — a soldier walking into a bank loses his feet before his head, a palm's crown reads clearer than its trunk, the awnings and roofs are veiled too — and the distance fades into it, a little less high up; lamps glow in halos and cone lights draw beams, cut by the same occlusion rows that shade them. |
| Rain | 3.5 m/s | 27 m | 56 % | A full deck: the sun goes (2 % of it left), shadows soften, the light turns cool grey and the eye opens up. Streaks run toward the view's centre as the drops fall away from the camera, slanted by the wind, each drawn over one exposure (motion blur), bigger and softer near the lens. Flecks of spray where they land. The ground darkens and shines within half a minute; lamps, muzzle flashes and lightning stretch into long streaks on it; puddles gather in low spots and joints over a couple of minutes, ringed by the rain, mirroring the sky. Covered floors stay dry; roofs and the awnings' valances drip, and keep dripping ~40 s after it stops. Sound: the hiss all round, the patter close by, drumming on the roof above you (the rain outside muffled), rain on canvas under the awnings, plinks off roof edges, splashing running steps. |
| Storm | 11 m/s | 24 m | 30 % | Rain in a gale, and lightning every ~12 s (never closer than 3.5 s): two to four strokes flicker down one channel; for that moment the strike is the sun — a blue-white light from its side throwing hard shadows across the map (softer for a distant one), the cloud deck lit, a glow at the screen's edge toward it — stunning at night. Thunder comes distance / 343 m/s later: a crack when it is close (< 900 m), then the long roll. |
| Snow | 2.5 m/s | 35 m | 88 % | Flakes of every size at every depth: the lens is focused on the ground, so the near ones are big soft discs that pass fast (parallax), the far ones small and sharp; each swirls on its own little circle on the wind. Snow settles on open floors, tops and props (never under a roof) over a minute or two, deeper in the lee of walls (downwind); footprints last up to six times longer; the world is hushed (sound effects lose their top end) and running steps crunch. It melts slowly afterwards (fast in rain), and the melt wets the ground. |
| Blizzard | 14 m/s | 12.7 m | 53 % | Dense snow in a gale: flakes streak, blowing snow races over the snow in sheets, the gale scours the open and piles the lee drifts, and little can be seen. |

## The pieces

| Where | What |
| --- | --- |
| `sim/weather.ts` | The sim's side (pure, integer-hashed noise): `windAt(rules, time)` — the base wind with slow gusts and veer, the one function the sim and every drawing use; `withinVisibility`; `CLEAR_VISIBILITY` (1000: no limit); `DEFAULT_WIND` |
| `sim/state.ts` | `SimRules` appended `windX`, `windY` (m/s, the way it blows), `visibility` (m), `stepHearing` (0.3–1) |
| `sim/blast.ts` | `smokeDrift(rules, time)`: a cloud drifts at `SMOKE_WIND_SHARE` (5 %) of the wind, gusts included, ≤ `SMOKE_DRIFT_MAX` (0.3 m/s); the default breeze gives the old ≈ 0.1 m/s |
| `sim/bot-senses.ts` | Bots see no enemy beyond `rules.visibility`; they hear running steps at `SENSES.hearStep × rules.stepHearing` |
| `client/weather.ts` | Presets (`WEATHER_LOOK`, `PRESET_WIND`), `WeatherState` (the mix easing toward the panel, the ground's memory: `stepGround`, the roofs' `drain`, the lightning), the rules (`rulesOf`: Koschmieder's V = 3.912 / σ from `EXTINCTION` per part, ≥ `MIN_VISIBILITY` 8 m; `stepHearingOf`), `PRECIP_BUDGET` |
| `client/game.ts` | Steps the weather once a frame on game time (slow motion slows it, a pause stops it) and pushes the rules into the sim when they change (`weatherRulesDiffer`) |
| `client/visibility.ts`, `client/sight.ts` | `eyeSight(rules)` = min(`EYE_SIGHT_MAX` 48, `rules.visibility`): `canSee`, `canSeeSoldier`, the radar, the CPU eye row; the GPU eye row reads it from `uWeather2.w` |
| `client/weather-sky.ts` | `overcastSky` (the deck: sun to 2 %, softer shadows, the sky's light becomes the cloud's), `overcastExposure`, `gustOf`, `lightningSky` (a flash overrides the sun's direction, colour and softness) |
| `client/lightning.ts` | When strikes come, how far (280 m – 7 km) and from where, their strokes (`strikeFlash`), `SOUND_SPEED` |
| `client/weather-roofs.ts`, `weather-cover.ts` | Where roofs drip (roof edges, awning valances); where snow may lie and the lee of walls (the CPU twins of the shader's rules, tested on Dust Yard) |
| `client/systems/weather.ts` (+ `weather-drips.ts`) | World registry, after the sky: the frame's wind and gust, the overcast, the flash, the drips (lit droplets that splash), the `WeatherView` and the precipitation counts; `__scrim.ext.weather` |
| `client/systems/ambience.ts`, `effects-blasts.ts`, `effects-impacts.ts` | Dust motes on the wind (thicker in a strong wind over dry sand, washed out of the air by rain and snow); wisps and blast smoke drift on the one wind; footprints in snow (`SNOW_PRINT_*`) |
| `render/weather.ts`, `glsl/weather-precip.ts`, `glsl/weather-snow.ts` | The weather pass: rain, splashes and snow as instanced quads with no per-drop data (each instance hashes its drop from its index and cycle), depth-tested, premultiplied, after the lit particles; `weatherOnScene` |
| `glsl/weather-surface.ts` | In the scene: `applySnow` (before the decals, so blood and prints lie on it), `applyBlowing` and `applyWeatherSurface` (wet, puddles, ripples; after the decals); `wetness` per material |
| `glsl/weather-mist.ts` | `applyMist` (after the fog of war, also with it off): the banks' layer, the distance fade, the mist's own light, the lamps' in-scatter in closed form; `mistVeil`, `mistTransmit` (how much of a glow gets through), `mistOver` (a premultiplied shadow or ring under the mist); `MIST_PROFILE` and its CPU twin `mistVeilAt`. Every entity takes it at its own fragment's point and height: props and awnings (`propOut`, `roofOut`: the fog of war still judged over the base), soldiers, dummies and dropped weapons (`bodyOutAt`), their shadows and rings, grenades and their footprints, pools; lit particles (smoke, flares, fire and tracers too); glows scatter and flames dim by `mistTransmit` |
| `render/weather-free.ts` | The weather-free copies of the scene, every entity look and both particle batches (`NO_WEATHER`), built in the renderer's queue and drawn while `weatherOnScene` is false |
| `glsl/lighting.ts` | `specLobe`: on a water film a light's highlight stretches toward the eye (`gStreakX/Y`, set by `applyWeatherSurface`) |
| `glsl/entity-props.ts` | Props wet (darker, a sheen) and carry snow on their sky-facing surfaces, not under roofs |
| `glsl/post.ts` | The lightning's glow at the screen's edge toward the strike |
| `audio/weather-mix.ts`, `weather-sound.ts`, `ambience-mix.ts`, `director.ts`, `engine.ts` | The rain beds (hiss, patter, roof, canvas: one generated texture), drips, splash and crunch on the step's own voice, thunder (scheduled by strike id, delayed by distance), the wind bed's gusts, the snow's hush (a high shelf on the sfx bus, up to −11 dB above 2.2 kHz) |
| `ui/sandbox-panel.ts`, `ui/weather-format.ts`, `ui/prefs.ts` | The panel's Weather group, Beaufort names and compass points, remembered settings |

## Rendering notes

- **Frame block** appended `uWeather` (rain, snow, mist, σ), `uWeather2` (wet, puddles, snow cover, sight), `uWeather3`
  (dust, blowing snow, flash, storm), `uWeather4` (flash direction, overcast), `uWeather5` (the mist's and the sand's
  drift: the wind integrated on the CPU, so the patterns move with it and never jump when it changes).
- **Order in the scene**: material → snow → decals → blowing sand and snow → wet and puddles → shade (the wet streak
  lobe) → fog of war → mist. Rain and snow never fall over a covered tile below its roof (`openAir`), and stop at the
  top of the tile they fall on (a crate, a wall); walls hide them through the depth buffer.
- **Weather-free copies** (`render/weather-free.ts`): the scene (`SCENE_CLEAR_FS`), every entity look and both
  particle batches are built twice, with the weather's code and without it (`#define NO_WEATHER` compiles out the
  mist, the streak lobe, the props' wet and snow), and the renderer draws the copies whenever
  `weatherOnScene(view.weather)` is false — every part reaches exactly 0 in clear weather (the mix snaps to its
  target, the ground dries and melts linearly). A uniform branch round the calls did not help: the cost was the
  larger programs' register pressure, not their work. The copies are built with the rest before the renderer is
  ready (a driver that claims background compilation but blocks when asked froze the game 26 s when they came in
  later). A driver that builds a program's pipeline only on its first draw (the WSL harness's) builds the weather's
  set at the first change of weather; `weatherNow` in the scenarios waits for that frame. Drawing both sets on the
  first frame instead would double every scenario's warm-up there (24 → 48 s).
- **Lightning** reuses the sun's shadow march: for the length of a flash the sun comes from the strike.

## Performance

GPU time per pass (`__scrim.ext.perf` timer queries, `weather-perf`: 1920 × 1080, golden hour, the courtyard, medians of
5 rounds; RTX 3070 Laptop under WSL). Ground as the scenarios set it (rain: wet, puddles 0.75; storm 0.95; snow cover
0.8; blizzard 1).

| Preset | Frame (ms) | Scene | Weather pass | Entities |
| --- | --- | --- | --- | --- |
| Clear | 1.398 | 0.969 | 0 | 0.200 |
| Windy | 1.563 | 1.124 | 0 | 0.204 |
| Mist | 1.702 | 1.236 | 0 | 0.223 |
| Rain | 1.793 | 1.322 | 0.015 | 0.225 |
| Storm | 1.806 | 1.332 | 0.024 | 0.225 |
| Snow | 1.777 | 1.308 | 0.011 | 0.227 |
| Blizzard | 2.007 | 1.405 | 0.020 | 0.228 |

(Measured on a quiet GPU before the mist reached the entities, below.)

- **Clear costs nothing**: `weather-perf-ab` (8 alternating rounds in one session) — as drawn (the weather-free
  copies): scene 0.978 ms, entities 0.204, lit 0.020; the full programs: 1.018, 0.208, 0.022. The price is at load:
  the copies are 15 more programs to build (on the WSL harness, whose compiler works one program at a time, the
  page is ready in ~10 s instead of ~5).
- **The mist over the entities** costs the entities pass ≈ 0.07 ms in mist and a blizzard (0.224 ms clear, 0.299 mist,
  0.305 blizzard in one session, while other agents shared the GPU): every covered fragment takes the mist once,
  shadows and awnings included.
- **Where rain's scene time goes** (a `sceneVariant` lab at the harness's default size): the haze and the lamps'
  glow in it ≈ 60 %, the puddles ≈ 25 %, their ripples ≈ 10 %.
- **Budgets by graphics quality** (`PRECIP_BUDGET`, at full rain / snow): low 1,600 drops, 420 splashes, 1,800
  flakes; medium 3,200 / 820 / 3,500; high 5,200 / 1,300 / 6,000. The pass binds nothing when nothing falls.
- **CPU**: no per-drop data; a handful of drip particles in view; the rain's audio beds are built the first time it
  rains and only move params when a value changes.

## Tuning knobs

| Knob | Where |
| --- | --- |
| Preset looks, winds, blend rates, ground rates (`GROUND`), extinction per part, `MIN_VISIBILITY`, hearing mask, `ROOF_DRAIN` | `client/weather.ts` |
| Gust strength, pace and veer | `sim/weather.ts` `WIND` |
| Overcast sun, softness, scatter, hue, exposure; the flash's radiance, day share, softness near / far | `client/weather-sky.ts` |
| Strike gap, wait, distances, stroke decay, glow | `client/lightning.ts` `LIGHTNING` |
| Mist scale height, depth, top, haze floor, fade height (`MIST_PROFILE`); albedo, lamp glow | `glsl/weather-mist.ts` |
| Puddle basins, ripples, wetness per material, snow depth and lee, blowing streaks | `glsl/weather-surface.ts` (lee: `client/weather-cover.ts` `LEE_*`) |
| Drop width, exposure, alpha, box height; splash size and life | `glsl/weather-precip.ts` |
| Flake sizes, exposure, box height, defocus | `glsl/weather-snow.ts` |
| Drip rate, the drain's share, droplet colour | `client/systems/weather-drips.ts` |
| Footprints in snow (colour, strength, life) | `client/systems/effects-palette.ts` `SNOW_PRINT_*` |
| Rain layers, shelter cutoff, drips at an edge, snow's hush; thunder level and crack range | `audio/weather-mix.ts`, `audio/engine.ts` (`HUSH_*`), `audio/weather-sound.ts` |

## Scenarios (`tools/scenarios/weather.ts`)

- `weather`: every preset at golden hour and at night (the courtyard, close up, the arcade's roofs and awnings, the
  floodlit east, a fire); `WEATHER_ONLY=rain,snow`, `WEATHER_TIMES=golden`. Lightning strikes only by hand, so
  stills repeat.
- `weather-clip` (`SHOT_VIDEO=1`, `WEATHER_CLIP=rain|snow|…`, `WEATHER_TIME`): a real-time walk through it.
- `weather-thunder`: a strike by hand at golden hour and at night: its flash, its flicker and after.
- `weather-perf` (`WEATHER_PERF_TIME`, `WEATHER_PERF_ROUNDS`) and `weather-perf-ab`: the numbers above.
- `weather-sight`: the GPU's eye row against the CPU's in clear air and mist, both stopping at the sim's visibility;
  fails if more than 1 % of texels differ (measured: 0 of 2,048 in clear, mist 0.4 / 0.75 / 1 and a blizzard).

## Tests

`tests/sim-weather.test.ts` (the wind: pure, smooth, gusts within bounds, a gale drifts smoke identically in two
sims; bots lose and regain sight with the visibility; rain masks running steps), `weather-state.test.ts` (presets,
blending without pops, the ground's memory, rules, the clear scene program), `weather-ui.test.ts` (overcast light,
the panel's words, remembered settings, the wind bed and the day's sounds), `weather-sight.test.ts` (one sight limit
for `canSee`, `canSeeSoldier` and the bots, mutual sight, the eye row in mist, the GPU row reads the frame's sight),
`weather-rain.test.ts` (roofs and drips, the sound of rain in the open and under a roof, canvas, the snow's hush,
splashing steps, the drop texture, the pass's budget and roof rule), `weather-thunder.test.ts` (strikes, flicker, the
flash's light, thunder's delay), `weather-snow.test.ts` (where snow lies, lee drifts, prints, the flakes' budget), `weather-mist.test.ts` (the mist's
profile, every entity and particle under it, the weather-free copies);
`smoke-drift.test.ts` and `heights-sight.test.ts` follow the new rules.

## Open

- Soldiers do not get wet or snowy (their shaders were another track's files during this round); rain passes
  through them only where they hide it by depth.
- Snow lies on tops only: wind-driven snow on wall faces and on the palms' trunks is not drawn.
- Heat melts the snow (the fix round): fires, fire patches and flares (`AreaDef.heat`), burning soldiers
  (`StatusDef.heat`), burning hulls and wrecks, every blast (`explode`: a quick round melt, 0.6 of its radius, ≤ 5 m)
  and the laser's beam (`beam`: a 0.16 m strip under it, a 0.5 m spot where it strikes) stamp the melt map
  (`render/melt.ts`, `client/snow-melt.ts`): bare, wet, dark ground with a ragged edge, taken back from the edge in
  over about 75 s of full snow, and not at all while the snow stops. Props keep their snow.
- The lightning's bolt itself is never seen (the camera looks down at the ground): its light, the lit deck and the
  edge glow carry it.
- Blasts do not stir the mist or the blowing sand; bullets and grenades ignore the wind (by design).
- The weather is the local player's panel setting: a server would own the rules the sim already reads.
