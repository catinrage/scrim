# Audio track — synthesized, spatial sound for every sim event

Everything you hear in the sandbox (PLAN §3 "What you hear", §5 "Audio"), built on Sonic Sense's audio engine and
director. Every sound is synthesized at runtime; nothing is sampled.

## Modules (`src/audio/`)

| File | What |
| --- | --- |
| `engine.ts` | `AudioCore`, ported from Sonic Sense: buses, a generated courtyard reverb, noise buffers, `tone` / `burst` plus new `ring` (struck partials) and `click`. New: `channel()` places a voice from a `Placement` (delay, gain, air low-pass, pan) and claims it from the voice budget; `echoes()` adds wall-echo taps; `setMuffle()` (flashbang); `setVolumes()`; a limiter; `useContext()` for offline rendering |
| `spatial.ts` | Pure: `distanceDelay` (343 m/s), `distanceGain(d, half, max)`, `distanceCutoff` (air absorption), `panFor(dx, viewWidth)` (screen x), `place()` / `placeDirect()`; wall muffle `WALL_CUTOFF` / `WALL_GAIN` |
| `voices.ts` | Pure: `VoiceBudget` — per-kind limits (`VOICE_LIMITS`), a total (`MAX_VOICES` 56), steal the oldest, drop a newcomer when every candidate is younger than `MIN_STEAL_AGE` (30 ms), priority voices for the local player. Preallocated slots |
| `echoes.ts` | Pure: `probeRoom(map, x, y)` — Sonic Sense's `echoTaps`: 16 rays, each wall hit becomes a tap (delay = 20 ms + path out and back at 343 m/s, gain by distance and wall height, pan toward the wall, darker when far), merged within 25 ms, the 6 strongest; a covered roof adds a tap; `enclosure` 0..1 drives the reverb send. `RoomCache` memoises per tile |
| `surfaces.ts` | Pure: surface → `stepSound`, `casingSound`, `bounceSound`, `impactSound`; `bounceGain(speed)` |
| `cues.ts` | Pure: sim event → `Cue`s (`cuesFor` / `cuesOf`), one handler per `SimEventType` (a `Record`, so the compiler insists on every kind). `CUE_INFO`: voice kind, reach, duration, reverb per cue |
| `recipes.ts` | `RECIPES` (cue → synthesis) and `playCue(core, cue, placement, room)`, shared by the game and the WAV tool |
| `synth-guns.ts` | Carbine, Scattergun, Longshot, Sidearm (crack + body + thump + tail, plus the Longshot's rolling second tail and the carbine / pistol action click), knife slash / stab, pump and bolt cycles, dry fire, reload keyframes per weapon, draw per weapon |
| `synth-world.ts` | Impacts by surface (crack, thock, ping, puff; knife clink), ricochet whine, wet body hit, dummy thwack, hit-marker tick (kill: double tick + dink), hurt thud, whizz-by, death / dummy fall / dummy up, footsteps by surface, casings, pickup, drop, scope, flashlight |
| `synth-grenades.ts` | Pin, throw, bounce by surface (tin-can ring for smoke canisters), HE boom, debris rain, flashbang, smoke hiss; `Ringing` (the tinnitus: two beating tones on the post-muffle bus) |
| `ambience-mix.ts` | Pure: `daylight(hours)`, `ambienceMix(hours, sheltered, hum)` (wind always, birds by day, crickets by night, crossfading at dusk / dawn), `lampHum(x, y, lamps)` |
| `ambience.ts` | `Ambience`: wind (brown noise, sweeping band, gusts, a thin whistle), two crickets (tone × fast pulse × slow train), lamp hum — continuous graphs whose levels follow the mix — and bird calls scheduled every few seconds by day |
| `catalog.ts` | `SOUNDS`: every sound by name (65) for `play` / `list` and the WAV tool; synthetic rooms (a 40 m yard, a covered tunnel) |
| `director.ts` | `AudioDirector`: subscribes to every sim event, routes cues, places them (listener, walls via the sim's `clearLine`, echoes from `RoomCache`), ducks a soldier's previous shot tail on the next shot, follows the local player's `flashBlind` (muffle + ringing), volumes, ambience; `reset` / `leave`; `stats()` |
| `wav.ts` | Pure: `encodeWav` (16-bit PCM) and `levels` (peak, RMS, clipping, tail length) |

Client: `client/systems/audio.ts` (`audioSystem`, one line in `registry-audio.ts`) wraps the director: attaches it,
unlocks the context on the first `pointerdown` / `keydown` / `touchstart`, calls `update()` each frame, and registers
`__echo.ext.audio`.

## Signal chain

```
voice: sources → input ─► distance low-pass ─► pan ─► out (distance / wall gain; stealing fades it) ─► sfx
                   └─► echo taps (delay → low-pass → gain → pan) ────────┘      └─► reverb send (× room enclosure)
sfx + ambience + reverb ─► mix ─► muffle low-pass (flashbang) ─► master (volume) ◄─ post (ringing) ─► compressor ─► limiter
```

- **Listener**: the local soldier (the camera centre while dead). Pan comes from the source's screen-x offset from
  the listener (`dx / (viewWidth / 2) × 0.8`, capped at 0.9), so zooming out narrows it; the camera never rotates.
- **Distance**: delay `d / 343`; gain `1 / (1 + d / half)`, fading to 0 between 70 % and 100 % of `max` (beyond it the
  cue is not played at all); low-pass `18 kHz / (1 + d / 9)` (≥ 450 Hz). Shots: half 9 m, max 110 m; HE: 14 / 160;
  footsteps: 3 / 24; foley: 2.5 / 16.
- **Walls**: `clearLine` from the source (at least 0.5 m up) to the ear (1.6 m) through the height field: a blocked
  sound is × 0.42 and low-passed to ≤ 750 Hz, and sends half as much to the reverb. Crates do not muffle a shot.
- **Echoes**: shots, HE and flashbangs. In the test yard's open middle a shot answers late and soft off the far walls;
  in the arcade the roof and the pillars answer at once and the reverb send doubles. Beyond 20 m a sound brings only
  its 3 earliest taps, beyond 45 m none (cost; distance has darkened it anyway).
- **Flashbang**: the `blind` cue closes the master low-pass (20 kHz → 280 Hz at full blindness, exponential) and
  starts the ringing (3350 + 3395 Hz); every frame both follow `flashBlind` as the sim holds and fades it.
- **Voice budget** (per kind): shot 12, blast 4 (HE, flashbang, smoke hiss), impact 8, body 6, foley 8, step 8,
  casing 6, grenade 6, whizz 3, ui 4; 56 in all. A stolen voice fades in 20 ms and is then cut from the mix (its
  scheduled sources stop costing the audio thread). A shot ducks the same soldier's previous shot tail to 35 %, so
  auto fire stays clean. Cues with a `gap` merge repeats within it: twelve pellets on one body make one slap
  (15 ms) and one hit-marker tick (40 ms); `hurt` 60 ms, `whizz` 30 ms.
- **Before the first gesture** the context does not exist and events are ignored (no nodes, no cost).
- **No allocation per frame**: `update()` reads the state and moves audio params only when a value changes
  (volumes, muffle, ringing, ambience levels); the local soldier is found with a plain loop. Cues and Web Audio
  nodes are allocated per event.

## What you hear (event → cue)

| Event | Cue(s) |
| --- | --- |
| `shot` | `shot` (per weapon, echoes), `casing` (lands 0.9 m right of the shooter after 0.3–0.85 s, by the floor there), `cycle` (Scattergun pump 0.3 s, Longshot bolt 0.5 s) |
| `impact` | `impact` (wall or floor by surface; knife clink; pellets × 0.6), `ricochet` for 45 % of glancing wall hits |
| `hit` | `bodyHit` / `dummyHit` (not for HE), `hitMarker` for the local player's hits (kill variant), `hurt` when the local player is hit |
| `death` | `death` / `dummyFall` after 0.35 s, by the floor |
| `whizz` | `whizz` for the local player only, panned to the side the round passed |
| `reload` | `reload` per stage (start, magOut, magIn, shell, bolt = charging handle / slide / bolt / pump); nothing for done / cancel |
| `switch`, `melee`, `dryfire`, `pickup`, `drop`, `flashlight` | `draw` (per weapon), `melee` (slash / stab), `dryfire`, `pickup`, `drop` (after 0.3 s, where it lands), `flashlight` |
| `scope` | `scope` (local only) |
| `pin`, `throw`, `bounce` | `pin`, `throw` (lob softer), `bounce` (surface, louder with speed) |
| `explode` | `explode` (echoes) + `debris` 0.45 s later |
| `flash`, `blind` | `flashbang` (echoes); `tinnitus` for the local player (muffle + ringing) |
| `smoke` | `smoke` (pop + 4 s hiss) |
| `step` | `step` by surface when `loud` (running); walking is silent |
| `dummyReset` | `dummyUp` |
| `spawn`, `bullet`, `rest`, `smokeEnd` | silent |
| `leave`, `reset` | forget the soldier's last shot; `reset` also fades every voice, stops the ringing and opens the muffle |

## Debug (`__echo.ext.audio`)

`unlock()` (the shot harness may start audio without a gesture) → context state; `list()` → sound names;
`play(name, x?, y?)` → plays a catalogued sound near the listener or at a world point (a priority voice);
`stats()` → state, events, cues, culled, `played` counts by name, `name:weapon` and `name@surface`, active voices,
admitted / stolen / dropped, muffle, ringing, ambience, rooms probed, sources started, audio clock;
`room(x, y)` → the echo taps and enclosure heard there.

## Tools

- **`bun tools/render-sounds.ts [outDir] [name…]`** renders every catalogued sound, plus `flashbang-blind` (bang,
  ringing and muffle following the sim's blindness curve, with shots through it), `ambience-day` / `-night` /
  `-arcade` and `firefight` (six shooters for 4 s: the budget's stress test), through the game's own engine on an
  `OfflineAudioContext` in headless Chrome (no WebGL, ~15 s for all 70). It writes `<name>.wav` (16-bit, 44.1 kHz),
  `summary.json` and `sheet.png` (waveform over a log-frequency spectrogram per sound), prints peak / RMS / tail per
  sound, and fails on clipping or silence. Current levels: shots −2 to −5 dBFS peak at 3 m, the firefight −2.6 dBFS
  (limiter), nothing clips.
- **`bun tools/shot.ts audio`** (tools/scenarios/audio.ts): unlocks audio, fires every gun into the range dummy and
  reloads each, dry-fires, draws and swings the knife, drops and picks up the carbine, runs on sand, earth and paving
  (wood is played directly: the test yard has no planks; the scenario runs on planks once a map has them), walks
  (must stay silent), throws HE, flash and smoke, then lets a 2 v 2 firefight run round the player. Fails if any of
  27 expected sounds never played, walking made a sound, the voice budget was exceeded, or the ambience never
  started. It shrinks the viewport to 320 × 180 (see below) and runs in 8–17 s after the shader build. Each phase logs
  the audio clock, sources started, the voice budget and how long the next frame takes.

## Tests

`tests/audio-*.test.ts` (pure logic, no AudioContext):

| File | Covers |
| --- | --- |
| `audio-cues` | Every `SimEventType` → the expected cues (exhaustive fixture); every cue has a recipe and a budget entry; walking silent; casings to the right, by floor; one shot per gun, pump / bolt cycles; wall vs floor impacts, ricochet chance; hits, markers and hurt (HE has no bullet slap); deaths; whizz local-only and panned; reload stages; missing soldiers; scope / ringing local-only; grenade cues; drops; pellets quieter |
| `audio-spatial` | 343 m/s delay, attenuation curve and earshot, air absorption, wall muffle, pan by screen x and zoom, direct cues |
| `audio-echoes` | Open field (no taps) vs small room vs covered tunnel; physical delays, nearer = louder and brighter; pan toward the wall; crates reflect less than walls; ≤ 6 taps in order, finite; a sound on a block; the per-tile cache |
| `audio-voices` | Kind limits, steal oldest, drop a simultaneous burst, expiry, kinds independent, total cap, priority, a 2000-shot firefight within limits, drain |
| `audio-surfaces` | Step, casing, bounce and impact families for every surface and material |
| `audio-ambience` | Noon / night / golden hour / dusk crossfade / wrap, shelter, lamp hum |
| `audio-wav` | WAV header and samples, clamping, levels |

## Contract changes

None. The track only added its own files (`src/audio/**`, `client/systems/audio.ts`, `registry-audio.ts`,
`tools/scenarios/audio.ts`, `tools/render-sounds*`, `tests/audio-*`). It reads `settings.volumeMaster / volumeSfx /
volumeAmbience / timeOfDay`, the sim's `clearLine` (`sim/los.ts`) and `traceTiles` (`sim/hitscan.ts`), `GameMap`
queries (`floorSurface`, `isCovered`, `heightAt`) and the map's lantern / floodlight props.

## Findings for other tracks

- **SwiftShader frame backlog (lead, every scenario author):** every `debugStep` renders one full frame, and under
  SwiftShader at 1280 × 720 they queue up in the GPU process: after ~50 debugSteps a `snap()` timed out (30 s), and a
  frame after the grenade phase took 50–80 s to appear — with audio left locked too, so it is not audio. Scenarios
  that do not need pictures can `page.setViewportSize({ width: 320, height: 180 })` first (the audio scenario does);
  it may be worth checking whether something after a flashbang / smoke is unusually expensive to render.
- **Chrome's DynamicsCompressor warms up**: for ~0.25 s after a context starts it attenuates (a tick at 6 ms came out
  23 dB quieter than at 0.3 s). Harmless live; the WAV tool pre-rolls 0.35 s and trims it.
- **Settings panel (ui):** the three volume sliders take effect at once (the director compares every frame).
- **Sound pings (world+light, M6):** the visual rings for unseen gunfire / footsteps could reuse `CUE_INFO[...].reach`
  and the director's wall test for "heard but not seen".

## Tuning knobs

`CUE_INFO` (reach, duration, reverb, gap per cue), `RICOCHET_CHANCE`, casing / cycle / fall / drop delays (`cues.ts`);
`SHOTS` per gun (`synth-guns.ts`); `VOICE_LIMITS`, `MAX_VOICES`, `MIN_STEAL_AGE`; `WALL_CUTOFF` / `WALL_GAIN`, air
absorption and pan width (`spatial.ts`); `ECHO_RAYS`, `MAX_TAPS`, `ECHO_RADIUS`, reflection strength (`echoes.ts`);
`ECHO_MID` / `ECHO_FAR` (`recipes.ts`); `TAIL_DUCK`, `MUFFLE_PER_BLIND` (`director.ts`); muffle range and limiter (`engine.ts`); ambience levels and bird gaps
(`ambience.ts`); daylight hours, shelter and lamp reach (`ambience-mix.ts`).

## Open issues

- Slow motion does not slow or pitch the sound.
- No Doppler, no HRTF: stereo panning only (the camera looks straight down, so front / back is not heard).
- Echo taps are probed from the tile centre and ignore wall materials (sandbags reflect like stone); props (palms,
  barrels) do not reflect.
- A grenade coming to rest makes no rolling sound (`rest` is silent).
- The dust yard map (world+light) may add surfaces with planks; the scenario already looks for them.
- In `?manual` runs the sim outpaces real time, so the budget drops more than it would live (the scenario checks what
  played, not how often).
