# Looks: models and materials

A model is a list of parts with materials and animation codes (`model-types.ts`, built with the words of
`model-parts.ts` and `model-kit.ts`). Every model and material is packed into one texture, the model atlas
(`render/model-atlas.ts`), and drawn by one GLSL loop (`render/glsl/model.ts`). A look is data: no shader work.

## A new material

Give a model the material it needs; do not bend one that is nearly right. The atlas holds 2048.

1. Append a `MaterialDef` to `MATERIAL_DEFS` (`model-materials.ts`, with its `mat()` helper), or to a list of your
   family's own that `models.ts` appends to `MATERIALS` (as `deployables/models.ts` `DEPLOYABLE_MATERIALS` is).
   Append only: a part names its material by id, the atlas by its index.
2. Name it in a part: `box(x0, x1, { mat: "my-material", … })`.

That is all. A material is colour (linear RGB), highlight (`spec`, `gloss`), one of the finishes of `FINISH` (plain,
metal, polymer, wood, paint, rubber, glass, emissive, livery), edge wear and what it wears to, a glow, a grain, and
how clear it is. It costs a row of the atlas: four texels. A new *finish* is shader work
(`render/glsl/model-materials.ts`), and so is a new animation code or surface pattern (`ANIM`, `DETAIL`: append the
name, then teach the loop).

## A new model

One `ModelDef` in a family file, the family's list appended in `models.ts` (append only: a model's atlas row is its
index + 1). Parts are drawn in the order written: a detail after what it sits on.

## What the atlas holds

| | holds |
| --- | --- |
| materials (a row each) | 2048 |
| animation codes (`ANIM`) | 128 |
| surface patterns (`DETAIL`) | 64 |
| shapes (`SHAPE`) | 32 |
| part flags (`PART_FLAG`) | 10 |
| parts in one model | 256 (`MAX_PARTS`); what a hand holds: 64 (a page), and an item keeps to 32 (`ITEM_PARTS`) — a piece of armour, worn and never held, to a page |
| rows: a model, plus one for each 64 parts past its first 64; or a material | 2048 (`MAX_ROWS`) |

Nothing overflows in silence. A value past its field, a model past its parts, an unknown name: `packAtlas` throws at
boot and in the tests, naming the model, the part and the limit. `tests/looks-atlas-limits.test.ts` packs the game's
content and fails when a table is three quarters full: widen its field then (`render/model-code.ts` `CODE`), before
the content that needs the room is written. `__scrim.ext.looks.limits()` says how full each is now.

Parts cost time where they are on the screen: every pixel of a model's quad walks its part list, skipping by its
bins. A hull of 60 parts is fine; a model of 200 is for something large and seldom drawn. Past 64 parts a model is
in pages and is drawn by a program of its own, `model-paged` (`model-custom.ts` `modelShader`), whose loop costs
about a tenth more for each part: the other models pay nothing for it. No shipped model is that large yet, so
`model-paged` is built when one is first drawn; the first to ship takes it out of `ON_DEMAND_ENTITY_SHADERS` and
`COSMETIC_ENTITY_SHADERS` (`render/glsl/entities.ts`: a test says so when it happens).

The loop is the hottest code the models have, and what looks free in it is not: turning pages in every program, a
material's address with a shift and a product in it, a code word read a few lines later each cost the models' draws
5 to 13 % on the desktop app's backend. A change to the loop or to the atlas's layout is measured against the tree
before it, turn about on the same frames (below), before it is believed.

## Seeing it

- `bun tools/shot.ts models <dir>`: every primitive in every material of the registry — a new one is a new row —,
  the patterns, a small vehicle (the showcase: `tools/scenarios/looks-showcase.ts`, a scenario's own models, not in
  the game's atlas).
- `bun tools/shot.ts atlas-spread <dir>`: every shipped model, upright, lying, animated. Two runs of one build match
  pixel for pixel: run it before and after a change to the atlas or its shader and compare with `tools/perf-diff.ts`.
  With `ATLAS_SPREAD_BENCH=60` it times the models' draws instead (60 short samples); with `ATLAS_SPREAD_LAB=<a
  checkout from before the change>` too, that tree's model program and atlas are built beside the page's own and the
  two are timed turn about on the same frames (and must draw the same picture).
- `bun tools/shot.ts atlas-pages <dir>`: a model of 150 parts against the same parts as three models.
- A scenario's own models: `addModels(page, models)` (`tools/scenarios/looks-kit.ts`) hands them to the page, which
  packs them after the game's.
