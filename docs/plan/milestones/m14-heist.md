# M14 — Heist: the no-weapon game *(size L; after M5 and M2; co-op after M8)*

> Part of the [Scrim plan](../README.md). Below the line: the text of the platform plan of 2026-10-01, an audit of commit
> `b8c285b`. Paths and line numbers in it predate the rename (`window.__echo` is now `window.__scrim`) and may
> have moved: search for the symbol.

**Lead's notes (2026-10-01).** The next game, ahead of Strike: the proof that Scrim is not only a shooter. Built on
today's code, single player first (D17); co-op once networked play exists. The owner confirmed the name and raised no
change to the design note below (2026-10-01); building starts when `track/smath` has landed, because that track rewrites
every sim file. The three choices at the end of the note stay open to change.

**Progress and contracts.**
- ☑ **World pieces** (`track/heist-world`, landed 2026-10-01): doors, switchable lamps with a fuse box, the noise payload
  and the `noise-maker` throwable. Try them on `?map=test-annex`; stills with `bun tools/shot.ts heist-world <outDir>`.
  - *Door:* `DOORS` in `src/sim/content/doors.ts` (`wooden-door`; `steel-door` starts locked); looks in `DOOR_LOOKS`.
    Placed as `{ kind: "door", x, y, angle, params: { def?, locked?, open? } }` at the centre of a floor tile in a wall
    line. An item tagged `lockpick` picks a locked one with a held Use (3–4 s); one tagged `keys` opens it at once; a
    bot without keys treats it as wall.
  - *Lamp:* any light prop with `circuit: "name"`; state in `state.lamps` (`lampLit`, `lampsOn`, `setLamps` in
    `src/sim/lamps/lamps.ts`). *Switch and fuse box:* `SWITCHES` (`light-switch`, `fuse-box`), placed as
    `{ kind: "switch", x, y, angle, params: { def?, circuit?: "a,b" } }`; each throw emits a `lamp` event.
  - *Noise:* `makeNoise(ctx, { x, y, reach, by, source, sourceId })` in `src/sim/noise.ts`; the payload
    `{ kind: "noise", reach }`.
- ☑ **The mode** (`track/heist-mode`, done 2026-10-02; the golden master unchanged): open it with `?mode=heist` (map
  `test-heist`) or from the sandbox panel's mode picker. The thief can pick the safe, carry the loot (slower, and heard
  at 14.4 m once every 1.2 s when running) and win at the way out; guards stand at their posts until they get a brain.
  - *Night:* `HEIST.env = { hour: 1, moonlight: 0.15 }`.
  - *The guards' brain calls* (`src/sim/heist/alarm.ts`): `reportSight(ctx, guardId, thiefId)` raises or renews the
    alarm; `reportSuspicion(ctx, guardId, x, y, why)` records a place; `heistOf(state)` gives `phase`, `alarmUntil`,
    the last sight and the suspicions. Guards think when the mode option `guardsAi` is 1 (`GameModeDef.thinks`).
    Cuffing is commands only: hold Use 2 s within 1.3 m of a stunned thief while carrying `cuffs`.
  - *Placing:* `{ kind: "safe", x, y, angle, params: { def? } }`; `{ kind: "extraction", x, y, params: { radius? } }`
    (2.5 m); `{ kind: "guard-post", x, y, angle, params: { route? } }`. Guards take posts in map order; thieves spawn
    as team 0. Example: `src/maps/heist-test.ts`.
  - *Rules chosen:* three stars with no alarm, two with one, one otherwise; being seen without an alarm costs none.
  - *Left:* the thief's kit has no noise maker yet (it landed after); Heist is not in the main menu (no `menu` entry
    until the level and the guards exist); a heist on a map without a safe cannot be won; the bag in the safe's mouth
    and its quieter noise were changed after the last still.
- ☐ **Hearing through walls, then the guards' brain.** Decided by the lead: a sound's reach is cut by walls and closed
  doors between source and listener (the hearing service, M2.2; today hearing is range only); guards close doors behind
  them and treat a door found open, like a lamp found dark, as suspicious; other bots leave doors as they are.
- ◐ **The level** (`track/heist-level`): the Depot (`src/maps/depot/`, 64 × 48), Heist's default map, winnable; a
  scripted thief who watches the patrols wins clean with three stars in 317 s. Three kinds of route to the safe (the
  dark yard, the warehouse, the back with the fuse box); 15 lamps on 10 circuits with 11 switches and a fuse box; five
  guards (a gate post, yard and dock loops that cross, an office loop, a back loop). Stills: `bun tools/shot.ts
  heist-level <outDir>`. *Follow-up under way:* the night readable in the picture (a "night eye" as look data: unlit
  ground at about 10–14 % of white, the sim's dark rule untouched), a small outdoor wall lamp, Heist's menu entry, and
  maps saying which modes they suit.
- ☐ **An art pass** once the model atlas can hold more materials (M4.7): windows that spill light, furniture, fences,
  containers and vehicles as props (today containers are wall blocks and desks are crates).
- ☑ **Hearing and the guards' brain** (`track/heist-guards`, done 2026-10-02; only the `fight` golden script
  re-recorded, because bots now hear less through walls).
  - *Hearing* (`src/sim/perception/hearing.ts`, `hearsAt`): one table of reaches; a sound's reach is cut by each
    wall-high tile on the straight line (plaster 0.5, wood 0.7, rock 0.35 per metre; a shut door is its tile), never
    below 0.2; loud sounds keep part of it (shots 0.7, blasts 0.8). Bots, pings and noise events all use it.
  - *Contract fields:* `Soldier.exposure` (0..1), `Soldier.alert` (0 calm, 1 suspicious, 2 alarmed), `Soldier.notice`
    (0..1) and an event on each change of alert.
  - *The brain* (`src/sim/guards/`, knobs in `src/sim/content/guards.ts`): the meter fills in 0.9 s for a lit thief
    close and centred, at 0.3 of that speed in full dark; "?" at 0.35, alarm at 1.0; a look is given up after 14 s;
    the taser after 0.35 s in reach; a noise is only ever a place to look. Guards walk their routes with torches,
    shut doors behind them, converge at a run on an alarm, then patrol warier.
  - *Blackout:* one guard answers a pulled fuse after 18 s (`lampWait`), the reset takes 4 s, the others turn warier:
    23–34 s of dark on the Depot, median 31 s. Kept as tuned; to revisit when the owner has played it (a guard
    standing at the box walks on and is sent back).
- ☑ **The characters and animations** (`track/heist-looks`, done 2026-10-02). The thief: skins `thief-prowler` and
  `thief-climber` (a balaclava with a teal band and a brow lamp, a sneak suit, soft shoes), three noise makers on the
  belt, the loot bag on the back. The guard: skins `guard-watch` and `guard-patrol` (a peaked cap, a jacket with amber
  braces), the torch in the off hand with the beam from its lens, a holstered taser, keys and cuffs. Animations as
  data (`BEARINGS`, `WORKS`, `CUES`): the thief's stand, walk, sneak, run, lockpicking, lifting and carrying the bag;
  the guard's patrol, the suspicious look, the alarm run, cuffing; the bound pose. Stills: `bun tools/shot.ts
  heist-looks <dir>`. *Left:* the cuffs never show under the taser's arcs; the look-around turns the head only; the
  sneaking thief is black on black until the night eye lands. *The soldier's shader has about 1.2 s of its FXC budget
  left (50.8 of 52 s):* the next feature in it needs room made first. *For M7:* the belt reads `s.items`, which
  non-owners will not receive; the thief's turn to the cuffer is rig-only.
- ☑ **The HUD and sound** (`track/heist-hud`, done 2026-10-02). The light gem at the bottom centre (dark when
  hidden, a cold sheen in half light, gold with a halo when exposed) with the loot carried beside it; "?" and "!"
  over guards the fog shows, a fan from guard to thief that fills with `notice`, an arrow at the screen's edge for
  one off screen; the thief's own noise as rings shaped by `hearsAt`; the job's four steps at the top with a marker
  once the safe or the loot has been seen; the alarm strip with its clock, then caution; the result with stars. Sound:
  cues `lock`, `safe`, `loot`, `cuffs`, `lamp`, `power`, `radio`, `suspicion`, `sting`, and loops for the siren, the
  night bed and lock work. Stills: `bun tools/shot.ts heist-hud <dir>`. *Left:* no cue has been listened to; the
  siren sounds from the safe because there is no beacon entity (beacons belong to the art pass); a caught thief reads
  "Seen: never" when no guard reported a sight first; the last layout fixes (the job's shade, edge cues clear of the
  gem) were not looked at.
- ☑ **The level's follow-up** (2026-10-02): the night eye, picture only (`src/client/night-eye.ts`, Heist's numbers
  in `src/client/looks/heist/night.ts`, set as `MODE_HUDS.heist.nightEye`; the sim's hour, moon and gloom untouched,
  other modes drawn exactly as before): unlit gravel 12–14 % of white, concrete 11–12 %, unlit rooms 5.5–7.4 %, lamp
  pools 68–87 %. A wall lamp for outdoors (the prop `bulkhead`). Heist's menu entry, and `MapDef.modes` (the Depot is
  offered for Heist only). The level's guard tests carry no timing pins. A door from the lobby into the first office
  was added, so the front door is a real way in. *Left:* the menu cannot show Heist's backdrop yet (its stage is one
  Dust Yard match: a shell change); office doors are entered blind until windows exist.
- **Heist's first playable is complete.** What remains is the art
  pass, tuning after the owner has played it, and Heist's entry in the main menu.
- *Left for the client/server split (M7):* a door opened or a lamp switched out of the player's sight shows at once;
  the fix is a memory of last-seen tiles and lamps, which the interest filter needs anyway. Bullet marks do not show
  on door faces.

## Design note (lead, 2026-10-01)

**The game in one line:** you are a thief with no weapon, at night, in a guarded compound: get in, take the loot, get
out — unseen if you can.

**What the engine already gives** (no new rule needed):
- *Darkness hides.* On a dark night a body beyond a few metres is seen only while it is lit (`src/sim/dark-sight.ts`):
  by a lamp's pool, a guard's flashlight beam, a fire or a flare, or its own flashlight. The same rule serves the
  guards' eyes and the player's fog of war.
- *Noise travels.* Running is heard at 9 m; walking and crouching are quiet. Sound is already drawn as rings.
- Guards have a field of view and a near sense; bots find paths; channels (the progress dial) and the Use key exist;
  so do smoke, flares, flashlights, the taser and the stunned status.

**The loop:** watch the patrols → move through shadow → make your own darkness (switch a lamp off, cut the power) or
pull a guard away (throw something noisy) → pick the lock → crack the safe → carry the loot to the way out.

**The thief:** no guns, no melee, no takedowns in the first version. Tools: a lockpick (a channel), a noise maker
(thrown; the sound pulls guards to where it lands), smoke, a flashlight. Carrying the loot bag slows you and makes you
louder.

**The guards** (bots, on the seen-versus-heard memory of M2.3):
- patrol routes drawn on the map; a flashlight at night;
- **suspicion:** a glimpse, a noise, or a lamp that went dark raises it, shown as "?" over the guard; he walks over,
  sweeps his light, then goes back;
- a clear sight raises the **alarm** ("!"): beacons and a siren; guards run to where you were last seen and search for
  about a minute, then settle into a warier patrol;
- guards do not kill: within a few metres they stun you with a taser, then cuff you (a 2 s channel). Cuffed is caught.

**World pieces** (new entity kinds, each a definition plus a look): doors (open, closed, locked; they block sight and
muffle sound); lamps with switches, and one fuse box (lamps become sim state, read by the dark rule and by the
renderer); safes and loot; alarm beacons; the extraction zone.

**Winning and losing:** win by reaching the extraction with the loot; lose when caught. Score: time, loot taken, alarms
raised, times seen; three stars for a clean job.

**HUD:** a light gem (how lit you are), your own noise ring, a suspicion arc pointing at each guard who is noticing
you, objective markers, the alarm clock.

**First level:** a walled depot at night, about the size of Dust Yard: a yard with lamp posts, a warehouse, an office
with the safe, a guard hut, a fuse box, two ways in.

**Looks and sound** (first-class, as always): a thief and a guard, the sneaking gait, lockpicking and carrying
animations, doors that swing, lamps that flicker on, red beacons sweeping the walls, lock clicks, the siren.

**Tracks, once approved:** (1) sim: the world pieces, the `heist` mode, the thief and guard actors; (2) the guard
brain; (3) the level; (4) looks and animations; (5) HUD and sound. Track 1 goes first, the others in parallel.

**Choices made, for the owner to confirm or change:** guards arrest rather than shoot; no takedowns in the first
version; one thief, single player, until networked play exists.

---

**Concept:** 1–4 thieves with **no weapons** against guard bots, at night. Light, darkness and noise are the mechanics.

- [ ] **M14.1 Thief actor:** no hands for guns. Tools:
  - lockpick (a channel)
  - noise maker (a throwable that emits a sound event)
  - light switches (map-interactive lamps)
  - smoke
  - flashlight on or off
- [ ] **M14.2 Guards:**
  - a brain on the M5.9 framework; patrol routes from the map
  - a detection meter from perception (partial visibility over time)
  - investigate sounds
  - alarm phase (converge, search)
  - flashlights
- [ ] **M14.3 Objectives:** safes and loot; extraction; fail if caught or the alarm runs out; a score (time, stealth).
- [ ] **M14.4 Map:** a night compound with lamps, switches, doors, cameras (optional).
- [ ] **M14.5 HUD:** the detection meter, noise rings (sound made visible), objectives.

**Acceptance:**
- A single-player level is playable start to finish.
- Guards never act on information they couldn't perceive (perception tests).
- Co-op works over the network once M8 is done.
