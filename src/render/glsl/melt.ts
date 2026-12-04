/**
 * The melt map's passes (render/melt.ts; the model in render/melt-layout.ts):
 *  - MELT_VS / MELT_FS: a heat stamp, one instance each — a disc, or a strip
 *    along a segment (a beam), `r` m either side — drawn into the map with a
 *    MAX blend: `clock + melt`, less towards its edge, easing over at least
 *    MELT_SOFT (melt-layout.ts stampValue is the CPU twin); its reach wanders
 *    with a world-space noise, the same every frame, so a patch has a ragged
 *    edge and a strip stamped tick after tick keeps one organic edge;
 *  - MELT_SHIFT_FS: a rebase, every texel lowered by the same amount as the
 *    clock (an additive full-screen pass).
 * A frost stamp and a water stamp (appended: an ice pool's, a pool of water's;
 * melt-layout.ts) are the same stamp into the map's second channel, against
 * the frost's own clock: frost above zero, water below.
 */
import { MELT_EMPTY, MELT_RES, MELT_SOFT } from "../melt-layout";
import { NOISE } from "./common";

/** How far a stamp's reach wanders (a share of r): broad bays and a finer fringe (gradient noise: no lattice rhythm). */
const RAG = { broad: 0.34, fine: 0.1 } as const;

export const MELT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
/** The segment's ends (a disc: both the same), world metres. */
layout(location = 1) in vec4 aSeg;
/** Its half width r (m), how bare it leaves the snow (melt) — or how iced over, or how deep in water —, its kind (0 heat, 1 frost, 2 water), 0. */
layout(location = 2) in vec4 aVal;
/** The map's size (m): the map's texture covers it exactly. */
uniform vec2 uMapSize;
/** World metres per texel (1 / effective res): keeps pad/softness accurate when scaled down on big worlds. */
uniform float uTexel;
out vec2 vP;
flat out vec4 vSeg;
flat out vec3 vVal;
void main() {
  vec2 a = aSeg.xy;
  vec2 b = aSeg.zw;
  vec2 d = b - a;
  float len = length(d);
  vec2 t = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x);
  // Room for its ragged reach and a texel and a half more, so its soft edge is never cut.
  float r = aVal.x * ${(1.03 + (RAG.broad + RAG.fine) * 0.65).toFixed(3)} + 1.5 * max(uTexel, ${(1 / MELT_RES).toFixed(4)});
  vec2 p = (a + b) * 0.5 + t * aCorner.x * (len * 0.5 + r) + n * aCorner.y * r;
  vP = p;
  vSeg = aSeg;
  vVal = aVal.xyz;
  gl_Position = vec4(p / uMapSize * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const MELT_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
#define LOOP_ZERO 0
${NOISE}
in vec2 vP;
flat in vec4 vSeg;
flat in vec3 vVal;
/** The clocks as the map stores them: the melt's regrowth clock (less its rebased part), the frost's. */
uniform vec2 uClock;
/** World metres per texel (1 / effective res). */
uniform float uTexel;
out vec4 outColor;
void main() {
  vec2 a = vSeg.xy;
  vec2 ab = vSeg.zw - a;
  float h = clamp(dot(vP - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  float d = length(vP - a - ab * h);
  // Its reach wanders with the ground under it: never a clean circle or a ruled line.
  float rag = gnoise(rot2(0.61) * vP * 1.5) * ${(RAG.broad / 2).toFixed(3)} + gnoise(rot2(-1.13) * vP * 4.1 + 13.1) * ${(RAG.fine / 2).toFixed(3)};
  float r = vVal.x * (1.0 + rag);
  if (d >= r) discard;
  // All of it within 55 % of r, easing to nothing at r over at least MELT_SOFT (melt-layout.ts stampValue).
  float soft = min(r, max(r * 0.45, max(uTexel * 2.5, ${MELT_SOFT.toFixed(4)})));
  float t = clamp((d - (r - soft)) / soft, 0.0, 1.0);
  float v = vVal.y * (1.0 - t * t * (3.0 - 2.0 * t));
  // A heat stamp into the first channel, frost into the second above zero — both under the max blend, which leaves the
  // other channel as it was —; water into the second below zero, under a min blend (render/melt.ts draws it apart).
  if (vVal.z > 1.5) outColor = vec4(${(-MELT_EMPTY).toFixed(1)}, -(uClock.y + v), 0.0, 1.0);
  else if (vVal.z > 0.5) outColor = vec4(${MELT_EMPTY.toFixed(1)}, uClock.y + v, 0.0, 1.0);
  else outColor = vec4(uClock.x + v, ${MELT_EMPTY.toFixed(1)}, 0.0, 1.0);
}
`;

export const MELT_SHIFT_FS = /* glsl */ `#version 300 es
precision highp float;
/** What every texel of the melt's channel is lowered by (negative), added. */
uniform float uShift;
out vec4 outColor;
void main() {
  outColor = vec4(uShift, 0.0, 0.0, 1.0);
}
`;
