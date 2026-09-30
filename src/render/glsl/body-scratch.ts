/**
 * The body scratch's GLSL (render/body-scratch.ts): a body drawn in passes (the soldier: entity-soldier.ts
 * SOLDIER_PASS_STARTS) hands its layered surface from one pass to the next through four RGBA32F layers — the
 * albedo and specular, the normal and gloss, the emission and coverage, the height and the silhouette edge's
 * coverage — so every pass continues exactly where the one before stopped. Requires SOLDIER_PRELUDE.
 */

/** A pass that is not the last: its surface to the scratch (outColor is layer 0). */
export const BODY_SCRATCH_OUT = /* glsl */ `
layout(location = 1) out vec4 oSurf1;
layout(location = 2) out vec4 oSurf2;
layout(location = 3) out vec4 oSurf3;
/** The layered surface so far, and the silhouette edge's coverage, to the body scratch. */
void surfOut(Surf s) {
  outColor = vec4(s.alb, s.spec);
  oSurf1 = vec4(s.n, s.gloss);
  oSurf2 = vec4(s.emi, s.a);
  oSurf3 = vec4(s.h, gEdge, 0.0, 0.0);
}
`;

/** A pass after the first: the surface the one before left. */
export const BODY_SCRATCH_IN = /* glsl */ `
/** The body scratch the pass before wrote: four layers, RGBA32F (render/body-scratch.ts). */
uniform highp sampler2DArray uBodyScratch;
/** This draw's pixel where the scratch starts: the last pass draws into the target, the others into the scratch. */
uniform vec2 uScratchOrigin;

/** The layered surface the pass before left here (and the silhouette edge's coverage, into gEdge). */
Surf surfIn() {
  ivec2 t = ivec2(gl_FragCoord.xy - uScratchOrigin);
  vec4 a = texelFetch(uBodyScratch, ivec3(t, 0), 0);
  vec4 b = texelFetch(uBodyScratch, ivec3(t, 1), 0);
  vec4 c = texelFetch(uBodyScratch, ivec3(t, 2), 0);
  vec4 d = texelFetch(uBodyScratch, ivec3(t, 3), 0);
  Surf s;
  s.alb = a.rgb;
  s.spec = a.a;
  s.n = b.xyz;
  s.gloss = b.w;
  s.emi = c.rgb;
  s.a = c.a;
  s.h = d.x;
  gEdge = d.y;
  return s;
}
`;
