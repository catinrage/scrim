/**
 * Instanced particles, 12 floats each (see ParticleBatch):
 *   aPos = x, y, z, size · aColor = rgb, alpha · aVel = vx, vy, stretch, kind
 *
 * Two kinds of batch:
 *  - glow (additive, unlit): sparks, tracers, muzzle flashes, embers.
 *      kind 0 soft glow · 1 hard-cored spark · 2 thin ring · 3 streak (tracer)
 *  - lit (premultiplied alpha, lit by LIGHTING): smoke, dust, blood mist, debris.
 *      kind 0 soft puff · 1 dust mote · 2 hard chunk · 3 droplet
 * Velocity-stretched quads let tracers and sparks streak.
 */
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHTING } from "./lighting";

const PARTICLE_VS_BODY = /* glsl */ `
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPos;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec4 aVel;
out vec2 vLocal;
out vec4 vColor;
out vec3 vWorld;
flat out int vKind;
void main() {
  vec2 vel = aVel.xy;
  float speed = length(vel);
  vec2 dir = speed > 1e-4 ? vel / speed : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float stretch = 1.0 + speed * aVel.z;
  vec2 w = aPos.xy + (dir * aCorner.x * stretch + perp * aCorner.y) * aPos.w;
  vLocal = aCorner;
  vColor = aColor;
  vWorld = vec3(w, aPos.z);
  vKind = int(aVel.w + 0.5);
  gl_Position = projectWorld(w, aPos.z);
}
`;

export const PARTICLE_VS = /* glsl */ `${HEADER}
${PARTICLE_VS_BODY}`;

export const PARTICLE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vColor;
in vec3 vWorld;
flat in int vKind;
out vec4 outColor;
void main() {
  float r = length(vLocal);
  float a;
  if (vKind == 1) {
    a = exp(-r * r * 9.0) + exp(-r * r * 2.5) * 0.25;
  } else if (vKind == 2) {
    a = exp(-pow((r - 0.8) / 0.08, 2.0));
  } else if (vKind == 3) {
    // Streak: bright core along the length, thin across.
    a = exp(-vLocal.y * vLocal.y * 14.0) * (1.0 - smoothstep(0.6, 1.0, abs(vLocal.x)));
  } else {
    a = exp(-r * r * 4.0);
  }
  a *= 1.0 - smoothstep(0.9, 1.0, r);
  outColor = vec4(vColor.rgb * a * vColor.a, 0.0);
}
`;

export const LIT_PARTICLE_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
in vec2 vLocal;
in vec4 vColor;
in vec3 vWorld;
flat in int vKind;
out vec4 outColor;
void main() {
  float r = length(vLocal);
  float a;
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (vKind == 2) {
    a = 1.0 - smoothstep(0.7, 0.85, r);
    n = normalize(vec3(vLocal * 0.8, 1.0));
  } else if (vKind == 3) {
    a = 1.0 - smoothstep(0.5, 0.9, r);
    n = normalize(vec3(vLocal * 0.6, 1.0));
  } else if (vKind == 1) {
    a = exp(-r * r * 5.0);
  } else {
    // Puff: soft, with a little noise so clouds do not look like discs.
    a = exp(-r * r * 2.6) * (0.75 + 0.25 * vnoise(vLocal * 2.5 + vWorld.xy * 1.7));
  }
  a *= (1.0 - smoothstep(0.92, 1.0, r)) * vColor.a;
  if (a < 0.003) discard;
  vec3 col = shade(vWorld, n, vColor.rgb, 0.0, 8.0, 1.0);
  col = applyFog(col, vWorld.xy);
  outColor = vec4(col * a, a);
}
`;
