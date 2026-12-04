/**
 * The melt map's layout and model (heat melts the snow, the fix round), shared
 * by the pass that stamps it (render/melt.ts), the scene's snow that reads it
 * (glsl/weather-surface.ts) and the client that feeds it (client/snow-melt.ts):
 * a module of its own so the GLSL builders and the tests read it without the
 * GL pass.
 *
 * One float per texel over the whole map, MELT_RES texels a metre. The client
 * keeps a regrowth clock that runs with the snowfall (one unit: a bare patch
 * whitened again; it stops when the snow does). A stamp leaves `clock + melt`
 * on the texels it covers (less towards its edge), keeping the larger of that
 * and what was there (a max); what is bare at a texel is that less the clock
 * now, clamped to 0..1 (`meltLeft`, the shader's `meltAt`). So a patch stays
 * bare while its heat lasts and `melt − 1` regrowths after, then whitens from
 * its edges in, and only while it snows. The texture holds half floats: the
 * clock is kept small by rebasing (`meltBase`: every MELT_REBASE units the
 * stored values and the clock drop by that much together).
 *
 * The map's second channel is what an area leaves on the ground whatever the weather (appended, surfaces:
 * client/frost-stamps.ts): **frost** — an ice pool stamped into the snow layer, read by the same snow (`stampAt`) —
 * and **standing water**, which the wet ground and the puddles read. One number a texel says which and how much,
 * against one clock that runs with the game's time, a unit every FROST_FADE s (`stepFrostClock`):
 *
 *  - frost is stored above zero, `clock + ice` (ice 0..1), stamped with the map's max;
 *  - water below zero, `−(clock + depth)` (depth 0..WATER_DEEP: damp, wet, then standing), stamped with a min —
 *    after the frost, so water lies over ice where both are laid;
 *  - what is left is the stored value's size less the clock (`frostLeft`, `waterLeft`): a stamp is whole while it is
 *    laid again each frame, and thins away FROST_FADE s a unit after the last time — ice, and a pool draining to wet
 *    ground and drying. 0 is a texel nothing was ever laid on.
 *
 * Its clock is not rebased (a shift cannot tell the two signs apart): the client starts it again from 0, the channel
 * wiped, whenever nothing has lain for a while — and past FROST_CLOCK_MAX units of something always lying, at the
 * cost of one frame's pop.
 */

/** Texels per metre: a laser's strip (~0.3 m wide) spans five. */
export const MELT_RES = 16;
/** Hard VRAM cap for the melt map: max side and max texels (RG16F = 4 B/texel; 8M texels = 32 MiB). */
export const MELT_MAX_SIDE = 4096;
export const MELT_MAX_TEXELS = 8 * 1024 * 1024;
/**
 * The least a stamp eases over (m): two and a half texels, so the map holds a smooth field that its linear read
 * follows exactly along a strip — a thin strip thresholded from a coarser, harder field came out as a staircase.
 */
export const MELT_SOFT = 2.5 / MELT_RES;
/** The clock's span before a rebase (units of regrowth): half floats keep ~0.02 there. */
export const MELT_REBASE = 32;
/** What a texel no heat ever touched holds: bare nowhere, whatever the clock. */
export const MELT_EMPTY = -30000;

/** The part of the clock the stored values have already been lowered by: a whole number of MELT_REBASE. */
export const meltBase = (clock: number): number => Math.floor(Math.max(0, clock) / MELT_REBASE) * MELT_REBASE;

/** How bare a texel holding `stored` is at `clock` (both less the same base), 0 (snow as everywhere) .. 1 (bare). */
export const meltLeft = (stored: number, clock: number): number => Math.min(1, Math.max(0, stored - clock));

/**
 * What a stamp of `melt` leaves `d` m from its centre (radius r): all of it within 55 % of r, fading to nothing at r
 * — over MELT_SOFT at least (a thin strip is a ridge, whole only along its middle). The GPU's stamp also lets its
 * reach wander with a world-space noise (glsl/melt.ts: a ragged edge, never a clean circle or line); this is the
 * noise-free reference.
 */
export function stampValue(clock: number, melt: number, d: number, r: number): number {
  const soft = Math.min(r, Math.max(r * 0.45, MELT_SOFT));
  const t = Math.min(1, Math.max(0, (d - (r - soft)) / soft));
  return clock + melt * (1 - t * t * (3 - 2 * t));
}

/** Seconds a frost stamp of 1 takes to thin away once it is no longer laid (the frost clock's unit). */
export const FROST_FADE = 3;
/** The deepest a water stamp lies: up to 1 the ground is damp, then wet; past 1 water stands on it. */
export const WATER_DEEP = 2;
/** The frost clock's limit: half floats keep a sixteenth of a unit this far up; past it the client wipes and starts again. */
export const FROST_CLOCK_MAX = 120;
/** What a texel nothing was laid on holds in the frost and water channel. */
export const GROUND_EMPTY = 0;

/** The frost clock after `dt` more game seconds: a unit every FROST_FADE s, always running. */
export const stepFrostClock = (clock: number, dt: number): number => clock + Math.max(0, dt) / FROST_FADE;

/** What a frost stamp of `ice` (0..1) leaves a texel at frost clock `clock`, and a water stamp of `depth` (0..WATER_DEEP). */
export const frostStored = (clock: number, ice: number): number => clock + ice;
export const waterStored = (clock: number, depth: number): number => -(clock + depth);

/** How iced over a texel holding `stored` is at frost clock `clock`, 0 (none) .. 1 (a whole sheet): the shader's `stampAt`, above zero. */
export const frostLeft = (stored: number, clock: number): number => (stored > 0 ? Math.min(1, Math.max(0, stored - clock)) : 0);

/** How much water lies on a texel holding `stored` at frost clock `clock`, 0 .. WATER_DEEP: the shader's `stampAt`, below zero. */
export const waterLeft = (stored: number, clock: number): number => (stored < 0 ? Math.min(WATER_DEEP, Math.max(0, -stored - clock)) : 0);
