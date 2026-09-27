# UI track — HUD, menus, sandbox panel, debug views, sound pings

PLAN §4 "Controls", "HUD (sketch)", "Sandbox panel (F1)"; §3 the crosshair that shows spread and "Sound made
visible"; §6 "Menu and HUD styling". Everything is a DOM overlay in `#ui`, built by one client system, in Sonic
Sense's design language (Cinzel display over thin, wide-tracked Jost, keycaps, glowing rings, 1px rules) moved from
its cold cyan night into a desert dusk: amber for the player, sand and bone for text, the soldiers' own crimson and
cobalt for the two teams.

## What you see

| Where | What |
| --- | --- |
| Bottom left | Health (a solid cross) and armour (a diamond, dim at 0) as big thin numerals; a lit health bar with a pale "just lost" trail that catches up late, a thin bone armour bar under it; below 30 HP the number and cross pulse red |
| Bottom right | The slot strip (keycaps 1–4, the active one lit amber, empty ones faint); magazine │ reserve (∞ with infinite ammo; amber when low, pulsing red when empty); the weapon's silhouette and name in Cinzel; a reload bar; the three grenade chips (HE, Flash, Smoke with counts, the one in hand lit) |
| Under the corners | A warm radial shade so the numbers read on noon sand |
| Centre | The crosshair **at the cursor** (the OS cursor is hidden over the game): four ticks standing off the centre by the current spread cone (`spreadCone`) projected at the aim distance and chest height, easing as the spread blooms and recovers; hidden while scoped, dead or in a menu. Hit markers: four diagonal ticks (white), red with a ripple ring on a kill. Optional hit flash: the ticks light up (`settings.hitFlash`) |
| Above the bottom | Hints with keycaps: `[R] Reload`, "Low ammo", "Out of ammo — [Q] switch", "Reloading", the grenade keys while one is up, `[E] Pick up Longshot` within reach of a weapon |
| Centre, dead | The respawn prompt: "Down", the killer's name and weapon glyph, a ring counting the 3 s down, `[Space] respawn now` lit once Space works (after 0.5 s) |
| Top right | The kill feed, CS2D-style: killer, weapon silhouette (muzzle toward the victim), victim, in team colours; dummies by name ("Dummy 3"); rows the player is in are framed in amber; 6 rows, 7 s each, fading |
| Top centre | Quiet chips for the sandbox rules in force that change play: ½× / ¼× time, God mode, Counted ammo, No fog of war, Bots idle / Bots hold fire (none at the defaults) |
| Top left | The round radar, north up, centred on the player: the map as a plan drawing (solids outlined), the eye's **line of sight** (the sim's rule, walls then dense smoke, cast round the eye at 20 Hz), teammates (with facing ticks, a cross when dead), enemies only while seen, sound pings as rings, compass ticks on the rim, a slow Sonic Sense sweep |
| Over soldiers | Name tags in team colours with a thin health line; teammates always, enemies only while the local eye sees them (`visibility.canSee`) |
| Over targets | Floating damage numbers for the player's hits (pellets and bursts on one target within 0.18 s add up), lifting off the target and fanning out; red on a kill (`settings.damageNumbers`) |
| In the world | **Sound pings**: a gunshot, blast or running footstep the player hears but cannot see rings out where it happened — a warm double front for shots and blasts, a small one for steps (glow `Ring` particles; `settings.soundPings`) |
| Tab (held) | The scoreboard: both teams side by side in their colours, team kill totals, rows by kills then fewest deaths, `bot` and `down` tags, the player's row lit |
| Esc | Pause (the sim stops): the map's name in gradient Cinzel, Resume / Settings / Sandbox / Restart with ringed items, and PLAN §4's control table in keycaps. Settings ("Sound & Sight"): master / effects / ambience volumes, camera view (tiles) and height, screen shake, damage numbers, hit flash, fog of war, sound pings — applied at once and remembered |
| F1 or ` | The sandbox drawer on the right (the world keeps running, the player's commands are held): time of day (Noon / Golden / Night and an hour slider with a clock and the hour's name), fog of war, sound pings, slow motion 1× / ½× / ¼×, god mode, infinite ammo and grenades, armour (from the next spawn), bots per team (− n +), bots think, bots fire, the debug views, Restart the yard |
| Debug views | A 2D canvas over the game: **hitboxes** (body circles at chest height where bullets fly, facing, `#id name hp+armour · bot mode`, dummies dashed, grenades), **bullet rays** (every bullet's traced segment, coloured by how it ended, fading over 2.2 s), **occlusion rows** (the eye's row 0 in Sonic Sense cyan and each shadowed light's reach in its own colour, walked on the CPU exactly as the GPU pass does, `client/sight.ts`), **frame stats** (frame time and fps, the worst frame, render scale, ticks, lights drawn / asked / shadowed, entities, particles, and a frame-time trace) |

Every panel control really changes the game: settings fields go through `ctx.applySettings()` (sim rules, loop time
scale, camera), the world reads `timeOfDay` / `fogOfWar` each frame, the audio reads the volumes each frame, bots come
and go through `sim.addSoldier` / `removeSoldier`, and the ui's own systems read the display and debug flags. The
`ui-panel` scenario checks each one through the page.

## Modules

| File | What |
| --- | --- |
| `client/systems/hud.ts` | `hudSystem()`: attaches `UiEvents` (always) and `GameUi` (when `#ui` exists); spawns the ping rings; `__echo.ext.ui` |
| `client/systems/hud-pings.ts` | `spawnPingRings(glow, pings)`, `PING_LOOK` (ring sizes, lives, colours per kind) |
| `client/systems/registry-ui.ts` | `[hudSystem]` |
| `ui/game-ui.ts` | `GameUi`: builds every view in `#ui`; `update()` reads Esc, F1 / `, Tab and a gamepad in menus; `draw()` places the crosshair, tags, numbers, radar and debug canvas after the camera moved; the menu layer (`setLayer`: pause, cursor, controls) |
| `ui/ui-events.ts` | `UiEvents` (pure, no DOM): the kill feed, hit markers, damage numbers, sound pings (heard, not seen, one per source per 0.3 s), bullet rays; `nameOf` ("Dummy N") |
| `ui/format.ts` | The HUD view model (pure): `hudModel`, `reloadProgress`, `ammoState`, `ammoHint`, `respawnModel`, `killedBy`, `spreadPixels`, `clockText`, `dayPart`, team names and colours |
| `ui/layers.ts` | The menu state machine (pure): `nextLayer`, `isPausedLayer`, `controlsOn` |
| `ui/hud-view.ts`, `crosshair.ts`, `killfeed.ts`, `floaters.ts`, `radar.ts`, `scoreboard.ts` | The views |
| `ui/menus.ts`, `sandbox-panel.ts`, `form.ts` | Pause and settings, the sandbox drawer, bound controls (slider, toggle, segmented choice, stepper) |
| `ui/roster.ts` | `addBot` / `removeBot` / `botCount` (the game's names and guns, `MAX_BOTS_PER_TEAM`) |
| `ui/prefs.ts` | Settings that outlive the page (localStorage, every access in try/catch; sanitised and clamped on load) |
| `ui/debug-overlay.ts` | The debug canvas and stats card |
| `ui/glyphs.ts`, `dom.ts` | Weapon silhouettes (64 × 20 SVG, CS2D side view), DOM helpers (`Writer` skips unchanged writes) |
| `styles.css`, `ui/css/{hud,menus,radar}.css` | Tokens and base, the HUD, menus / panel / scoreboard / form, radar and debug |
| `ui/fonts/` | Cinzel 400 / 600 copied from Sonic Sense's `@fontsource/cinzel` (SIL OFL, licence alongside) |

## Contracts used and changed

- **Input** (`core/input.ts`, the ui track's bindings): every PLAN §4 key was already bound; appended actions
  `menuUp`, `menuDown`, `menuAccept`, `menuBack` on the gamepad (d-pad up / down, A, B — the same buttons also keep
  their play actions) and exported `PAD_BINDINGS` for the binding tests. The keyboard moves through menus with the
  focused DOM controls (↑ ↓ / W S, Space or Enter presses).
- **Leaving the window pauses** (live play; never in `?manual`), so nobody is shot while alt-tabbed.
- **Menus never leak into play**: menus and the panel take pointer events (clicks never reach the canvas); any open
  layer calls `ctx.setControlsEnabled(false)`; the pause menu calls `ctx.setPaused(true)` (the loop's time scale goes
  to 0, the sim clock stops). The OS cursor comes back over menus (`body.ui-cursor`).
- **Settings** (`client/settings.ts`): no fields added — every field the plan names was there. Persisted: the
  settings menu's fields plus fog of war and sound pings; never the sandbox rules. Not loaded in `?manual` (the shot
  harness gets the defaults).
- **Sandbox actions**: bots through `sim.addSoldier` / `removeSoldier`, restart through `ctx.restart()`.
- **Draw lists**: the debug view reads `out.lights.requests` (the ui draws last, so every light asked for this frame is
  there) and adds nothing to the frame; ping rings go into `ctx.glow`.
- `src/index.html`: `#ui` is now empty (the views build themselves); the placeholder key line moved into the HUD.

## Debug (`__echo.ext.ui`)

`stats()` (kills, hits, markers, pings, rings spawned, list sizes), `feed()`, `crosshairGap()` (px), `layer()`,
`key("pause" | "panel" | "back")`, `debug()` (what the debug views drew last frame: bodies, rays, rows, shadowed
lights).

## Scenarios (`tools/scenarios/ui.ts`, helpers in `ui-kit.ts`)

Each logs `[ui] ok: …` per check and fails the run otherwise. Entry animations are finished before a frame is saved
(in `?manual` the page draws no frames of its own between debugSteps, so a CSS animation that starts then never gets
its start time; live play is unaffected).

- `ui-hud`: the HUD at spawn (magazine, health, weapon, a name tag, radar, crosshair); counted ammo and a low
  magazine (amber, "Low ammo"), R (reload bar, "Reloading", 30 │ 63 after), 4 and 4 again (the HE, then the
  flashbang chip lit, the throw keys).
- `ui-fight`: gunning Viper down — hits, damage numbers, the hit marker, the kill marker, the kill feed (plus close-ups).
- `ui-respawn`: Viper kills the player; the prompt names him, counts down, Space respawns at once.
- `ui-pause`: Esc pauses (the sim tick stops), Settings changes the master volume and damage numbers and stores them,
  Esc backs out, a click on Resume does not fire, Esc resumes.
- `ui-score`: Tab shows one row per soldier (on `?bots=2v3`), releasing hides it.
- `ui-panel`: F1 opens it, controls held, the world running; a click on the game does not fire; each preset and the
  hour slider, fog of war (`visibility.enabled`), sound pings, god mode, infinite ammo, armour (the player spawns
  armoured after Restart), bots think / fire, add and remove bots per team, slow motion (loop time scale), Restart, ` ,
  Esc.
- `ui-debug`: each debug view alone (bodies, rays, eye + light rows, stats card), then all off.
- `ui-pings`: an unseen shot and running step ring in the world and on the radar, an unseen blast pings, a seen shot
  and a switched-off setting do not.

## Tests

`ui-format` (view model, sandbox status chips, infinite ammo, ammo states and hints, knife and grenades, reload progress through the stages,
respawn and killer, crosshair size, clock and day names), `ui-prefs` (round trip, sandbox rules not stored, garbage
clamped or dropped, storage that throws), `ui-events` (markers, merged numbers and the kill feed from real sim fire,
dummies' names, aging and caps, pings heard-not-seen and every way they are suppressed, reset, rays), `ui-controls`
(PLAN §4 key table, every command button reachable, gamepad play and menu buttons, menu keys never command, the pause
menu's control card, the layer machine, scoreboard sorting, the bot roster).

## Tuning knobs

`LOW_AMMO`, `CROSSHAIR_MIN_GAP` / `MAX_GAP` (`format.ts`); `FLASH_TIME`, `GAP_RATE` (`crosshair.ts`); `FEED_LIFE`,
`FEED_MAX`, `NUMBER_LIFE`, `NUMBER_MERGE`, `RAY_LIFE`, `PING_LIFE`, `PING_REACH`, `PING_GAP` (`ui-events.ts`);
`PING_LOOK` (`hud-pings.ts`); `RADAR_RANGE`, `SIGHT_RAYS`, `SIGHT_EVERY` (`radar.ts`); `TAG_HEIGHT`, `NUMBER_*`
(`floaters.ts`); `KEYS_FADE_AFTER` (`game-ui.ts`); the root font size clamp (`styles.css`).

## Open issues

- Sound pings use fixed hearing ranges (`PING_REACH`), not the audio's wall test; the audio track suggests
  `CUE_INFO[...].reach` and its "heard through walls" rule for a closer match.
- Armour from the panel applies from the next spawn (the sim's rule; living soldiers keep what they have).
- The frame stats read `ctx.stats.frameTime`, which is 0 in `?manual` (no real loop); they are meaningful live.
- A gamepad moves through menus and presses buttons, but cannot drag a slider yet.
