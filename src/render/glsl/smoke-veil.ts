/**
 * The smoke veil (smoke track): how much of a thing inside a smoke cloud the
 * camera sees — the transmittance of the smoke on the view ray from a point
 * up out of the clouds (uSmoke) and their carved holes (uCarveA/B). The GLSL
 * twin of client/smoke-veil.ts (the CPU reference the HUD and the tests use);
 * keep the two in step.
 *
 *  - smokeVeil(p): 1 in the clear, ~0 deep in a cloud. Free without smoke
 *    (SMOKE_COUNT 0) and a few instructions per cloud a point is outside.
 *  - veiled(c, p, floorT): premultiplied colour c seen through the veil at p,
 *    never fainter than floorT (the local player's VEIL.localMin).
 *  - carveRoot(k, p): a tunnel dug from inside its cloud stays shut round
 *    its root, the shooter (SMOKE_CARVE_LOOK's holes too: carveRooted per
 *    particle in the vertex shader, carveRootAt per fragment).
 *  - veilBubble(q): what is left of the smoke at q round the local eye
 *    (uEye.xy; VEIL.bubble) — the veil and the cloud's puffs both thin there.
 *  - smokeDensity(p), smokeSunDepth(p), smokeSkyDepth(p): the same volume
 *    for lighting the cloud's own puffs (glsl/particles.ts): how much smoke
 *    the sun's light and the sky's cross to reach a point inside it.
 *
 * A cloud is only where it floods (glsl/smoke-flood.ts `floodAt`): never on
 * a wall's top, never in the corridor behind it, thinning to nothing at a
 * wall's face.
 *
 * Requires HEADER and WORLD (the ground a cloud stands on).
 */
import { VEIL } from "../../client/smoke-veil";
import { SMOKE_FLOOD } from "./smoke-flood";

const f = (v: number): string => v.toFixed(4);

export const SMOKE_VEIL = /* glsl */ `
${SMOKE_FLOOD}
#define VEIL_K ${f(VEIL.extinction)}
#define VEIL_INNER ${f(VEIL.inner)}
#define VEIL_OUTER ${f(VEIL.outer)}
#define VEIL_FULL ${f(VEIL.full)}
#define VEIL_TOP ${f(VEIL.top)}
#define VEIL_EDGE ${f(VEIL.carveEdge)}
#define VEIL_LOCAL ${f(VEIL.localMin)}
#define VEIL_DEPTH_CUT ${f(VEIL.depthCut)}
#define VEIL_BUBBLE_IN ${f(VEIL.bubble.inner)}
#define VEIL_BUBBLE_OUT ${f(VEIL.bubble.outer)}
#define VEIL_BUBBLE_THIN ${f(VEIL.bubble.thin)}
#define VEIL_ROOT_IN ${f(VEIL.root.in)}
#define VEIL_ROOT_OUT ${f(VEIL.root.out)}

/** Hole k is a bullet's tunnel dug from inside its cloud (it starts where the shooter stands, not on the rim). */
bool carveRooted(int k) {
  vec4 A = uCarveA[k];
  vec4 c = uSmoke[int(uCarveB[k].y + 0.5)];
  return length(A.zw - A.xy) >= 1e-3 && length(A.xy - c.xy) < c.z - 0.3;
}

/** How much of a rooted hole k's opening shows at p: shut round its root, open from VEIL_ROOT_OUT m along it. */
float carveRootAt(int k, vec2 p) {
  vec4 A = uCarveA[k];
  vec2 w = A.zw - A.xy;
  return smoothstep(VEIL_ROOT_IN, VEIL_ROOT_OUT, dot(p - A.xy, w) / max(length(w), 1e-3));
}

/**
 * How much of hole k's opening shows at p for its root: a bullet's tunnel dug from inside its cloud
 * stays shut within a metre of where it starts (the shooter), so whoever fires from inside a cloud is
 * not shown by his own tunnel; 1 for a tunnel dug from outside (it opens at the rim) or a blast's disc.
 */
float carveRoot(int k, vec2 p) { return carveRooted(k) ? carveRootAt(k, p) : 1.0; }

/** What is left of the smoke at q round the local player's eye: 1 − VEIL_BUBBLE_THIN close by, 1 further off. */
float veilBubble(vec2 q) {
  return 1.0 - VEIL_BUBBLE_THIN * (1.0 - smoothstep(VEIL_BUBBLE_IN, VEIL_BUBBLE_OUT, length(q - uEye.xy)));
}

/** Metres of full-density smoke in a column from zr (over the cloud's ground) to its top. */
float veilColumn(float zr) {
  float z = max(zr, 0.0);
  float fade = VEIL_TOP - VEIL_FULL;
  float t = clamp((z - VEIL_FULL) / fade, 0.0, 1.0);
  return max(VEIL_FULL - z, 0.0) + fade * (0.5 - t + t * t * t - t * t * t * t * 0.5);
}

/** How open cloud \`cloud\`'s carved holes leave it at q (the sim's carveOpenAt: a soft rim VEIL_EDGE wide). */
float veilHoles(int cloud, vec2 q) {
  float open = 0.0;
  for (int k = 0; k < min(int(uCarve.x), MAX_CARVES); k++) {
    vec4 B = uCarveB[k];
    if (int(B.y + 0.5) != cloud || B.x <= 0.0) continue;
    vec4 A = uCarveA[k];
    vec2 w = A.zw - A.xy;
    float t = clamp(dot(q - A.xy, w) / max(dot(w, w), 1e-10), 0.0, 1.0);
    open = max(open, clamp((B.x - length(q - A.xy - w * t)) / VEIL_EDGE + 0.5, 0.0, 1.0) * carveRoot(k, q));
  }
  return open;
}

/** How much of the point p the camera sees through the smoke above it: 1 clear .. 0 hidden. */
float smokeVeil(vec3 p) {
  if (SMOKE_COUNT == 0) return 1.0;
  // The view ray climbs toward the camera: it drifts this far across the floor per metre up.
  vec2 drift = (uCam.xy - p.xy) / max(CAM_H - p.z, 1.0);
  float reach = VEIL_TOP * length(drift);
  float depth = 0.0;
  for (int i = 0; i < SMOKE_COUNT; i++) {
    vec4 c = uSmoke[i];
    if (c.w <= 0.0 || c.z <= 0.0 || length(p.xy - c.xy) > c.z * VEIL_OUTER + reach) continue;
    float zr = p.z - groundAt(c.xy);
    if (zr >= VEIL_TOP) continue;
    // Half way up the column the ray crosses, its density across the cloud.
    vec2 q = p.xy + drift * ((VEIL_TOP - max(zr, 0.0)) * 0.5 + max(-zr, 0.0));
    float r = length(q - c.xy) / c.z;
    if (r >= VEIL_OUTER) continue;
    float rho = c.w * (1.0 - smoothstep(VEIL_INNER, VEIL_OUTER, r)) * floodAt(i, q);
    if (rho <= 0.0) continue;
    if (uCarve.x > 0.5) rho *= 1.0 - veilHoles(i, q);
    depth += rho * veilBubble(q) * veilColumn(zr);
  }
  return depth > 0.0 ? exp(-VEIL_K * depth * sqrt(1.0 + dot(drift, drift))) : 1.0;
}

/** The clouds' density at p (each 0..1 at its heart, summed; holes and the bubble left out). */
float smokeDensity(vec3 p) {
  float d = 0.0;
  for (int i = 0; i < SMOKE_COUNT; i++) {
    vec4 c = uSmoke[i];
    if (c.w <= 0.0 || c.z <= 0.0) continue;
    float r = length(p.xy - c.xy) / c.z;
    if (r >= VEIL_OUTER) continue;
    float zr = p.z - groundAt(c.xy);
    d += c.w * (1.0 - smoothstep(VEIL_INNER, VEIL_OUTER, r)) * step(0.0, zr) * (1.0 - smoothstep(VEIL_FULL, VEIL_TOP, zr)) * floodAt(i, p.xy);
  }
  return d;
}

/** Metres of full-density smoke the sun's light crosses on its way to p (the first 4.5 m of it). */
float smokeSunDepth(vec3 p) {
  vec3 L = uSunDir.xyz;
  return smokeDensity(p + L * 0.25) * 0.5 + smokeDensity(p + L * 0.9) * 0.8 + smokeDensity(p + L * 1.9) * 1.2 + smokeDensity(p + L * 3.4) * 1.8;
}

/** Metres of full-density smoke straight above p (what the sky's light crosses). */
float smokeSkyDepth(vec3 p) {
  float d = 0.0;
  for (int i = 0; i < SMOKE_COUNT; i++) {
    vec4 c = uSmoke[i];
    if (c.w <= 0.0 || c.z <= 0.0) continue;
    float r = length(p.xy - c.xy) / c.z;
    if (r < VEIL_OUTER) d += c.w * (1.0 - smoothstep(VEIL_INNER, VEIL_OUTER, r)) * veilColumn(p.z - groundAt(c.xy)) * floodAt(i, p.xy);
  }
  return d;
}

/** How far into its cloud a point is: 1 at a cloud's heart, 0 from \`rim\` (a share of its radius) out. */
float smokeCore(vec2 p, float rim) {
  float core = 0.0;
  for (int i = 0; i < SMOKE_COUNT; i++) {
    vec4 c = uSmoke[i];
    if (c.z > 0.0) core = max(core, 1.0 - smoothstep(rim * 0.35, rim, length(p - c.xy) / c.z));
  }
  return core;
}

/** Premultiplied colour c at p, seen through the smoke above it (never fainter than floorT). */
vec4 veiled(vec4 c, vec3 p, float floorT) {
  if (SMOKE_COUNT == 0) return c;
  return c * max(smokeVeil(p), floorT);
}
`;
