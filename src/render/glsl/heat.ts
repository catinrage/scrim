/**
 * The heat map's pass (render/heat.ts; thermal goggles): a stamp per hot thing (FrameView.heat, client/thermal-heat.ts),
 * one instance each — either a 2D ambient stamp (fires, blasts, footprints, smoke, frost) written additively into R, or
 * a true 3D tapered capsule (a soldier's articulated limbs, torso, head, cold weapon, hot barrel, fallen corpse, vehicle
 * engine/hull) intersected analytically along the camera ray, depth-tested against both the blitted scene depth (walls,
 * crates, roofs) and other body parts, and written into G (signed thermal delta), B (crisp outer AA coverage) and A
 * (cylindrical normal/thickness factor). Built only once the thermal view is first used.
 */
import { HEADER } from "./common";

export const HEAT_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
/** Capsule start endpoint (world x, y, z, radius). */
layout(location = 1) in vec4 aEndA;
/** Capsule end endpoint (world x, y, z, radius). */
layout(location = 2) in vec4 aEndB;
/** (heat, body 0/1, 0, 0). */
layout(location = 3) in vec4 aVal;
out vec2 vFloor;
flat out vec4 vEndA;
flat out vec4 vEndB;
flat out vec4 vVal;
void main() {
  float ka = CAM_H / max(CAM_H - aEndA.z, 0.5);
  float kb = CAM_H / max(CAM_H - aEndB.z, 0.5);
  vec2 pa = uCam.xy + (aEndA.xy - uCam.xy) * ka;
  vec2 pb = uCam.xy + (aEndB.xy - uCam.xy) * kb;
  vec2 d = pb - pa;
  float len = length(d);
  vec2 t = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x);
  float rMax = max(aEndA.w * ka, aEndB.w * kb);
  // Pad 3D body capsules slightly for perspective tilt and 1px outer anti-aliasing.
  float pad = rMax * mix(1.02, 1.25, aVal.y) + 0.04;
  vec2 p = (pa + pb) * 0.5 + t * aCorner.x * (len * 0.5 + pad) + n * aCorner.y * pad;
  vFloor = p;
  vEndA = aEndA;
  vEndB = aEndB;
  vVal = aVal;
  gl_Position = projectWorld(p, 0.0);
}
`;

export const HEAT_FS = /* glsl */ `${HEADER}
in vec2 vFloor;
flat in vec4 vEndA;
flat in vec4 vEndB;
flat in vec4 vVal;
out vec4 outColor;

/** Cheap 3D value noise (0..1) for subtle realistic FLIR fabric/tissue mottling. */
float heatNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = dot(i, vec3(1.0, 57.0, 113.0));
  return mix(
    mix(
      mix(fract(sin(n) * 43758.5), fract(sin(n + 1.0) * 43758.5), f.x),
      mix(fract(sin(n + 57.0) * 43758.5), fract(sin(n + 58.0) * 43758.5), f.x),
      f.y
    ),
    mix(
      mix(fract(sin(n + 113.0) * 43758.5), fract(sin(n + 114.0) * 43758.5), f.x),
      mix(fract(sin(n + 170.0) * 43758.5), fract(sin(n + 171.0) * 43758.5), f.x),
      f.y
    ),
    f.z
  );
}

void main() {
  vec3 rO = vec3(vFloor, 0.0);
  vec3 rD = vec3((uCam.xy - vFloor) / CAM_H, 1.0);
  if (vVal.y < 0.5) {
    // Ambient / world heat stamp (fires, blasts, footprints, exhaust, smoke haze, frost): evaluated at its height z.
    float z = vEndA.z;
    vec2 p = rO.xy + rD.xy * z;
    vec2 a = vEndA.xy;
    vec2 ab = vEndB.xy - a;
    float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    float d = length(p - a - ab * h);
    float r = mix(vEndA.w, vEndB.w, h);
    if (d >= r) discard;
    float heat = vVal.x * (1.0 - smoothstep(r * 0.2, r, d));
    outColor = vec4(heat, 0.0, 0.0, 1.0);
    gl_FragDepth = 0.0;
    return;
  }

  // 3D articulated body / weapon / vehicle stamp: analytic camera-ray intersection with a tapered 3D capsule.
  vec3 A = vEndA.xyz;
  vec3 B = vEndB.xyz;
  vec3 U = B - A;
  float c = max(dot(U, U), 1e-8);
  vec3 W = rO - A;
  float a = dot(rD, rD);
  float b = dot(rD, U);
  float den = a * c - b * b;
  float s = den > 1e-9 ? clamp((a * dot(U, W) - b * dot(rD, W)) / den, 0.0, 1.0) : 0.5;
  float t = dot(A + U * s - rO, rD) / a;
  s = clamp(dot(rO + rD * t - A, U) / c, 0.0, 1.0);
  vec3 S = A + U * s;
  t = dot(S - rO, rD) / a;
  float dist = length(rO + rD * t - S);
  float r = mix(vEndA.w, vEndB.w, s);
  float px = max(length(fwidth(vFloor)), 0.004);
  if (dist >= r + px) discard;
  // Interior (dist <= r) stays solid cov = 1.0 so overlapping limbs join seamlessly;
  // outer 1px feather (r < dist < r + px) anti-aliases cleanly against the floor without cutting over other limbs.
  bool core = dist <= r;
  float cov = core ? 1.0 : clamp(1.0 - (dist - r) / px, 0.0, 1.0);
  float k = sqrt(max(1.0 - (dist * dist) / max(r * r, 1e-8), 0.0));
  float la = sqrt(a);
  float sinT = (s <= 0.0 || s >= 1.0) ? 1.0 : length(cross(rD / la, U / sqrt(c)));
  float hz = t + (k * r) / (max(sinT, 0.3) * la);
  vec3 H = rO + rD * hz;

  // Directional FLIR emissivity: warmest toward sensor (k -> 1), rich natural roll-off through orange/violet at
  // curved limb edges, plus subtle 3D organic heat mottling across flesh and fabric.
  float mottle = 0.93 + 0.14 * heatNoise(H * 8.0);
  float profile = mix(0.42, 1.0, pow(k, 0.56)) * mottle;
  float heat = vVal.x >= 0.0 ? vVal.x * profile : vVal.x * mix(0.75, 1.0, pow(k, 0.4));

  // Depth-test against blitted scene depth (walls, cover, roofs) + inter-limb 3D occlusion.
  // +0.16 m bias clears the body's own rendered surface while staying cleanly behind taller cover and roofs.
  gl_FragDepth = core ? depthOf(hz + 0.16) : depthOf(0.02);
  outColor = vec4(0.0, heat, cov, k);
}
`;
