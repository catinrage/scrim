/**
 * A cone of light — a flashlight, a headlamp, a floodlight, a sentry's spot — as both the renderer and the sim's dark
 * rule weigh it: one function, written twice from the same constants (TypeScript here, GLSL in CONE_GLSL), so what
 * the screen shows lit is what the rules call lit (docs/plan principle 3).
 *
 * A real spotlight has a core at full strength and an edge that fades smoothly to nothing (its penumbra), and a little
 * spill round it off the reflector's lip: its pool on the floor never ends in a hard line. `coneShare` is the share of
 * a light's strength sent in a direction whose cosine with the cone's axis is `c`:
 *
 * - within the core (`c` ≥ `cosInner`): all of it;
 * - across the penumbra out to the edge (`cosOuter`): an S-curve, squared — flat at both ends, so no ring shows where
 *   the fade starts or stops, and long and dim toward the edge, as a beam's corona is;
 * - and the spill: CONE.spill of full strength at the edge, fading to nothing at CONE.spillCos (a little past square
 *   to the axis) — what lights the floor round a lamp and the hands of whoever carries it.
 *
 * The axis is 3D and points level or down (a lamp on a shoulder pitched toward the floor ahead, a floodlight on its
 * pole): the frame carries a unit axis's x and y (render/frame-uniforms.ts uLightC.xy, whose length is the cosine of
 * its pitch) and the shaders take z from them (`coneAxisZ`): no cone light points up.
 *
 * Pure arithmetic (+ − × ÷ √): the same bits on every engine (the sim imports it: smath's rule).
 */

export const CONE = {
  /** The spill's share of full strength at the cone's edge. */
  spill: 0.045,
  /** Where the spill has faded to nothing: the cosine of the angle off the axis (a little past square to it). */
  spillCos: -0.15,
} as const;

/** GLSL's smoothstep (edge0 < edge1). */
function smooth(e0: number, e1: number, x: number): number {
  const t = e1 > e0 ? (x - e0) / (e1 - e0) : x >= e1 ? 1 : 0;
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
}

/**
 * The share of a cone light's strength sent in a direction at cosine `c` from its axis (0..1): 1 in its core
 * (`cosInner`), fading over its penumbra to CONE.spill at its edge (`cosOuter`), and the spill fading to nothing at
 * CONE.spillCos. The renderer's is CONE_GLSL's `coneShare`, the same sum.
 */
export function coneShare(c: number, cosInner: number, cosOuter: number): number {
  const s = smooth(cosOuter, cosInner, c);
  const spill = CONE.spill * smooth(CONE.spillCos, cosOuter, c);
  return spill + (1 - spill) * (s * s);
}

/** The z of a cone's unit axis whose x and y are given (≤ 0: level or down) — what the shaders take from uLightC.xy. */
export function coneAxisZ(x: number, y: number): number {
  const h = 1 - x * x - y * y;
  return h > 0 ? -Math.sqrt(h) : 0;
}

/** A number as a GLSL float literal. */
const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/**
 * The cone in GLSL (after the Frame block): `coneShare` as above, and `coneAt(i, toP)` — light i's share toward a
 * point, `toP` the unit vector from the light to it (1 for a light that shines all round, or a line light).
 */
export const CONE_GLSL = /* glsl */ `
#define CONE_SPILL ${f(CONE.spill)}
#define CONE_SPILL_COS ${f(CONE.spillCos)}

float coneShare(float c, float ci, float co) {
  float s = smoothstep(co, ci, c);
  float spill = CONE_SPILL * smoothstep(CONE_SPILL_COS, co, c);
  return spill + (1.0 - spill) * (s * s);
}

float coneAt(int i, vec3 toP) {
  vec4 C = uLightC[i];
  if (C.w <= -1.0) return 1.0;
  return coneShare(dot(toP, vec3(C.xy, -sqrt(max(1.0 - dot(C.xy, C.xy), 0.0)))), C.z, C.w);
}
`;
