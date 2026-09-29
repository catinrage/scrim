/**
 * Where a smoke cloud is (the playtest round: smoke stays out of walls): the
 * tiles it floods (sim/areas/flood.ts), as the frame carries them —
 * uSmokeFloodA[i] its window (x0, y0, w, h in tiles; w 0: a cloud with no
 * flood, everywhere in its disc) and uSmokeFloodB[i · 4 + j / 4][j % 4] row
 * j's bits (bit k: tile x0 + k).
 *
 *  - floodTile(i, t): cloud i fills tile t — sight's rule (the eye's row).
 *  - floodAt(i, p): how much of cloud i is at p, 0..1: the tiles read
 *    bilinearly between their centres through FLOOD_EDGE, so the smoke thins
 *    to nothing at a wall's face (its looks: the veil, its density, the light
 *    through it, its puffs). client/smoke-flood.ts is its CPU twin.
 *  - floodClouds / floodPuff: a cloud's puff (glsl/particles.ts, lit kind
 *    CarvedSmoke) is cut where none of the clouds it may belong to floods.
 *
 * Requires HEADER (the frame block). Guarded: included by the veil and the
 * eye's row alike.
 */
import { FLOOD_EDGE } from "../../client/smoke-flood";

export const SMOKE_FLOOD = /* glsl */ `
#ifndef SMOKE_FLOOD_DONE
#define SMOKE_FLOOD_DONE
#define FLOOD_FROM ${FLOOD_EDGE.from.toFixed(4)}
#define FLOOD_TO ${FLOOD_EDGE.to.toFixed(4)}

/** Cloud i fills tile t (no flood: every tile). */
bool floodTile(int i, ivec2 t) {
  vec4 W = uSmokeFloodA[i];
  if (W.z < 0.5) return true;
  ivec2 l = t - ivec2(floor(W.xy + 0.5));
  if (l.x < 0 || l.y < 0 || l.x >= int(W.z + 0.5) || l.y >= int(W.w + 0.5)) return false;
  uint row = uint(uSmokeFloodB[i * 4 + (l.y >> 2)][l.y & 3] + 0.5);
  return ((row >> uint(l.x)) & 1u) != 0u;
}

/** How much of cloud i is at p: 1 inside its flood, thinning to 0 at the face of a tile it does not fill. */
float floodAt(int i, vec2 p) {
  if (uSmokeFloodA[i].z < 0.5) return 1.0;
  vec2 q = p - 0.5;
  ivec2 t = ivec2(floor(q));
  vec2 f = q - vec2(t);
  float a = floodTile(i, t) ? 1.0 : 0.0;
  float b = floodTile(i, t + ivec2(1, 0)) ? 1.0 : 0.0;
  float c = floodTile(i, t + ivec2(0, 1)) ? 1.0 : 0.0;
  float d = floodTile(i, t + ivec2(1, 1)) ? 1.0 : 0.0;
  return smoothstep(FLOOD_FROM, FLOOD_TO, mix(mix(a, b, f.x), mix(c, d, f.x), f.y));
}

/** The flooded clouds a smoke puff at c whose quad reaches \`reach\` m round it may belong to (bits of uSmoke). */
uint floodClouds(vec2 c, float reach) {
  uint mask = 0u;
  for (int i = 0; i < SMOKE_COUNT; i++) {
    vec4 S = uSmoke[i];
    if (S.z > 0.0 && uSmokeFloodA[i].z > 0.5 && length(c - S.xy) < S.z + reach) mask |= 1u << uint(i);
  }
  return mask;
}

/** How much of a puff of the clouds in \`mask\` shows at p: where any of them floods (the puff is cut at a wall's face). */
float floodPuff(vec2 p, uint mask) {
  float most = 0.0;
  for (int i = 0; i < MAX_SMOKES && mask != 0u; i++) {
    uint bit = 1u << uint(i);
    if ((mask & bit) == 0u) continue;
    mask &= ~bit;
    most = max(most, floodAt(i, p));
  }
  return most;
}
#endif
`;
