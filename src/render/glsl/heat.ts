/**
 * The heat map's pass (render/heat.ts; thermal goggles): a stamp per hot thing (FrameView.heat, client/thermal-heat.ts),
 * one instance each — a disc, or a capsule along a segment, `r` m round it — seen from the frame's camera at its own
 * height (as the scene draws what stands there), added into a small screen target: red the heat that shows on
 * everything, green the heat that shows on what is drawn there (a body, a gun, a hull: the composite reads the scene's
 * coverage). A small program of its own, built only once the thermal view is first used.
 */
import { HEADER } from "./common";

export const HEAT_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
/** The capsule's ends (a disc: both the same), world metres. */
layout(location = 1) in vec4 aSeg;
/** Its radius (m), its heat, the height it is seen at (m), 1 for a body's heat (0: on everything). */
layout(location = 2) in vec4 aVal;
out vec2 vP;
flat out vec4 vSeg;
flat out vec4 vVal;
void main() {
  vec2 a = aSeg.xy;
  vec2 b = aSeg.zw;
  vec2 d = b - a;
  float len = length(d);
  vec2 t = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x);
  vec2 p = (a + b) * 0.5 + t * aCorner.x * (len * 0.5 + aVal.x) + n * aCorner.y * aVal.x;
  vP = p;
  vSeg = aSeg;
  vVal = aVal;
  gl_Position = projectWorld(p, aVal.z);
}
`;

export const HEAT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vP;
flat in vec4 vSeg;
flat in vec4 vVal;
out vec4 outColor;
void main() {
  vec2 a = vSeg.xy;
  vec2 ab = vSeg.zw - a;
  float h = clamp(dot(vP - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  float d = length(vP - a - ab * h);
  float r = vVal.x;
  if (d >= r) discard;
  // A body is evenly warm, easing off at its edge; the rest glow from a hot core.
  float heat = vVal.y * (1.0 - smoothstep(r * mix(0.2, 0.55, vVal.w), r, d));
  outColor = vec4(heat * (1.0 - vVal.w), heat * vVal.w, 0.0, 1.0);
}
`;
