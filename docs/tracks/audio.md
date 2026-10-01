# Audio track — synthesized, spatial sound for every sim event

Everything you hear in the sandbox (PLAN §3 "What you hear", §5 "Audio"), built on Sonic Sense's audio engine and
director. Every sound is synthesized at runtime; nothing is sampled.

## Modules (`src/audio/`)

| File | What |
| --- | --- |
| `engine.ts` | `AudioCore`, ported from Sonic Sense: buses, a generated courtyard reverb, noise buffers, `tone` / `burst` plus new `ring` (struck partials) and `click`. New: `channel()` places a voice from a `Placement` (delay, gain, air low-pass, pan) for an event at context time `at`, and claims it from the voice budget; a voice is disconnected when its budget time is up (80 ms after the fade when stolen); `echoes()` adds wall-echo taps; `setMuffle()` (flashbang; the latest call wins); `setVolumes()`; a 25 Hz subsonic high-pass, compressor, limiter and a soft clipper; `useContext()` for offline rendering |
| `buffers.ts` | White / brown noise, the courtyard impulse response, the soft clipper's curve (pure, tested) |
| `timing.ts` | Pure: `TickClock` (an event keeps its place among the ticks of its frame: the second tick of a 2-tick frame sounds one tick later) and `RepeatGate` (repeats within a cue's gap merge by sim time; the kill tick has its own gate) |
| `spatial.ts` | Pure: `distanceDelay` (343 m/s), `distanceGain(d, half, max)`, `distanceCutoff` (air absorption), `panFor(dx, viewWidth)` (screen x), `place()` / `placeDirect()`; wall muffle `WALL_CUTOFF` / `WALL_GAIN` |
| `voices.ts` | Pure: `VoiceBudget` — per-kind limits (`VOICE_LIMITS`), a total (`MAX_VOICES` 56), steal the oldest, drop a newcomer when every candidate is younger than `MIN_STEAL_AGE` (30 ms), priority voices for the local player, `onRelease` for voices whose time ran out. Preallocated slots |
| `echoes.ts` | Pure: `probeRoom(map, x, y)` — Sonic Sense's `echoTaps`: 17 rays (odd, so mirror walls do not answer in lockstep), each wall hit becomes a tap (delay = 20 ms + path out and back at 343 m/s, gain by distance and wall height, pan toward the wall, darker when far). Same-side taps within 8 ms merge **by power** (reflections off different stretches of wall are incoherent), each tap is capped at `MAX_TAP_GAIN` 0.5, the 6 strongest are kept; a covered roof adds a tap; `enclosure` 0..1 drives the reverb send; `echoEnergy()` = √Σg². `RoomCache` memoises per tile |
| `surfaces.ts` | Pure: surface → `stepSound`, `casingSound`, `bounceSound`, `impactSound`; `bounceGain(speed)` |
| `cues.ts` | Pure: sim event → `Cue`s (`cuesFor` / `cuesOf`), one handler per `SimEventType` (a `Record`, so the compiler insists on every kind). `CUE_INFO`: voice kind, reach, duration, reverb per cue |
| `recipes.ts` | `RECIPES` (cue → synthesis) and `playCue(core, cue, placement, room)`, shared by the game and the WAV tool |
| `synth-guns.ts` | Carbine, Scattergun, Longshot, Sidearm (crack + body + thump + tail, plus the Longshot's rolling second tail and the carbine / pistol action click), knife slash / stab, pump and bolt cycles, dry fire, reload keyframes per weapon, draw per weapon |
| `synth-world.ts` | Impacts by surface (crack, thock, ping, puff; knife clink), ricochet whine, wet body hit, dummy thwack, hit-marker tick (kill: double tick + dink), hurt thud, whizz-by, death / dummy fall / dummy up, footsteps by surface, casings, pickup, drop, scope, flashlight |
| `synth-grenades.ts` | Pin, throw, bounce by surface (tin-can ring for smoke canisters), HE boom, debris rain, flashbang, smoke hiss; `Ringing` (the tinnitus: two beating tones on the post-muffle bus) |
| `ambience-mix.ts` | Pure: `daylight(hours)`, `ambienceMix(hours, sheltered, hum)` (wind always, birds by day, crickets by night, crossfading at dusk / dawn), `lampHum(x, y, lamps)` |
| `ambience.ts` | `Ambience`: wind (brown noise, sweeping band, gusts, a thin whistle), two crickets (tone × fast pulse × slow train), lamp hum — continuous graphs whose levels follow the mix — and bird calls scheduled every few seconds by day |
| `catalog.ts` | `SOUNDS`: every sound by name (65) for `play` / `list` and the WAV tool; synthetic rooms (a 40 m yard, a covered tunnel) |
| `director.ts` | `AudioDirector`: subscribes to every sim event (the cue handlers' own list, `cues.ts` `CUE_EVENTS`), routes cues, times them by sim time (`timing.ts`), places them (listener, walls via the sim's `clearLine`, echoes from `RoomCache`), ducks a soldier's previous shot tail on the next shot (never a stolen one), deafens the local player when a bang — a flashbang's or an HE's — reaches them (its `deafened` status) and then follows the deafness (muffle + ringing), volumes, ambience; `reset` / `leave`; `stats()` |
| `wav.ts` | Pure: `encodeWav` (16-bit PCM) and `levels` (peak, RMS, clipping, tail length) |

Client: `client/systems/audio.ts` (`audioSystem`, one line in `registry-audio.ts`) wraps the director: attaches it,
unlocks the context on the first event that grants user activation (`pointerdown` / `pointerup` / `mousedown` /
`keydown` / `touchend` / `click`: a touch *start* does not), listens again whenever the browser suspends a running
context, calls `update()` each frame, and registers `__scrim.ext.audio`. A failing `new AudioContext()` leaves the game
silent instead of throwing. While the game stands still — paused, or its tab hidden (`visibilitychange`) — it holds
the audio still too (`AudioCore.hold`: the context suspended, so every loop and tail waits where it is; a click in
the pause menu does not start it), and lets it run on when the game does.

## Signal chain

```
voice: sources → input ─► distance low-pass ─► pan ─► out (distance / wall gain; stealing fades it) ─► sfx
                   └─► echo taps (delay → low-pass → gain → pan) ────────┘      └─► reverb send (× room enclosure)
sfx + ambience + reverb ─► mix ─► muffle low-pass (flashbang) ─► master (volume) ◄─ post (ringing)
   ─► high-pass 25 Hz ─► compressor (−18 dB, 4:1) ─► limiter (−2 dB, 20:1) ─► soft clipper (straight to 0.85, ceiling 0.99)
```

- **Timing**: events are timed by sim time. `TickClock` keeps each event's place in its frame's batch of ticks (a
  2-tick frame no longer plays both ticks' shots at once; up to 0.25 s of caught-up ticks are spread out as they
  happened); `RepeatGate` merges repeats by sim time. The voice budget runs on the audio clock, as it must live (a voice
  is only released once the context has really played it).

- **Listener**: the local soldier (the camera centre while dead). Pan comes from the source's screen-x offset from
  the listener (`dx / (viewWidth / 2) × 0.8`, capped at 0.9), so zooming out narrows it; the camera never rotates.
- **Distance**: delay `d / 343`; gain `1 / (1 + d / half)`, fading to 0 between 70 % and 100 % of `max` (beyond it the
  cue is not played at all); low-pass `18 kHz / (1 + d / 9)` (≥ 450 Hz). Shots: half 9 m, max 110 m; HE: 14 / 160;
  footsteps: 3 / 24; foley: 2.5 / 16.
- **Walls**: `clearLine` from the source (at least 0.5 m up) to the ear (1.6 m) through the height field: a blocked
  sound is × 0.42 and low-passed to ≤ 750 Hz, and sends half as much to the reverb. Crates do not muffle a shot.
- **Echoes**: shots, HE and flashbangs. In a 40 m yard a shot answers 137–174 ms later from both sides, √Σg² ≈ 0.21
  (−14 dB); in a covered one-tile tunnel both walls slap back at 24 ms (0.5 each), the roof at 33 ms and the far end
  at 105 ms (√Σg² ≈ 0.81), and the reverb send doubles. Before the review every tap within 25 ms merged into one by
  *amplitude*, so the yard came back as a single mono copy and the tunnel as one tap 3.5 dB louder than the shot (a
  flam). Beyond 20 m a sound brings only
  its 3 earliest taps, beyond 45 m none (cost; distance has darkened it anyway).
- **Bangs** (a flashbang's, and since the radar round an HE's): the local player's `deafened` dose (the `status`
  event, from where it went off) plays the `tinnitus` cue, which closes the master low-pass (20 kHz → 280 Hz at
  deafness 0.87 and up, exponential: `MUFFLE_PER_DEAF` 1.15) and starts the ringing (3350 + 3395 Hz, about −22 dBFS
  RMS at full deafness) 30 ms after the bang reaches the ear, so the bang itself is heard whole; every frame both
  follow the deafness as the sim holds and fades it. A weaker second bang never lifts a stronger first.
- **Voice budget** (per kind): shot 12, blast 4 (HE, flashbang, smoke hiss), impact 8, body 6, foley 8, step 8,
  casing 6, grenade 6, whizz 3, ui 4; 56 in all. A stolen voice fades in 20 ms and is then cut from the mix (its
  scheduled sources stop costing the audio thread); a voice whose time is up is disconnected (the WAV tool checks that
  every one-cue sound falls silent within its `dur`). A shot ducks the same soldier's previous shot tail to 35 %, so
  auto fire stays clean. Cues with a `gap` merge repeats within it: twelve pellets on one body make one slap
  (15 ms) and one hit-marker tick (40 ms) — but the kill tick always sounds; `hurt` 60 ms, `whizz` 30 ms.
- **Before the first gesture** the context does not exist and events are ignored (no nodes, no cost).
- **No allocation per frame**: `update()` reads the state and moves audio params only when a value changes
  (volumes, muffle, ringing, ambience levels); the local soldier is found with a plain loop. Cues and Web Audio
  nodes are allocated per event.

## What you hear (event → cue)

| Event | Cue(s) |
| --- | --- |
| `shot` | `shot` (per weapon, echoes), `casing` (lands 0.9 m right of the shooter after 0.3–0.85 s, by the floor there), `cycle` (Scattergun pump 0.3 s, Longshot bolt 0.5 s) |
| `impact` | `impact` (wall or floor by surface; knife clink; pellets × 0.6), `ricochet` for 45 % of glancing wall hits |
| `hit` | `bodyHit` / `dummyHit` for a round or a blade only, `hitMarker` for the local player's hits (kill variant, never merged away), `hurt` when the local player is hit — all when the round's tracer lands (`client/tracer.ts`) |
| `death` | `death` / `dummyFall` after 0.35 s, by the floor |
| `whizz` | `whizz` for the local player only, panned to the side the round passed |
| `reload` | `reload` per stage (start, magOut, magIn, shell, bolt = charging handle / slide / bolt / pump); nothing for done / cancel |
| `switch`, `melee`, `dryfire`, `pickup`, `drop`, `flashlight` | `draw` (per weapon), `melee` (slash / stab), `dryfire`, `pickup`, `drop` (after 0.3 s, where it lands), `flashlight` |
| `scope` | `scope` (local only) |
| `pin`, `throw`, `bounce` | `pin`, `throw` (lob softer), `bounce` (surface, louder with speed) |
| `explode` | `explode` (echoes) + `debris` 0.45 s later |
| `flash`, `blind` | `flashbang` (echoes); the light is silent |
| `status` | `tinnitus` for the local player's `deafened` dose from somewhere (a flashbang's or an HE's bang: muffle + ringing from when it reaches the ears); the rest silent (P7d) |
| `stance` | `rustle` (down or up) |
| `smoke` | `smoke` (pop + 4 s hiss) |
| `step` | `step` by surface when `loud` (running); walking is silent |
| `dummyReset` | `dummyUp` |
| `spawn`, `bullet`, `rest`, `smokeEnd` | silent |
| `leave`, `reset` | forget the soldier's last shot; `reset` also fades every voice, stops the ringing and opens the muffle |

## Debug (`__scrim.ext.audio`)

`unlock()` (the shot harness may start audio without a gesture) → context state; `list()` → sound names;
`play(name, x?, y?)` → plays a catalogued sound near the listener or at a world point (a priority voice);
`stats()` → state, events, cues, culled, `played` counts by name, `name:weapon` and `name@surface`, active voices,
admitted / stolen / dropped, muffle, ringing, ambience, rooms probed, sources started, audio clock;
`room(x, y)` → the echo taps and enclosure heard there.

## Tools

- **`bun tools/render-sounds.ts [outDir] [name…]`** renders every job of `tools/render-sounds/jobs.ts` through the
  game's own engine on an `OfflineAudioContext` in headless Chrome (no WebGL, ~25 s for all 84): every catalogued
  sound, `flashbang-blind` (bang, then ringing and muffle following the sim's blindness curve, with shots through it
  at 1.0, 3.2 and 5.0 s), `ambience-day` / `-night` / `-arcade`, `firefight` (six shooters for 4 s: the budget's
  stress test) and `firefight-he` (the same with an HE 2 m away during the local player's burst, another at 9 m and a
  flashbang at 12 m: the clipping check), and the measurements — `level-<gun|he|flashbang>` (every loud sound 10 m
  away in the yard), `local-<gun>` (the player's own shots), `delay-0m` / `delay-34m`, `shot-carbine-dry`. It writes
  `<name>.wav` (16-bit, 44.1 kHz), `summary.json` and `sheet.png` (waveform over a log-frequency spectrogram per
  sound), prints peak / RMS / tail per sound, fails on clipping or silence, and (full runs) renders every one-cue sound
  dry and fails if any rings longer than its budget `dur` (the engine disconnects the voice then).
- **`bun tools/shot.ts audio`** (tools/scenarios/audio.ts): unlocks audio, fires every gun into the range dummy and
  reloads each, dry-fires, draws and swings the knife, drops and picks up the carbine, runs on sand, earth and paving
  (wood is played directly: the test yard has no planks; the scenario runs on planks once a map has them), walks
  (must stay silent), throws HE, flash and smoke, then lets a 2 v 2 firefight run round the player. Fails if any of
  27 expected sounds never played, walking made a sound, the voice budget was exceeded, or the ambience never
  started. It shrinks the viewport to 320 × 180 (see below) and runs in ~7 s after the shader build. `?manual` steps
  seconds of sim in milliseconds, and the budget runs on the audio clock, so the scenario waits 0.6 s of real time
  (`settle`) before each first foley check (dry fire, knife, drop, pickup); without it the knife was dropped as
  "simultaneous" with the reload's foley. Each phase logs the audio clock, sources started, the voice budget and how
  long the next frame takes.

## Measured (offline renders, analysed off-line)

K-weighted loudness (BS.1770, max momentary 400 ms, LUFS) and spectra of the renders, after the review:

| Sound | Peak dBFS | Max M LUFS | Attack | Decay to −40 dB | Centroid (first 150 ms) |
| --- | --- | --- | --- | --- | --- |
| HE, 10 m | −2.2 | −17.1 | 3 ms | — (1.8 s tail) | 229 Hz |
| Flashbang, 10 m | −2.4 | −23.2 | 2 ms | — | 642 Hz |
| Longshot, 10 m | −3.2 | −23.8 | 1 ms | 315 ms | 168 Hz |
| Scattergun, 10 m | −3.7 | −22.8 | 1 ms | 277 ms | 343 Hz |
| Carbine, 10 m | −3.8 | −26.1 | 2 ms | 132 ms | 361 Hz |
| Sidearm, 10 m | −5.2 | −28.5 | 1 ms | 98 ms | 462 Hz |

- **Balance**: at equal distance HE > flashbang ≈ Longshot ≈ Scattergun > Carbine > Sidearm (the Sidearm is 11 LU
  under the HE). The player's own shots (0.5 m) peak −2.0 to −3.7 dBFS.
- **Guns**: before the review 80 % of every shot's energy sat below 150 Hz (centroids 130–290 Hz: the sine thump owned
  the peak, and a small speaker would have played a click). The body (band-passed noise) now carries each gun's
  loudness (+8 dB), the thump is 3–4 dB lower; pairwise 1/3-octave spectra differ by 3–9 dB and the decay times by up
  to 3×. The HE gained a mid-range roar (900 → 220 Hz) over its sub punch; the flashbang is brighter than the HE.
- **Mix**: `firefight-he` peaks −0.7 dBFS (soft clipper), no sample clips; DC offset ≤ 0.0001 (it was up to 0.008 from
  the brown-noise tails before the 25 Hz high-pass).
- **Distance delay**: `delay-34m` starts 99 ms after `delay-0m` (34 / 343 = 99 ms). Both carry the compressor and
  limiter's lookahead (2 × 6 ms in Chrome).
- **Rooms** (energy re the first 15 ms of the shot): the yard adds +15 dB at 120–250 ms over the dry shot, the tunnel
  +8.5 dB at 15–60 ms; the tunnel's direct shot is again the loudest moment (it was a 24 ms flam).
- **Flashbang**: the bang's first 25 ms keep their top end (> 2 kHz share −6.3 dB vs −5.2 unblinded, −9.5 before);
  the shot at 1.0 s is muffled (centroid 129 Hz), at 3.2 s partly back (820 Hz), at 5.0 s clear (1150 Hz); the ringing
  holds 1.8 s and is gone by 4.5 s.
- **Soft ground**: a casing in sand was −60 LUFS at 1 m (inaudible); now −45 (8 dB under the tinkle on stone); the
  flashlight click −52 → −45; a weapon or grenade landing in sand +4 dB.

## Explosion deafness (the user's ask after P2)

"When an explosion happens near the character, the sound becomes numb for a short duration, like in real life."
An HE blast now doses `deafened` by distance as the flashbang's bang does (`sim/bang.ts`; whole within 3 m, out by
14 m, half through a wall), so the director's muffle and ringing follow it: numb ~4 s at arm's length (1.5 s held,
then 0.4/s), ~2 s at 8 m, lifting smoothly (the master low-pass opens exponentially as the deafness fades; the ringing
follows it and is released under 0.015). Measured live (`radar-he`, an HE 2.5 m off): muffle 1, ringing, one
tinnitus cue at the blast; 2 s on deafness 0.76, muffle 0.87, still ringing; 4.5 s on clear.

**Fixed on the way**: the director listened to a hand-kept list of the sim's first 28 events. P2 moved the tinnitus
cue onto the `status` event and the crouch round added `stance`, so the bang's ringing and the crouch's rustle were
never played in the game (a bang only closed the muffle, from the frame after it, not when it reached the ears), and
the `audio` scenario's `tinnitus` check could not pass. It now subscribes to `CUE_EVENTS` (the handlers' keys: one per
event, the compiler insists), so an appended event is heard as soon as it has a handler (`audio-director-events`
test). The `audio` scenario passes again ("after the flashbang: muffle 1, ringing true, played 2 ringing cue(s)": the
HE before it now rings too).

## Tests

`tests/audio-*.test.ts` (pure logic, no AudioContext):

| File | Covers |
| --- | --- |
| `audio-cues` | Every `SimEventType` → the expected cues (exhaustive fixture); every cue has a recipe and a budget entry; walking silent; casings to the right, by floor; one shot per gun, pump / bolt cycles; wall vs floor impacts, ricochet chance; hits, markers and hurt (HE has no bullet slap); deaths; whizz local-only and panned; reload stages; missing soldiers; scope / ringing local-only; grenade cues; drops; pellets quieter |
| `audio-spatial` | 343 m/s delay, attenuation curve and earshot, air absorption, wall muffle, pan by screen x and zoom, direct cues |
| `audio-echoes` | Open field (no taps) vs small room vs covered tunnel; physical delays, nearer = louder and brighter; pan toward the wall; crates reflect less than walls; ≤ 6 taps in order, finite; a sound on a block; the per-tile cache; no tap above `MAX_TAP_GAIN` and a multi-tap tunnel slap; the yard answers late from both sides at −10..−20 dB; echo energy tunnel > room > yard > field |
| `audio-voices` | Kind limits, steal oldest, drop a simultaneous burst, expiry, kinds independent, total cap, priority, a 2000-shot firefight within limits, drain, release of rung-out voices (not stolen or drained ones) |
| `audio-timing` | Tick clock (one tick, two ticks in a frame, a caught-up batch, restart, cap); repeat gate (pellets merge, independent names, the kill tick never merged, restart) |
| `audio-buffers` | Soft clipper: identity under the knee, monotonic, never full scale |
| `audio-surfaces` | Step, casing, bounce and impact families for every surface and material |
| `audio-ambience` | Noon / night / golden hour / dusk crossfade / wrap, shelter, lamp hum (only while lamps burn, dusk to dawn) |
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
- **Lamps (world+light):** the lamp hum now only plays while lamps burn (dusk to dawn, `1 − daylight`), matching
  map-lights' planned night-only lamps. If floodlights stay lit by day, give the audio a "lit" flag per prop.
- **Latency:** Chrome's DynamicsCompressor has a 6 ms lookahead; the master chain (compressor + limiter) adds 12 ms to
  every sound, on top of the 6 ms scheduling lead. Worth knowing if the gunfeel ever seems late.
- **Sound pings (world+light, M6):** the visual rings for unseen gunfire / footsteps could reuse `CUE_INFO[...].reach`
  and the director's wall test for "heard but not seen".

## Tuning knobs

`CUE_INFO` (reach, duration, reverb, gap per cue), `RICOCHET_CHANCE`, casing / cycle / fall / drop delays (`cues.ts`);
`SHOTS` per gun (`synth-guns.ts`); `VOICE_LIMITS`, `MAX_VOICES`, `MIN_STEAL_AGE`; `WALL_CUTOFF` / `WALL_GAIN`, air
absorption and pan width (`spatial.ts`); `ECHO_RAYS`, `MAX_TAPS`, `ECHO_RADIUS`, reflection strength (`echoes.ts`);
`MERGE_GAP`, `MAX_TAP_GAIN` (`echoes.ts`); `ECHO_MID` / `ECHO_FAR` (`recipes.ts`); `TAIL_DUCK` (`director.ts`);
`MUFFLE_PER_BLIND`, `EARS_SHUT_AFTER`, `RING_LEVEL` (`synth-grenades.ts`); `MAX_BATCH` (`timing.ts`); muffle range,
subsonic high-pass, limiter and clipper knee (`engine.ts`); ambience levels and bird gaps (`ambience.ts`); daylight
hours, shelter and lamp reach (`ambience-mix.ts`).

## Open issues

- Slow motion does not slow or pitch the sound itself; only a cue's own delay (a tracer's flight, a casing's fall, a body's) is game time and stretches with it (`realDelay`, timing.ts), so an impact still sounds when the slowed tracer lands.
- No Doppler, no HRTF: stereo panning only (the camera looks straight down, so front / back is not heard).
- Echo taps are probed from the tile centre and ignore wall materials (sandbags reflect like stone); props (palms,
  barrels) do not reflect.
- A grenade coming to rest makes no rolling sound (`rest` is silent).
- The dust yard map (world+light) may add surfaces with planks; the scenario already looks for them.
- In `?manual` runs the sim outpaces real time. Sim-time timing keeps the gaps right there, but the voice budget runs
  on the audio clock (it must, live), so it drops more than it would live; the scenario checks what played, not how
  often, and `settle`s before foley checks.
- The two walls of a symmetric one-tile corridor answer within 0.5 ms of each other (L and R taps at 0.5): a strong,
  nearly mono slap at 24 ms. Deliberate (a corridor is a slap chamber), but the first thing to soften if the tunnel
  sounds boxy.
- Levels and the gun rebalance were set by measurement (spectra, loudness, decay), not by ear: worth a listening pass
  on real speakers and on a laptop.
