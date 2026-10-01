# Overhead — tracers under canopies, roofs shown faintly

The user's reports (ROADMAP Phase 0b, the playtest round):

> i feel like bullet trace goes over palm trees leafs, which is wrong

> if there are any roof or cover that stops rain or cast shadow, it should not be hidden, just display it but with
> very low alpha, so players know there is something there

## What was wrong

- **Every particle was drawn over every canopy.** The renderer drew the alpha entities — soldiers, then the palms,
  lanterns and awnings, which is why a palm's crown covers a soldier — and only then the lit and the glow particles.
  A tracer at chest height, a muzzle flash, sparks, blood mist, a rocket's trail: all over the fronds, the awnings,
  the lanterns.
- **Covered floors had an invisible roof.** `TILE_FLAG.Covered` puts a roof at `COVERED_ROOF_HEIGHT` (2.2 m): no sun
  under it, a shadow beside it, dry floor under it, the rain stopped over it — and nothing drawn. Rain was hidden over
  covered tiles at every height ("the roof is drawn see-through"), so it ended at an edge nobody could see.
  (Awnings were drawn: opaque striped canvas, faded while someone the player sees stands under one.)

## The overhead layer

`EntityDraw.overhead` marks a canopy: a palm's crown, an awning, a lantern hung under a roof, the roof layer. The
renderer (`drawWorld`) draws, depth-tested: the scene → the alpha entities (soldiers, grenades, trunks, props) → the
particles **under** the layer (lit, then additive entities and glows) → **the overhead layer** → the particles above
it → what flies above all of it (`EntityDraw.aloft`: a drone in the air, at its own height — drone.md) → the weather. So whatever flies under a canopy is covered by it with the canopy's own coverage — solid under a
frond, through its gaps between them, faintly under a roof — exactly as a soldier is.

- **The palm** is drawn in two parts (`PALM_FS` `uP[1].w`: 0 whole, 1 trunk and roots, 2 crown): the trunk with the
  ground props, the crown overhead (`client/systems/props.ts`). Lanterns (1.8 m, under the roofs) and awnings are
  overhead too; floodlights and street lamps stay with the ground props (their poles stand in the action).
- **Above every canopy:** `DrawLists.overheadTop` is the top of the highest overhead entity drawn this frame; the
  particle pools move the particles above it to the end of their batch (`Particles.batch(above)`, `ParticleBatch.low`),
  and the renderer draws those after the layer (a glint at a mortar shell's apex stays over a palm). Nothing is split
  when no canopy is drawn. Flying grenades and shells write their depth (`EntityDraw.depth`; the grenade shader
  discards its empty corners): one above a canopy stays over it, one under it is covered.
- Order inside the layer (`OVERHEAD_ORDER`): lanterns, the roof layer, awnings, palm crowns.
- `__scrim.ext.overhead.enabled(false)` draws everything in the old order (no roof layer, whole palms): the perf A/B.

## The roof layer

Every covered tile's roof — covered open floor, or a crate or a pillar under it; not where an awning hangs (the
awning is that tile's cover) — is drawn faintly at the roof's height (`render/glsl/entity-roof.ts`,
`client/systems/roofs.ts`):

- **Its tiles** as rectangles that never overlap (`client/overhead.ts roofRects`: a row's runs grown down while the
  next row repeats them), each with its region's material, beam direction and outline; one quad per rectangle in
  view, lying on the roof's plane. None on a map without covered tiles: nothing drawn, nothing split.
- **The material** is the floor it covers, most of the region (`ROOF_OF_FLOOR`): paving under clay tiles, stone and
  planks under timber, concrete, asphalt and gravel under corrugated tin, earth and sand under canvas.
- **Skin faintest, frame stronger** (`ROOF_LOOK`): the skin (α 0.085) a hint of the material; beams (0.22) across the
  region's long side, every 1.5 m (2 m for tin and canvas), laid from the region's corner so they run on across the
  rectangles' seams; the outline (0.42) all round the region — eaves over open floor, the wall plate along a wall, the
  line where awnings or pillars take over — each rectangle drawing its own share (`RoofRect.edges`, uExtra).
- **Lit** as a surface open to the sky (`shade()`: the sun, a tall wall's or a palm's shadow on it, lamps above it),
  seen as roofs are by the fog of war (`roofOut`: always seen, only the focus cone dims it), in the mist where it is.
  **At night** a faint layer over a lamplit floor cannot show (a pool of lantern light that bright stays white through
  it), so the frame is what shows: beams 0.5, the outline 0.62 as the sun goes (the soldiers' `darkness()` rule), dark
  lines across the pools.
- **The weather on it:** rain darkens it, makes it shine and beads on it (`rainBeads`, shared with the awnings); the
  rain falls onto it and splashes there (`glsl/weather-precip.ts`: `openAir` stops a drop at the roof, not at the
  roof's column; a splash over a covered tile lands on the roof); snow lies on it in drifts, thin at the edges.
- **Fainter over the local soldier:** a soft cut-away (to 0.3 of it within 1 m, gone by 2.4 m) round where the
  camera's ray to their chest crosses the roof. Soldiers, tracers and name tags under it stay readable: the skin is
  0.085 (snow drifts 0.4), the rest thin lines.

Awnings keep their canvas (they were never hidden: opaque, faded while someone the player sees stands under one),
join the layer's order, bead in the rain and glow over a lantern at night (`lightBelow`: canvas lets the lamps under
it through).

## Left as they were

- Floodlights and street lamps are drawn with the ground props: their poles stand in the action (sparks off a pole
  would go under it), so a round passing under a street lamp's arm is drawn over the arm.
- Particles are split at the highest canopy drawn, not per canopy: smoke rising over an arcade next to a taller palm
  is drawn under the faint roof (dimmed by its 0.085).
- The roof layer is flat at 2.2 m; an awning's tile has no roof layer of its own (the awning is its cover).

## Performance

GPU timer queries (`__scrim.ext.perf.bench`: medians of 90–120 frames, the best of several rounds; RTX 3070 Laptop
through WSL's d3d12, 1920 × 1080, the GPU shared with other runs), the layer on, the roof layer skipped
(`renderer.skipEntities`), and the layer off (the old order):

| View | Off | On | The roof layer |
| --- | --- | --- | --- |
| Dust Yard's arcade (a 32 × 5 m roof, 3 rectangles), golden hour | 1.30 ms | 1.45 ms | 0.14 ms |
| the same, rain at night | 1.76 ms | 1.97 ms | 0.19 ms |
| Dust Valley's bazaar hall (8 rectangles in view), golden hour | 1.43 ms | 1.55 ms | ~0.12 ms |
| Dust Valley's base (5 small rectangles, palms), golden hour | 1.07 ms | 1.10 ms | ~0.03 ms |

Everything else — the palms drawn in two parts, the new order, the particles' split — is within the noise (the
layer on with the roof skipped v off: 0.00–0.02 ms). A map without covered tiles draws no roof and splits nothing.
The roof's lighting is its top's only (`roofShade`: the lamps' loop walked with the plane's normal, so every lamp
under it is skipped at once) and it takes the air's veil without the mist's lamp glow (`roofFinish`: that glow is
the scene's under it, seen through it): together 0.27 → 0.19 ms in rain at night. The roofs' rectangles are built
once per map (Dust Valley: 100 rectangles over 1,065 tiles, under 2 ms) and again only when a tile changes.

## Scenarios

- `overhead` (Dust Yard): a tracer under the palm on the square and the blood of the soldier it hits there, a muzzle
  flash under the crown, a round down the arcade at noon and at night; the arcade and its awnings at noon, golden hour,
  in rain at night and in snow; the player under the roof. `OVERHEAD_ONLY=tracer` or `yard`.
- `overhead-valley` (Dust Valley): the checkpoint's canopy, the market row, the bazaar's hall, the village and plaza
  stalls, the tunnel — noon, rain at night, snow. `OVERHEAD_ONLY=checkpoint,market,…`.
- `overhead-perf`: the passes with the layer on and off, over the arcade and over the town.
