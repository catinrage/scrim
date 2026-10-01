# Portal gun

The user asked for it by name; looks first. Left click fires blue, right click orange; each player owns one pair.

## How it plays

- **The gun** (`portal-gun`, `src/sim/content/portal.ts`): a heavy item, two self-charging cells (no reload), a bolt
  per click at 75 m/s (`portal-blue` / `portal-orange`: ballistic, no gravity, the `portal` payload). Bots never
  pick it up (no bot hints).
- **Placing** (`sim/portals/place.ts`): a portal opens only on a wall face (walls of 2.2 m, blocks of 3 m) with about
  1.2 m of straight, clear face: the opening is nudged along the face up to `NUDGE` 1.25 m to fit; props, stems and
  the other portals on that face block it. Otherwise the bolt fizzles (`portalFizzle`). Firing a colour again moves
  that portal (`portalClose` "moved", then `portal`). A soldier leaving closes his pair.
- **A portal is its gun's** (the fix round; `PortalEntity.gun`: the instance that fired its bolt, the one in hand
  first): the moment that gun is no longer its owner's — dropped with G, fallen from its hands at its death, gone
  with the kit at a respawn — both its portals close (`portalClose` "dropped": the closing look and sound), checked
  in the `Deployed` phase; whoever picks the gun up starts with none. A bolt still flying when its gun goes fizzles.
  Its owner's death alone (the gun slung, staying with the body) leaves them open, as in Portal. Portals a sandbox
  action or a test opens with no gun (`gun` −1) stay. Test: `sim-portals-drop`.
- **Through a linked pair** (`sim/portals/transit.ts`; the mapping: `u` along the face and `w` out of it become −`u`,
  −`w` at the other end, a turn of `atan2(nB) − atan2(nA) + π`):
  - soldiers (`soldierThrough`, after `moveSoldier`): touching the face inside the opening and moving into it —
    out of the other end, clear of it, velocity and aim turned; the local player's held move keys stay turned until
    they change (`client/portal-steer.ts`), the camera cuts with him;
  - grenades (the bounce motion's walls) and swept projectiles (rockets, 40 mm, bolts: `sweptTick`'s wall faces) —
    through a `PortalGate`: moved and turned mid-tick, keeping their arming, the distance flown, the fuse and the
    motor;
  - rounds (`sim/portals/rounds.ts`): the hitscan line goes on from the other end, up to `MAX_HOPS` 3 portals, within
    its range; each leg is its own `bullet` (`portal` on the one that went in, `from` and `after` on the one out);
  - sight (`sim/portals/sight.ts`, one rule for the fog of war, team sight and the bots): an eye that sees a window's
    spot (0.4 m out) sees what the other end sees from its peek point inside that end's window (a half ellipse,
    `reach` 3.2 m out, `wide` 1.9 m either side);
  - sound (`audio/portal-hearing.ts`): a cue in front of the far end is heard from behind the near end's face when
    that way is open and shorter than the direct one (or the direct one is walled off).
- **One teleport signal**: `transit` (`id`, `what`, `from`, `to`, entry `x y z`, exit `x2 y2 z2`, `turn`). The
  interpolation forgets the id (a snap), the soldier rig is carried through (`SoldierRig.onTransit`, `carryGait`), a
  rocket's smoke and exhaust and a bolt's trail end at the entry face and start again at the exit, audio flybys
  forget the rocket. Tracer timing follows a round's legs (`client/tracer.ts` `RoundLegs`, `legTime`: the tracer
  clocks, the effects' and the audio's), and a leg's tracer is drawn once the leg before it has reached the portal.
  A held grenade's arc goes through the portals (`throwArc(…, gate)`, `PortalGate.over`).
- **Determinism**: portals are sim entities (`portal` kind); passages are exact and in the golden master's order;
  nothing changes without portals.

## The look

- **The oval** (`render/glsl/entity-portal.ts`): ray-cast onto the face — swirling energy in the end's colours, a
  burning rim with sparkles, a halo, a faint glow at its foot; it opens over 0.28 s and flares on a passage
  (`client/renderers/portal.ts`, which also spills a shadowed point light and throws sparks and motes).
- **The window** (`client/systems/portals.ts` → `client/sub-views.ts` → `render/portal-views.ts`,
  `glsl/portal-window.ts`): a half ellipse on the floor in front of each end of a linked pair, showing the live view
  round the other end: its own `FrameView` (camera over the far window, fog eye at the far peek point, its own lights,
  `hide` = the far portal) rendered into a 320² target before the frame, then laid on the floor under the entities.
  At most `MAX_WINDOWS` 2 live windows (the nearest); the rest, and lone portals, swirl. The view fades out where
  the eye does not see the window's spot.
- **Effects** (`client/systems/portal-effects.ts`): the bolt (a comet in its colour with a light), the opening
  (sparks round the rim, a flash, a ripple), the fizzle (a pop, a ring, sparks, grey wisps), a passage (sparks,
  motes, a ripple at both ends; the local player's own washes the screen in the far colour). Sounds:
  `audio/synth-portal.ts` (fire, open, close, fizzle, transit).

## Tuning

`OPENING` (size, reach, wide) and `BOLT` in `content/portal.ts`; `PORTAL_ENDS` colours in `looks/portal/looks.ts`;
`LIGHT`, `OPEN`, `CLOSE` in `renderers/portal.ts`; `WINDOW_RES` in `render/portal-views.ts`; `MAX_WINDOWS` in
`client/sub-views.ts`; `__scrim.ext.portals` (`stats`, `pairs`, `portals`, `windows(on)`).

Scenarios: `portal` (placing, windows, a round, an HE and a walk through, a fizzle, night), `portal-through` (an RPG
and a burst through the pair), `portal-perf` (the windows' GPU cost). Tests: `sim-portals*` (`sim-portals-drop`: the
gun dropped, a death, a bolt in flight), `portal-client`,
`portal-teleport`, `audio-portal-hearing`.

## Cost

Nothing without a window on screen. Each live window is a 320² world pass plus its occlusion rows; the GPU timer
(`portals`, `windows`) put the two views at 4–6 ms on the shared WSL GPU of the test machine (queries there include
submission gaps; the frame total rose about 2 ms). Room to cut: a lower `WINDOW_RES`, one live window, or reusing the
frame's occlusion rows.

## Open

- Bots neither shoot nor path through portals; the incoming-grenade warning does not follow a grenade through one.
- A window's view is the top-down view over the far end, not a perspective through the opening.
