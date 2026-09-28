/**
 * The shape of a blood pool (effects track), shared by the decal stamp that
 * bakes it into the world decal map (glsl/decals.ts, DECAL_KIND.BloodPool)
 * and the entity that draws it while it still spreads (entity-pool.ts), so
 * the two are the same pool: a smooth, slightly lobed blob, thick and dark in
 * the middle, a thinner rim.
 */
export const POOL_SHAPE = /* glsl */ `
/**
 * A pool of radius R at q (m from its centre, x along its rotation): x its
 * coverage, y a factor on its colour (darker where it is deep). Edges are
 * softened over a texel (m).
 */
vec2 poolShape(vec2 q, float R, float seed, float texel) {
  float r = length(q);
  float ang = atan(q.y, q.x);
  float edge = R * (0.82 + 0.1 * sin(ang * 2.0 + seed * 13.0) + 0.06 * sin(ang * 5.0 + seed * 3.0));
  float a = 1.0 - smoothstep(-texel * 0.5, texel * 0.7, r - edge);
  a *= mix(0.93, 0.62, smoothstep(edge * 0.4, edge, r));
  return vec2(a, mix(0.65, 1.1, smoothstep(0.0, edge, r)));
}
`;
