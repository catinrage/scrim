/**
 * The body scratch's GLSL (render/body-scratch.ts): a body drawn in passes (the soldier: entity-soldier.ts
 * SOLDIER_PASS_STARTS; a model: entity-model.ts) hands its layered surface from one pass to the next through four
 * RGBA32F layers — the albedo and specular, the normal and gloss, the emission and coverage, the height, the
 * silhouette edge's coverage and which body it is (BODY_KIND) — so every pass continues exactly where the one before
 * stopped, and the bodies' lighting pass (body-light.ts) lights it. Requires SOLDIER_PRELUDE.
 */

/** Which body a scratch holds (a pass defines its own as BODY_KIND): the lighting pass lights each as it would. */
export const BODY_KIND = { soldier: 1, model: 2 } as const;

const KINDS = /* glsl */ `
#ifndef BODY_SOLDIER
#define BODY_SOLDIER ${BODY_KIND.soldier}
#define BODY_MODEL ${BODY_KIND.model}
#endif
`;

/** A pass that hands its surface on (BODY_KIND defined: its body): its surface to the scratch (outColor is layer 0). */
export const BODY_SCRATCH_OUT = /* glsl */ `${KINDS}
layout(location = 1) out vec4 oSurf1;
layout(location = 2) out vec4 oSurf2;
layout(location = 3) out vec4 oSurf3;
/** The layered surface so far, the silhouette edge's coverage and the body's kind, to the body scratch. */
void surfOut(Surf s) {
  outColor = vec4(s.alb, s.spec);
  oSurf1 = vec4(s.n, s.gloss);
  oSurf2 = vec4(s.emi, s.a);
  oSurf3 = vec4(s.h, gEdge, float(BODY_KIND), 0.0);
}
`;

/** A pass after the first: the surface the one before left. */
export const BODY_SCRATCH_IN = /* glsl */ `${KINDS}
/** The body scratch the pass before wrote: four layers, RGBA32F (render/body-scratch.ts). */
uniform highp sampler2DArray uBodyScratch;
/** This draw's pixel where the scratch starts: the last pass draws into the target, the others into the scratch. */
uniform vec2 uScratchOrigin;
/** Which body the scratch holds (BODY_SOLDIER, BODY_MODEL), read by surfIn. */
int gBodyKind = 0;

/** The layered surface the pass before left here (and the silhouette edge's coverage, into gEdge; its kind). */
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
  gBodyKind = int(d.z + 0.5);
  return s;
}
`;
