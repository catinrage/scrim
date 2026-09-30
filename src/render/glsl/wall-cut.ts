/**
 * What a wall hides of something beside it (the playtest round: smoke and
 * blasts stay out of walls): a soft thing drawn as a flat quad at its height
 * — a blast's fire, its smoke and dust, a flame, a glow, a ring — does not
 * show where a wall stands between its centre and the point drawn, nor
 * inside the wall itself: not on a wall's top, not in the corridor behind it.
 * Fire is cut so at any height (the fireball round): above a wall's top too,
 * where only a thin lip of it shows over the top's edge (a quad above the
 * top, cut at the wall's line, lies a little outward on the screen).
 *
 *  - WALL_CUT_REACH: how far (m) the wall-distance texture tells (a quad
 *    reaching less far from its centre than the nearest wall needs no test).
 *  - wallCutNear(c, reach, z): the vertex shader's test: a wall (or a tall
 *    block) within `reach` of c, below which the thing at height z sits.
 *  - fireCutNear(c, reach, z): the same for fire, at any height — unless it
 *    burns on a wall's top or on a roof (then it spreads over it).
 *  - wallBetween(c, p): the fragment's: a tile at least wall height on the
 *    way from c to p, p's own tile included, c's not (a DDA: up to 16 tiles,
 *    so a blast's ring several metres wide is cut too).
 *
 * Requires HEADER and WORLD; wallCutNear and fireCutNear also LIGHTING (wallDistAt, coveredAt).
 * Guarded: several chunks of one program may include it.
 */
import { WALLDIST_MAX } from "../level-textures";
import { SOLID, SOLID_HEIGHT } from "../../sim/map-types";

export const WALL_CUT = /* glsl */ `
#ifndef WALL_CUT_DONE
#define WALL_CUT_DONE
#define WALL_CUT_H ${SOLID_HEIGHT[SOLID.Wall]!.toFixed(3)}
#define WALL_CUT_REACH ${WALLDIST_MAX.toFixed(1)}

/** A tile at least wall height stands on the way from c to p (p's tile included, c's own not). */
bool wallBetween(vec2 c, vec2 p) {
  ivec2 t = ivec2(floor(c));
  ivec2 end = ivec2(floor(p));
  if (t == end) return false;
  vec2 v = p - c;
  vec2 ad = abs(v);
  ivec2 stp = ivec2(v.x > 0.0 ? 1 : -1, v.y > 0.0 ? 1 : -1);
  vec2 tDelta = vec2(ad.x > 1e-6 ? 1.0 / ad.x : 1e9, ad.y > 1e-6 ? 1.0 / ad.y : 1e9);
  vec2 tMax = vec2(
    ad.x > 1e-6 ? (v.x > 0.0 ? float(t.x) + 1.0 - c.x : c.x - float(t.x)) * tDelta.x : 1e9,
    ad.y > 1e-6 ? (v.y > 0.0 ? float(t.y) + 1.0 - c.y : c.y - float(t.y)) * tDelta.y : 1e9
  );
  for (int i = 0; i < 16; i++) {
    if (tMax.x < tMax.y) { tMax.x += tDelta.x; t.x += stp.x; }
    else { tMax.y += tDelta.y; t.y += stp.y; }
    if (heightAt(t) >= WALL_CUT_H - 0.01) return true;
    if (t == end) return false;
  }
  return false;
}
#endif
`;

/** The vertex shader's side (needs LIGHTING's wallDistAt). */
export const WALL_CUT_NEAR = /* glsl */ `
/** A wall within \`reach\` m of c: its fragments must test wallBetween. */
bool wallWithin(vec2 c, float reach) { return reach >= WALL_CUT_REACH || wallDistAt(c).g * WALL_CUT_REACH < reach; }

/** A wall within \`reach\` m of c, and the thing at height z below its top: its fragments must test wallBetween. */
bool wallCutNear(vec2 c, float reach, float z) { return z < WALL_CUT_H && wallWithin(c, reach); }

/**
 * Fire: a wall within \`reach\` m of c at any height, unless it burns on a wall's top (c's tile a wall) or on a roof
 * (a shell's burst on an arcade: sim/roofs.ts; its pillars stand under it) — there it spreads over the top.
 */
bool fireCutNear(vec2 c, float reach, float z) {
  if (z >= WALL_CUT_H && (heightAt(ivec2(floor(c))) >= WALL_CUT_H - 0.01 || coveredAt(c) > 0.5)) return false;
  return wallWithin(c, reach);
}
`;
