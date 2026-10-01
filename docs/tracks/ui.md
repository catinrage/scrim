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
| Centre | The crosshair **at the cursor** (the OS cursor is hidden over the game): four ticks standing off the centre by the current spread cone (`spreadCone`) projected at the aim distance and chest height, easing as the spread blooms and recovers; hidden while scoped, dead or in a menu. Hit markers: four diagonal ticks (white), red with a ripple ring on a kill, shown when the round's tracer lands (client/tracer.ts `TracerClock`, as the target's flinch and blood are). Optional hit flash: the ticks light up (`settings.hitFlash`) |
| Above the bottom | Hints with keycaps: `[R] Reload`, "Low ammo", "Out of ammo — [Q] switch", "Reloading", the grenade keys while one is up, `[E] Pick up Longshot` within reach of a weapon |
| Centre, dead | The respawn prompt: "Down", the killer's name and weapon glyph, a ring counting the 3 s down, `[Space] respawn now` lit once Space works (after 0.5 s) |
| Top right | The kill feed, CS2D-style: killer, weapon silhouette (muzzle toward the victim), victim, in team colours; dummies by name ("Dummy 3"); rows the player is in are framed in amber; 6 rows, 7 s each, fading |
| Top centre | Quiet chips for the sandbox rules in force that change play: ½× / ¼× time, God mode, Counted ammo, No fog of war, Bots idle / Bots hold fire (none at the defaults) |
| Top left | The round radar, north up, centred on the player: the map as a plan drawing (solids outlined), the eye's **line of sight** (the sim's rule, walls then dense smoke, cast round the eye at 20 Hz), teammates (with facing ticks, a cross when dead), **enemies only while the team sees them** (CS-style: the sim's team sight or the local eye on screen, `ui/radar-contacts.ts`) and then a dashed ring where each was last seen, fading over 3 s; sound pings as rings, compass ticks on the rim, a slow Sonic Sense sweep. A flashbang's **whiteout washes it out** with the world (`ui/radar-glare.ts`) |
| Over soldiers | Name tags in team colours with a thin health line; teammates always, enemies only while the local eye sees them (`visibility.canSee`). A tag stands just north of whichever reaches higher on screen — the soldier's team ring on the floor or the drawn body at head height (the body leans away from the screen's centre with height) — so it never covers the ring or the uniform, at any zoom or place on screen (`tagAnchor`) |
| Over targets | Floating damage numbers for the player's hits (pellets and bursts on one target within 0.18 s add up), lifting off the target and fanning out; red on a kill (`settings.damageNumbers`); they, the kill-feed row and the marker wait for the tracer, and so do the health the HUD, a name tag and a radar blip show (`UiEvents.vitals`, client/shown-vitals.ts: an enemy's round on the player drops the HUD's health, and "down", when it lands). Scoped, tags and numbers show only through the scope's circle or its line-of-fire lane (`scopeShows`, client/post.ts) |
| In the world | **Sound pings**: a gunshot, blast or running footstep the player hears but cannot see rings out where it happened — a warm double front for shots and blasts, a small one for steps (glow `Ring` particles; `settings.soundPings`) |
| Tab (held) | The scoreboard: a section per team in play side by side in their colours (two in the sandbox; three, or one for a free-for-all: foundation P6a), team kill totals, rows by kills then fewest deaths, `bot` and `down` tags, the player's row lit |
| Esc | Pause (the sim stops): the map's name in gradient Cinzel, Resume / Settings / Sandbox / Restart with ringed items, and PLAN §4's control table in keycaps. Settings ("Sound & Sight"): master / effects / ambience volumes, camera view (tiles) and height, screen shake, the graphics quality (Low / Medium / High, the perf track's presets in `client/quality.ts`, under Camera), damage numbers, hit flash, fog of war, sound pings — applied at once and remembered |
| F1 or ` | The sandbox drawer on the right (the world keeps running, the player's commands are held): time of day (Noon / Golden / Night and an hour slider with a clock and the hour's name), fog of war, sound pings, slow motion 1× / ½× / ¼×, god mode, infinite ammo and grenades, armour (from the next spawn), bots per team (− n +), bots think, bots fire, the debug views, Restart the yard |
| Debug views | A 2D canvas over the game: **hitboxes** (body circles at chest height where bullets fly, facing, `#id name hp+armour · bot mode`, dummies dashed, grenades), **bullet rays** (every bullet's traced segment, coloured by how it ended, fading over 2.2 s), **occlusion rows** (the eye's row 0 in Sonic Sense cyan and each shadowed light's reach in its own colour, walked on the CPU exactly as the GPU pass does, `client/sight.ts`), **frame stats** (frame time and fps, the worst frame, render scale and quality preset, ticks, lights drawn / asked / shadowed, entities, particles, a frame-time trace and, from the perf track's timer queries, the GPU time per frame and its six slowest passes; the numbers are rewritten 4× a second) |

Every panel control really changes the game: settings fields go through `ctx.applySettings()` (sim rules, loop time
scale, camera), the world reads `timeOfDay` / `fogOfWar` each frame, the audio reads the volumes each frame, bots come
and go through `sim.addSoldier` / `removeSoldier`, and the ui's own systems read the display and debug flags. The
`ui-panel` scenario clicks each one and checks its effect in the game (`tools/scenarios/ui-sandbox.ts`).

## Modules

| File | What |
| --- | --- |
| `client/systems/hud.ts` | `hudSystem()`: attaches `UiEvents` (always) and `GameUi` (when `#ui` exists); spawns the ping rings; `__scrim.ext.ui` |
| `client/systems/hud-pings.ts` | `spawnPingRings(glow, pings)`, `PING_LOOK` (ring sizes, lives, colours per kind) |
| `client/systems/registry-ui.ts` | `[hudSystem]` |
| `ui/game-ui.ts` | `GameUi`: builds every view in `#ui`; `update()` reads Esc, F1 / `, Tab and a gamepad in menus; `draw()` places the crosshair, tags, numbers, radar and debug canvas after the camera moved; the menu layer (`setLayer`: pause, cursor, controls) |
| `ui/ui-events.ts` | `UiEvents` (pure, no DOM): the kill feed, hit markers, damage numbers, sound pings (heard, not seen, one per source per 0.3 s), bullet rays; `nameOf` ("Dummy N") |
| `ui/format.ts` | The HUD view model (pure): `hudModel`, `reloadProgress`, `ammoState`, `ammoHint`, `respawnModel`, `killedBy`, `spreadPixels`, `clockText`, `dayPart`, team names and colours |
| `ui/layers.ts` | The menu state machine (pure): `nextLayer`, `isPausedLayer`, `controlsOn` |
| `ui/hud-view.ts`, `crosshair.ts`, `killfeed.ts`, `floaters.ts`, `radar.ts`, `scoreboard.ts` | The views |
| `ui/radar-contacts.ts` | The radar's view model (pure): `RadarContacts` — teammates; enemies the team sees now (the sim's `sightingOf`, or the local eye's `mine`); last-seen marks (`RadarGhost`, `LAST_SEEN_FADE`, `DEATH_GRACE`); the local eye's own sightings for the present life |
| `ui/radar-glare.ts` | `RadarGlare`: the whiteout over the finished radar each frame — bleach, the afterimage captured on the frame the whiteout rose, the white wash — and the bloom's `--glare`; `glareLook` (pure) |
| `ui/menus.ts`, `sandbox-panel.ts`, `form.ts` | Pause and settings, the sandbox drawer, bound controls (slider, toggle, segmented choice, stepper) |
| `ui/roster.ts` | `addBot` / `removeBot` / `botCount` (a team's roster: its definition's names and guns, `MAX_BOTS_PER_TEAM`) |
| `ui/prefs.ts` | Settings that outlive the page (localStorage, every access in try/catch; sanitised and clamped on load) |
| `ui/debug-overlay.ts` | The debug canvas and stats card |
| `ui/gpu-readout.ts` | The stats card's GPU lines: the perf track's timer queries through `__scrim.ext.perf` (`gpu`, `timings`, `reset`), on only while the card shows, a reading every 0.5 s |
| `ui/glyphs.ts`, `dom.ts` | Weapon silhouettes (64 × 20 SVG, CS2D side view), DOM helpers (`Writer` skips unchanged writes) |
| `styles.css`, `ui/css/{hud,menus,radar}.css` | Tokens and base, the HUD, menus / panel / scoreboard / form, radar and debug |
| `ui/fonts/` | Cinzel 400 / 600 copied from Sonic Sense's `@fontsource/cinzel` and Jost 300 / 400 / 500 from `@fontsource/jost` (SIL OFL, licences alongside): woff2 only, the weights the CSS uses — the bundler inlines each face into the stylesheet, so no WOFF fallbacks (`tests/ui-fonts.test.ts`) |

## Contracts used and changed

- **Input** (`core/input.ts`, the ui track's bindings): every PLAN §4 key was already bound; appended actions
  `menuUp`, `menuDown`, `menuAccept`, `menuBack`, `menuLeft`, `menuRight` on the gamepad (d-pad, A, B — the same
  buttons also keep their play actions) and exported `PAD_BINDINGS` for the binding tests. The keyboard moves through
  menus with the focused DOM controls (↑ ↓ / W S, ← → move a slider or a choice, Space or Enter presses); the focused
  control's row label lights up.
- **Leaving the window pauses** (live play; never in `?manual`), so nobody is shot while alt-tabbed.
- **Menus never leak into play**: menus and the panel take pointer events (clicks never reach the canvas); any open
  layer calls `ctx.setControlsEnabled(false)`; the pause menu calls `ctx.setPaused(true)` (the loop's time scale goes
  to 0, the sim clock stops). Closing a layer hands the controls back at the end of the next ui update, after the game
  has latched that frame's presses, so the key or button that closed it (Space or A on Resume, B backing out) never
  respawns the player or picks up a gun. The OS cursor comes back over menus (`body.ui-cursor`).
- **Settings** (`client/settings.ts`): no fields added — every field the plan names was there. Persisted: the
  settings menu's fields plus fog of war and sound pings; never the sandbox rules. Not loaded in `?manual` (the shot
  harness gets the defaults).
- **Sandbox actions**: bots through `sim.addSoldier` / `removeSoldier`, restart through `ctx.restart()`.
- **Draw lists**: the debug view reads `out.lights.requests` (the ui draws last, so every light asked for this frame is
  there) and adds nothing to the frame; ping rings go into `ctx.glow`.
- `src/index.html`: `#ui` is now empty (the views build themselves); the placeholder key line moved into the HUD.

## Debug (`__scrim.ext.ui`)

`stats()` (kills, hits, markers, pings, rings spawned, list sizes), `feed()`, `crosshairGap()` and
`crosshairTarget()` (px: drawn, and the spread's gap it eases toward), `layer()`, `key("pause" | "panel" | "back")`,
`radarSight()` (the radar's last line-of-sight cast), `radarContacts()` (last frame's enemies, last-seen marks with
their fade, teammates), `radarGlare()` (the afterimage showing, the bloom now), `debug()` (what the debug views drew last frame: bodies, rays,
rows, shadowed lights). Name tags carry `data-id` (the soldier's id).

## Scenarios (`tools/scenarios/ui.ts`, `ui-sandbox.ts`, `ui-live.ts`; helpers in `ui-kit.ts`)

Each logs `[ui] ok: …` per check and fails the run otherwise. Entry animations are finished before a frame is saved
(in `?manual` the page draws no frames of its own between debugSteps, so a CSS animation that starts then never gets
its start time; live play is unaffected). Every ui scenario waits up to 120 s for Playwright (the GPU is shared with
other runs). `ui-layout` and the others are meant to be run at 1280×720, 1920×1080 and 960×540 (`SHOT_W` / `SHOT_H`).

- `ui-hud`: the HUD at spawn (magazine, health, weapon, a name tag, radar, crosshair); counted ammo and a low
  magazine (amber, "Low ammo"), R (reload bar, "Reloading", 30 │ 63 after), 4 and 4 again (the HE, then the
  flashbang chip lit, the throw keys).
- `ui-fight`: gunning Viper down — hits, damage numbers, the hit marker, the kill marker, the kill feed (plus close-ups).
- `ui-respawn`: Viper kills the player; the prompt names him, counts down, Space respawns at once.
- `ui-pause`: Esc pauses (the sim tick stops), the keyboard in Settings (→ a slider, ↓ the focus, Space a switch),
  View / Height reach the camera, fog of war the renderer, the volumes and damage numbers are stored, Esc backs out, a
  click on Resume does not fire, Esc resumes.
- `ui-score`: Tab shows one row per soldier (on `?bots=2v3`), releasing hides it.
- `ui-panel` (`ui-sandbox.ts`): F1 opens it, controls held, the world running; the keyboard in the drawer; a click on
  the game does not fire; each control's effect in the game — the sky draws each preset and the slider's hour, fog of
  war off turns the renderer's fog off, an unseen shot rings out only with sound pings on, Viper engages but never
  shoots with bots holding fire, his hits do no harm under god mode and hurt without it, a reload keeps the reserve and
  a thrown HE stays with infinite ammo (and both are used up without), bots walk or stand, bots join and leave the sim
  per team, the sim ticks at ¼ and ½ the rate, Restart restarts the yard (the player armoured), ` and Esc.
- `ui-debug` (`ui-sandbox.ts`): each debug view switched on from the drawer (bodies, rays, eye + light rows, the stats
  card with the light count and the GPU line), then all off.
- `ui-tags`: every other soldier round the screen's edges — each tag clears its soldier's ring and body; with fog of
  war an enemy out of sight has no tag, a teammate keeps his.
- `ui-layout`: the busy HUD, scoreboard, pause, settings and the drawer fit the window without overlapping.
- `ui-live` (`ui-live.ts`, on the live loop: real clock, real input): a click in play fires; Esc pauses (no tick in
  0.6 s), hides the crosshair, Tab shows nothing; Resume by click or by Space never fires; a trigger held into the
  menu is not stuck; down, Space on Resume does not respawn; Settings and back; F1 from pause opens the drawer (the
  world runs, D does not move the player, clicks and drags from the drawer never fire, Tab shows the scoreboard); Esc
  hands the controls back; leaving the window pauses. Then settings changed through the menus survive a real reload
  and are applied (camera view, shake), sandbox rules start fresh, the settings screen shows what was loaded, and
  garbage or unreadable storage falls back to clamped values or the defaults.
- `ui-pings`: an unseen shot and running step ring in the world and on the radar, an unseen blast pings, a seen shot
  and a switched-off setting do not.

## Radar spotting and the radar under a flashbang (the user's asks after P2)

- **Spotting.** "The radar should not show enemies that are not in the player's view — it's not fair and it makes
  finding enemies very easy. Only show enemies when you see them or your teammates see them (CS works like this)."
  Before, a blip showed for any enemy in the local eye's line of sight within 48 m (every enemy with the fog of war
  off), on screen or not. Now (`ui/radar-contacts.ts`): an enemy shows while the sim's team sight has it
  (`sim/team-sight.ts`: any living teammate — the player too — with it on screen, eye to eye; or a `spotted`
  status one of them dosed) or the local eye sees it on the actual screen right now (what the fog of war draws, where
  the camera looks: a wide window, a scope's push, a lookout reach past the sim's 16:9 view; not behind the scope's
  black; shrunk by a whiteout as the sim shrinks anyone's), then a dashed ring in its team's colour where it was last
  seen, fading and widening over `LAST_SEEN_FADE` (3 s of sim time), then nothing. Down as shown: nothing (the kill
  feed says so); killed in sight, the blip stays while the killing round flies. Name tags and sound pings keep their
  rules.
- **The whiteout.** "The whiteout effect should apply to the radar too — make it look nice." `ui/radar-glare.ts`
  washes the radar out with the local player's blindness, the number the world's whiteout shows: what it shows
  bleaches (drained, brightened, softened) under a glowing white wash (pure white at a full whiteout, warm at the rim,
  partly through a partial flash); the frame captured when the whiteout rose shows through over the live one as an
  afterimage (brighter and soft, its bright marks burnt in with a glow), fading with the whiteout — walk as it
  fades and the old plan hangs over the new one, as the world's frozen frame does; a bloom spills round the disc and
  the border, range rings, sweep and labels bleach with it (`--glare`, `css/radar.css`).
- Scenarios `radar-spotting`, `radar-flash`, `radar-he` (`tools/scenarios/radar.ts`); tests `ui-radar-contacts`,
  `ui-radar-glare` (a recording 2D context), `sim-team-sight`.

## Tests

`ui-format` (view model, sandbox status chips, infinite ammo, ammo states and hints, knife and grenades, reload progress through the stages,
respawn and killer, crosshair size, clock and day names), `ui-prefs` (round trip, sandbox rules not stored, garbage
clamped or dropped, storage that throws), `ui-events` (markers, merged numbers and the kill feed from real sim fire,
dummies' names, aging and caps, pings heard-not-seen and every way they are suppressed, reset, rays), `ui-controls`
(PLAN §4 key table, every command button reachable, gamepad play and menu buttons, menu keys never command, the pause
menu's control card, the layer machine, scoreboard sorting, the bot roster), `ui-tags` (tags clear the ring and body
anywhere on screen at three zooms), `ui-gpu-readout` (the timer on only with the card, readings, no timer queries).

## Tuning knobs

`LOW_AMMO`, `CROSSHAIR_MIN_GAP` / `MAX_GAP` (`format.ts`); `FLASH_TIME`, `GAP_RATE` (`crosshair.ts`); `FEED_LIFE`,
`FEED_MAX`, `NUMBER_LIFE`, `NUMBER_MERGE`, `RAY_LIFE`, `PING_LIFE`, `PING_REACH`, `PING_GAP` (`ui-events.ts`);
`PING_LOOK` (`hud-pings.ts`); `RADAR_RANGE`, `SIGHT_RAYS`, `SIGHT_EVERY` (`radar.ts`); `LAST_SEEN_FADE`, `DEATH_GRACE`
(`radar-contacts.ts`); `GLARE_RISE`, `glareLook`'s shares (`radar-glare.ts`); `RING_RADIUS`, `BODY_NORTH`,
`BODY_TOP`, `TAG_GAP`, `NUMBER_*` (`floaters.ts`); `CARD_EVERY` (`debug-overlay.ts`), `GPU_READ_EVERY`
(`gpu-readout.ts`); `KEYS_FADE_AFTER` (`game-ui.ts`); the root font size clamp (`styles.css`).

## Open issues

- Sound pings reach as far as the audio's own cue carries through a wall (`PING_REACH` from `CUE_INFO` and
  `hearingRange`, the feedback track's change); they do not test whether a wall is actually in the way.
- Armour from the panel applies from the next spawn (the sim's rule; living soldiers keep what they have).
- The frame stats read `ctx.stats.frameTime`, which is 0 in `?manual` (no real loop); the card then shows the
  stepped frames' times. They are meaningful live.
- The GPU lines switch the perf track's timer off when the card closes, even if a console session had switched it on.
- The graphics quality's note names what the presets trade, not the numbers (`client/quality.ts`).

## Teams as data (foundation P6a)

Every team colour on the overlay is its team look's (`client/looks/team-looks.ts` `teamCss`, by the team in play's
definition): name tags (`renderTags`' `color`), the kill feed (`KillFeed.render(feed, colorOf)`), the respawn prompt
(`Killer.color`), the radar's blips, marks, spawns and placements (`RadarColors`: a team's, a spawn group's), the
scoreboard's sections (one per team in play, `--team-count` columns), the debug hitboxes, the panel's bots rows (one
per team in play: its name and colour) and the Kit picker (a row per look with a settings field, `TeamLook.pick`).
Who is a friend is the sim's relations (`friendly`): the tags and blips shown whether seen or not, the smoke veil's
(`tagVeil(clouds, friend, …)`). Two teams look exactly as before; `teams-three` and `teams-ffa`
(`tools/scenarios/teams.ts`) show three teams and a free-for-all.

## Game modes and assists (foundation P6b; the playtest round)

- **The mode HUD** (`ui/mode-hud.ts`): a game mode's HUD (`client/looks/mode-huds.ts` `MODE_HUDS`, by mode id) fills
  one generic model — title and goal, score tiles (a side's label, score, colour, the player's own, the leader, its
  place), a clock, a short leaderboard, a banner — and one view prints it: the **match bar** at the top centre (the
  mode and its goal in small caps over the tiles, the clock in their middle: `m:ss`, red and pulsing in the last
  30 s; a deathmatch's top three and the player under it), and at a match's end the **banner** at the centre (a
  pool of shade, "Match over" in amber, the winner in Cinzel in its colour — "Raiders win", "Viper wins", "You
  win", "Draw" —, how, the podium, "Next match in 8"). The sandbox's model is null: nothing shows and the overlay
  is as it was. While the banner is up the respawn prompt waits (the centre is the mode's), and the sandbox's rule
  chips move under the bar (`#ui.has-mode`). The respawn prompt counts the mode's delay (`respawnDelayOf`). The
  scoreboard's foot is the mode's title and goal ("Team Deathmatch · First to 25 kills").
- **Mode** (F1): a segmented choice of the modes (`ui/mode-picker.ts`); another reopens the page in it (`?mode=`,
  the map kept, the old roster's `bots` / `teams` / `ffa` / `limit` / `minutes` dropped: a mode brings its own).
- **K · A · D**: the scoreboard's columns are kills, assists (a shade quieter) and deaths; rows by kills, then
  assists, then fewest deaths.
- **The kill feed's assister**: "Killer + Assister [icon] Victim" — a quiet "+", the assister in its team's colour,
  and for a flash assist the flashbang's small glowing icon before its name (`FLASH_ASSIST_ICON`, client/looks).
  `rowHtml` builds a row's markup (tested).
- Scenarios (`tools/scenarios/modes.ts`): `modes-tdm`, `modes-dm` (the bar, Tab, the banner, frozen play, the next
  match; TDM's last seconds and time's up), `assists` (a damage assist and a flash assist in the feed, K · A · D).
  Tests: `ui-mode-hud`, `ui-assists`.
