/**
 * What the overhead layer's pieces share (overhead round): the roof layer (entity-roof.ts) and the awnings
 * (entity-props-roof.ts). Requires PROP_PRELUDE (LIGHTING) before it.
 *
 *  - rainBeads(): water beading on a surface that has been rained on — a sparse scatter of drops, each at least
 *    about a pixel, as many as the surface is wet.
 *  - lightBelow(): the lamps' light on the underside of something at p: canvas lets it through (an awning
 *    glows over a lantern at night).
 */
export const OVERHEAD_GLSL = /* glsl */ `
/** Rain beads on a wet surface at p (0..1, anti-aliased by px): ~30 % of 9 cm cells hold one when soaked. */
float rainBeads(vec2 p, float px, float wet) {
  vec2 bc = p / 0.09;
  ivec2 cell = ivec2(floor(bc));
  vec2 h = hash2(cell + ivec2(17, 29));
  float r = length(fract(bc) - (0.25 + 0.5 * h)) * 0.09;
  float size = max(0.013, px * 0.8);
  return (1.0 - smoothstep(size - px * 0.5, size + px * 0.5, r)) * step(hash1(cell + ivec2(5, 91)), 0.3 * wet);
}

/** The lamps' light reaching the underside of something at p (diffuse, facing down). */
vec3 lightBelow(vec3 p) {
  vec3 diff = vec3(0.0);
  vec3 spec = vec3(0.0);
  if (LIGHT_COUNT > 0) pointLights(p, vec3(0.0, 0.0, -1.0), 8.0, diff, spec);
  return diff;
}
`;
