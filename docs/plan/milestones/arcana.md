# Arcana — twenty unusual items

> Part of the [Scrim plan](../README.md). Asked for by the owner on 2026-10-02: "these are just additional items, not
> related to current fundamental changes". The specifications below are the owner's, word for word in substance; the
> lead split them into five batches and added the common rules. Effort: S is mostly content, M needs one new mechanic,
> L touches core systems.

## Rules for every batch

- **Each item is complete:** a definition (every number as data), its behaviour, a model in the hand and in the world,
  its effect, its sounds, an icon, a kill-feed entry where it can kill, and tests for the new mechanic. Looks are a
  requirement, not a later pass.
- **Where it lives:** `src/sim/content/arcana/` (one file per batch, registered in `arcana/index.ts`, one line each)
  and `src/client/looks/arcana/`; behaviours beside the frameworks they extend. The batch "space and time" creates the
  shared scaffolding in its first commit: the index, and the item category **Arcana** in the sandbox's Give picker.
  This content will become a package of its own later, so nothing else may depend on it.
- **Where it shows:** the sandbox (the Give picker) only. No mode's loadout changes. Bots need not use the items, but
  must not break on their effects.
- **Built on what exists:** each item names the framework it extends. A new mechanic goes into that framework as a
  definition kind or a parameter that other content can use, never as a special case by item id.
- **Limits:** the model atlas is at its 64-material limit — reuse materials (the glowing ones of the laser, the flare
  and the portal exist), and report instead of raising the limit. Shader changes must pass
  `tests/shader-budget.test.ts`. The sim's maths is `smath`; `state.ts`, `events.ts`, `command.ts` are append-only.
- **Screenshots:** up to two per item, each looked at once, at night and by day where the effect differs.

## Batch 1 — space and time (`track/arcana-space`)

*Done 2026-10-02.* Rift Dagger: Fire throws, Fire again or V within 4 s jumps (room within 0.9 m), Alt stabs for
60. Changeling Bolt: an 18 m/s bolt, 45 m, one every 2.75 s, no damage. Backstep Hourglass: worn on the arm slot (key
T), back to the oldest spot of the last 3 s with that health and armour, 12 s recharge, never from a seat. Void Pearl:
opens 1.2 s after the throw, pulls within 6 m for 3 s, then a 45-damage blast. Mechanics: `src/sim/warp.ts` (jumps,
one room rule; `teleport` and `swap` payloads), `src/sim/history.ts` (the per-soldier history buffer),
`src/sim/forces/` (kind `pull`). *For a polish pass:* violet and gold glow materials once the atlas is widened; the
hourglass copies the HDR frame every frame while charged (copy on use instead); the pull ignores areas (it should drag
smoke and gas once areas obey forces); no gamepad button for T; no cue has been listened to.

- [x] **Rift Dagger** (melee + throw, M). Throw the dagger and it bounces like a grenade. Press again within 4 s to
  teleport to where it lies. *Built on:* grenade bounce physics, the satchel's "set off on command" trigger, the portal
  gun's room checks. *New:* a payload that teleports the thrower.
- [x] **Changeling Bolt** (sidearm, M). Fires a slow bolt, and whoever it hits swaps places with you: pull a sniper out
  of his nest into the open, or swap yourself behind their lines. *Built on:* projectiles and the portal transit code.
  *New:* a swap payload with room checks at both ends.
- [x] **Backstep Hourglass** (equipment, M). Rewinds you to where you were 3 s ago, with the health you had then,
  leaving a fading ghost trail. *Built on:* the flashbang afterimage pass for the trail. *New:* a 3-second history
  buffer of position and health (lag compensation will need the same buffer later).
- [x] **Void Pearl** (grenade, M). For 3 s it pulls soldiers, grenades, rockets, dropped guns, casings and bodies
  toward it while the image bends around it, then pops with a small blast. *Built on:* the blast push that already
  shoves loose things and bodies (used in reverse), the shock distortion pass. *New:* a pull force inside the
  projectile motions.

## Batch 2 — elements; they combine with each other (`track/arcana-elements`)

*Done 2026-10-02* (the golden master unchanged; no material added). Rime Flask: a 3.2 m ice pool for 14 s with 8 %
grip; a run slides about 3 m. Tide Orb: soaks within 3 m for 10 s and leaves a 3.4 m pool for 20 s; soaked doubles
shock and puts out a burning soldier. Stormcaller Staff: 28 m, 60 shock and a 0.75 s stun, then up to 3 arcs within
4 m (7 m across wet ground) dealing 36/22/13; 3 charges, one back every 2.5 s. Gale Fan: a cone 8 m long that shoves
soldiers up to 15 m/s, throws grenades, blows clouds 2.6 m a beat and fans fire downwind. Mechanics: area `grip`,
`wet`, `smothers` (`src/sim/areas/ground.ts`), `StatusDef.scale`, `BeamAction.chain` (`src/sim/damage/chain.ts`), the
`gust` action and the push areas obey (`src/sim/areas/push.ts`). Every combination is tested once.

- [x] **Rime Flask** (grenade, M). Freezes a pool of ground that spreads like the Molotov's fire. Soldiers slide and
  can't stop or counter-strafe, grenades skid further, and fires go out. The frost is stamped into the snow layer.
  *Built on:* the Molotov pool's flood fill, movement acceleration and braking, the snow and melt layers. *New:* an ice
  surface (low grip) and a frost stamp.
- [x] **Stormcaller Staff** (heavy, M). The bolt hits the first target, then arcs to up to 3 more within 4 m. It obeys
  line of sight, so walls stop the arcs. Arcs jump further across wet ground and stun briefly. *Built on:* the taser's
  shock damage and stun, the storm's lightning flash and thunder. *New:* chain targeting.
- [x] **Tide Orb** (grenade, S/M). Bursts into a pool of water that puts out fires and soaks everyone in it. Soaked
  targets take double shock damage, so it combines with the Stormcaller and the taser. *Built on:* area types, the
  rain's wet ground and puddles, fire smothering. *New:* a "soaked" status.
- [x] **Gale Fan** (sidearm, S/M). A cone of wind that pushes soldiers and grenades. It blows smoke, gas and Dusk
  Lantern clouds away, or back onto the enemy, and fans fires so they spread. *Built on:* areas already drift on the
  wind; pushes and fire spread exist. *New:* a push force applied to areas.

## Batch 3 — nature and death (`track/arcana-nature`)

*Done 2026-10-02.* Starfall Scroll: read 0.8 s on a point in sight within 45 m; the meteor strikes 2.5 s later (240
damage, 9 m; roofs take it as a mortar's) and leaves seven fires and a crater. Bloodthirst Blade: slash 50, thrust
80; each blow heals half of what it took, never above full. Mirror Ward: carried like the riot shield, 400 hp; rounds
and rockets leave at the mirrored angle, up to 3 bounces; walls, the 2.5D rule and portals apply to each leg; a kill
is the original shooter's; lasers are blocked, not reflected. Bonecaller: hold 0.7 s on an enemy body within 14 m to
raise a knife skeleton for 15 s (70 hp; not a player in scores, respawns or modes); 2 charges. Thornseed: a ring of
twelve 0.95 m hedge tiles grows over 1.2 s and stands 15 s (220 hp a tile; fire burns it away in about 1.25 s; every
tile restored exactly); it cages whoever is inside. Mechanics: `src/sim/items/call.ts`, `src/sim/melee/leech.ts`,
`src/sim/melee/reflect.ts` with `PlateDef.reflect` (for the Sun Mirror), `src/sim/summons/`, and the hedge as a timed
owner (`src/sim/areas/raise.ts`, `AreaDef.raises`) on the buildings' owned tiles. *For the polish pass:* the skeleton's
skull is a plain ball; the hedge is blocky and its growth does not show from above; the ward's glass is flat; the
changes made after the last stills were not looked at; no cue was heard. *For M7:* `Soldier.fell` and
`Soldier.summon` are public fields, so body positions reach every client.

*Lead's note:* Thornseed's timed tile changes are the same mechanism as the Sandbag Line of the
[buildings](buildings.md) (batch 3 there builds it): do the other four items first and Thornseed last, on whatever
exists by then.

- [x] **Thornseed** (grenade, L). Grows a ring of thorn hedge for 15 s. It's real low cover (0.95 m) that you can shoot
  over and crouch behind but can't walk through. Fire burns it away fast. *Built on:* tile heights and the tile-change
  layer (a tile change now uploads only its rectangle). The walls rise out of the floor in the renderer for free.
  *New:* timed tile changes.
- [x] **Bonecaller** (sidearm, M). Raises an enemy corpse as a skeleton ally with a knife for 15 s. It hunts the
  nearest enemy, then collapses. *Built on:* corpses, bots, adding soldiers mid-match, the soldier rig. *New:* a
  soldier with a lifetime, and the death fall played in reverse to stand up.
- [x] **Mirror Ward** (shield, M). A magic shield that reflects bullets and rockets back at the mirrored angle. *Built
  on:* the riot shield's plate collision, and the portal code that continues a bullet past a portal. *New:* a reflected
  bullet path.
- [x] **Starfall Scroll** (consumable, S). Calls a meteor on a point you can see. A shadow grows under it and a whistle
  builds for 2.5 s, then a huge blast leaves burning patches and a crater. *Built on:* almost all content: mortar
  shells already have the incoming whistle, landing circle and flight time; blasts, fire patches and scorch marks
  exist.
- [x] **Bloodthirst Blade** (melee, S). Every hit heals you for half the damage dealt, with red motes flowing from the
  victim to you. *Built on:* melee, the damage hook and healing.

## Batch 4 — light and shadow (`track/arcana-light`; after the guards' `exposure` field has landed)

*Done 2026-10-02: with this batch all twenty items exist.* The Dusk Lantern's sphere bites a lamp's pool and ends a
torch's beam (an area property that the dark rule, `exposure` and the renderer's lights obey); the Sunlance lights a
yard from one point with shadows thrown outward; the Nightveil's shimmer costs nothing in the soldier's program (body
alpha and rim, the shock pass's haze); the Will-o'-Wisp is a real light over its target's head. Cost: the occlusion
program went from 0.76 to 1.32 s of FXC estimate; 5.3 ms of GPU against 4.6 with the sphere and the lance on screen.
*For the polish pass:* by day the lance's column is a white disc and its shaft does not read; at night the sphere is
a flat black disc; a dark stain under one soldier in the wisp's stills (possibly the lance's scorch landing about
1 m off); the lance's scorch was never seen; no cue was heard.

- [x] **Dusk Lantern** (grenade, S). Shatters into a 5 m sphere of living darkness for 12 s. It blocks sight like smoke,
  but it's black and swallows light: lamps, flashlights and muzzle flashes don't shine through, and anyone inside
  counts as unlit. On a dark night it's an ambush pocket. *Counter:* thermal goggles, the Sunlance. *Built on:* the
  smoke area (sight blocking, flood fill, wind drift, light dimming through smoke). *New:* a black look, and a flag
  that marks everyone inside as unlit.
- [x] **Sunlance** (heavy, M). Calls a column of sunlight down from the sky, and you drag it across the ground at
  walking pace. It burns, melts snow, floods the area with light and spots anyone inside for your team. At night it's a
  searchlight that kills. *Built on:* the laser's beam (line light, burning), the snow-melt map, the `spotted` status.
  *New:* drawing the beam from above, and a burn area that follows the cursor.
- [x] **Nightveil** (equipment, M). While you're crouched in darkness (under a roof, or outdoors at night away from
  lights), enemies only see you within 2 m. Running, firing, or being lit by a flashlight or flare breaks it. It's
  perfect for Heist. *Built on:* the dark-sight rule (gloom and `lit`) and crouch. *New:* a stealth modifier in the
  sight rules (through the perception service), and a shimmer shader.
- [x] **Will-o'-Wisp** (throwable, M). Releases a slow glowing orb that drifts to the nearest enemy it can see and
  hangs over his head for 10 s. He's lit (visible at night) and shown on your team's radar. *Built on:* the rocket
  motion's wobble, point lights, `lit` and `spotted`. *New:* homing steering.

## Batch 5 — sound (`track/arcana-sound`; after the hearing service has landed)

*Done 2026-10-02* (the golden master unchanged). Echo Bell: a wave at 12 m/s out to 15 m through walls; each enemy
it passes is spotted for 2 s and leaves an echo ring; the toll is heard 30 m away through any wall; 8 s between tolls.
Whisper Stone: two carried; 0.5 s after it rests it plays 12 s of running steps, bursts from the thrower's own gun and
a reload, through the hearing rule; bots go and look; the thrower's side sees the rings crossed out. Banshee Horn: a
60° cone 10 m long, stopped by walls; it deafens, dazes, carries soldiers about 3 m and bats grenades and rockets back
as the blower's own. Mechanics: `startPulse` (`src/sim/pulse.ts`); the decoy kind (`src/sim/decoys/`: `startDecoy`,
`stopDecoy`, `DecoyDef`, its script server-only); one `sound` event with `heardOf` (`src/sim/sounds.ts`); a `push`
force with `holdForce` (`src/sim/forces/`). *For the polish pass:* the bell sits under "deployable" for want of a
gadget category; the horn does not push smoke or fire as the Gale Fan does; the HUD's noise ring draws over the
bell's and the horn's own effects; the three models in the hand and the icons were never looked at; no cue was heard.

- [x] **Echo Bell** (gadget, M). Ring it and a visible sound wave sweeps 15 m out through walls. Every enemy it touches
  shows on your team's radar and as a ring for 2 s. The catch: everyone within 30 m hears the bell and learns where
  you are. A nod to the old name and to Sonic Sense. *Built on:* the sound-ring visuals and the `spotted` status.
  *New:* the pulse event.
- [x] **Whisper Stone** (throwable, M). Lands and fakes sounds: running footsteps, a reload, your own gun firing. Bots
  go to investigate, and enemy players see fake sound rings. *Built on:* bot hearing, sound rings, the synthesized
  sound recipes, the noise payload. *New:* a decoy entity that emits fake sound events.
- [x] **Banshee Horn** (heavy, S/M). A scream in a 60° cone that deafens, dazes and shoves everyone in it, bats
  grenades back, and ripples the screen. *Built on:* the RPG backblast cone (hurt, shove and deafen, with walls
  blocking it), the deafness system, the shock distortion pass. *New:* the cone faces forward.

## A polish pass, once the model atlas is widened and every batch has landed

- Violet and gold glow materials for the Void Pearl and the Backstep Hourglass (they reuse blue and amber).
- The hourglass copies the HDR frame every frame while charged: copy on use instead.
- Forces act on areas too: the Void Pearl's pull should drag smoke and gas, as the Gale Fan's push already does.
- A hiss only where water or frost puts a fire out, not for smoke.
- Flames that visibly lean when fanned; wind streaks that read on sunlit sand; the Tide Orb's spray less like smoke
  and its ripples less like UI rings; a pool evicted at full depth shows for up to 6 s after the ground is dry.
- A gamepad button for the arm slot (key T). Sliding and soaked have no sound of their own.
- No cue of any batch has been listened to: the owner's ears are the check.
- Shader budgets after the ice and water shading: the scene programs stand at 6.52/7, 8.41/9, 6.89/7.5 and 8.24/9 s.
