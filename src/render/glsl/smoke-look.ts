/**
 * How a smoke cloud's own puffs look (smoke track; glsl/particles.ts lit
 * kinds 7 blast smoke and 12 a cloud's puff), on the cloud volume of
 * smoke-veil.ts — the same volume that hides what stands inside the cloud,
 * so the smoke looks as thick as it hides:
 *
 *  - SMOKE_LOOK_VS (per corner): `smokeLamps`, light from lamps, flashlights
 *    and flashes scattered every way by the cloud (a flashlight's beam lights
 *    the smoke it crosses); `smokeSelfShadow`, the sun's light dimmed by the
 *    smoke it crosses to reach the puff and the sky's by the smoke above it,
 *    so the sunny side and the tops glow and the far side and the depths are
 *    shaded; `smokeCore`: how deep in its cloud a puff sits.
 *  - SMOKE_LOOK_FS: `smokeBody`, a lumpy ball turning slowly; a cloud's
 *    puff firm and dense at the cloud's heart, softer and thinner at its rim,
 *    its finest lumps the cloud's own, drifting on the wind across its puffs
 *    so the edge frays (blast and muzzle smoke keep their own shape).
 *
 * No particles are added: the look is in how the existing puffs are shaped
 * and lit (the cloud draws its puffs lowest first, effects-blasts.ts).
 * SMOKE_LOOK_VS requires LIGHTING and SMOKE_VEIL; SMOKE_LOOK_FS NOISE.
 */

export const SMOKE_LOOK_VS = /* glsl */ `
/** The sun dims by SELF_SUN per metre of smoke it crosses, down to SUN_MIN (light scattered on); the sky by SELF_SKY, down to SKY_MIN. */
#define SMOKE_SELF_SUN 0.7
#define SMOKE_SUN_MIN 0.3
#define SMOKE_SELF_SKY 0.5
#define SMOKE_SKY_MIN 0.6
/** The most light lamps and flashes give a cloud's puff corner (HDR; one right by a light would go white). */
#define SMOKE_LAMP_MAX 1.6

/** Lamps, flashlights and flashes on a cloud's puff corner at w, from any side (four level normals sum to ~1.2×). */
vec3 smokeLamps(vec3 w) {
  vec3 lit = vec3(0.0);
  vec3 spec = vec3(0.0);
  pointLights(w, vec3(1.0, 0.0, 0.0), 8.0, lit, spec);
  pointLights(w, vec3(-1.0, 0.0, 0.0), 8.0, lit, spec);
  pointLights(w, vec3(0.0, 1.0, 0.0), 8.0, lit, spec);
  pointLights(w, vec3(0.0, -1.0, 0.0), 8.0, lit, spec);
  return min(lit * (1.0 / 1.2), vec3(SMOKE_LAMP_MAX));
}

/** Dim a puff's sun and sky light by the smoke they cross to reach \`top\` (the puff's upper side, what the camera sees). */
void smokeSelfShadow(vec3 top, inout vec3 sun, inout vec3 amb) {
  if (SMOKE_COUNT == 0) return;
  sun *= mix(SMOKE_SUN_MIN, 1.0, exp(-SMOKE_SELF_SUN * smokeSunDepth(top)));
  amb *= mix(SMOKE_SKY_MIN, 1.0, exp(-SMOKE_SELF_SKY * smokeSkyDepth(top)));
}
`;

export const SMOKE_LOOK_FS = /* glsl */ `
/**
 * A smoke puff's coverage at local point l (|l| = r <= 1, seed 0..1, world
 * point w); a cloud's own puff (\`cloud\`) by \`core\`, 1 at the cloud's
 * heart .. 0 at its rim. n: its lumps (0..1), for the shading.
 */
float smokeBody(vec2 l, float r, float seed, vec2 w, bool cloud, float core, out float n) {
  float turn = seed * 6.2832 + TIME * (seed - 0.5) * 0.3;
  vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * l;
  vec2 fine = cloud ? w * 1.7 - uEnv.xy * TIME * 0.45 + vec2(TIME * 0.07, 0.0) : q * 11.0 + seed * 5.0;
  n = vnoise(q * 2.3 + seed * 31.0) * 0.55 + vnoise(q * 5.1 + seed * 17.0) * 0.3 + vnoise(fine) * 0.15;
  if (!cloud) return (1.0 - smoothstep(0.5, 0.86, r + (n - 0.5) * 0.5)) * (0.82 + 0.18 * n);
  float edge = r + (n - 0.5) * mix(0.62, 0.45, core);
  float body = 1.0 - smoothstep(mix(0.34, 0.52, core), 0.86, edge);
  return body * mix(0.8, 1.0, core) * (0.82 + 0.18 * n);
}
`;
