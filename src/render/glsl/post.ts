/**
 * Post-processing (ported from Sonic Sense): dual-filter bloom, the
 * quarter-resolution shock distortion (now driven by explosion rings and heat
 * haze instead of sound fields) and the composite: ACES, chromatic aberration,
 * vignette, grain, flash and fade, plus the new layers — flashbang whiteout
 * with an afterimage, damage vignette with direction, low-HP desaturation and
 * the sniper scope mask.
 */
import { HEADER, NOISE } from "./common";

/** Dual-filter downsample with optional soft-knee bright pass. */
export const BLOOM_DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
uniform int uPrefilter;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.125;
  if (uPrefilter == 1) {
    c = min(c, vec3(40.0));
    float br = max(c.r, max(c.g, c.b));
    float knee = uThreshold * 0.7;
    float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    c *= max(soft, br - uThreshold) / max(br, 1e-4);
  }
  outColor = vec4(c, 1.0);
}
`;

export const BLOOM_UP_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uWeight;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 o = uTexel;
  vec3 c = texture(uSrc, vUv + vec2(-2.0, 0.0) * o).rgb;
  c += texture(uSrc, vUv + vec2(2.0, 0.0) * o).rgb;
  c += texture(uSrc, vUv + vec2(0.0, -2.0) * o).rgb;
  c += texture(uSrc, vUv + vec2(0.0, 2.0) * o).rgb;
  c += texture(uSrc, vUv + vec2(-1.0, -1.0) * o).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(1.0, -1.0) * o).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(-1.0, 1.0) * o).rgb * 2.0;
  c += texture(uSrc, vUv + vec2(1.0, 1.0) * o).rgb * 2.0;
  outColor = vec4(c / 12.0 * uWeight, 1.0);
}
`;

export const COMPOSITE_FS = /* glsl */ `${HEADER}
${NOISE}
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uShock;
uniform sampler2D uAfterimage;
uniform vec4 uPost;   // exposure, bloom, chromatic aberration, grain
uniform vec4 uPost2;  // vignette, fade, low hp, damage
uniform vec4 uPost3;  // flash rgb, flash amount
uniform vec4 uPost4;  // whiteout, afterimage, damage direction (world angle, y down), scope
uniform vec4 uPost5;  // scope radius (fraction of height), scope centre (screen 0..1, y down), scope blur 0..1
uniform vec4 uPost6;  // line of fire: the shooter (screen 0..1, y down), the lane's half width (fraction of height), 0
uniform vec2 uRes;
in vec2 vUv;
out vec4 outColor;

vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

/** Widest blur through a moving scope (fraction of the screen height). */
#define SCOPE_BLUR 0.014
#define SCOPE_BLUR_TAPS 16

/** The scene through a moving scope: a disc of taps on a golden-angle spiral, turned per pixel so it shows no pattern. */
vec3 scopeBlur(vec2 uv, float amount) {
  vec2 scale = vec2(uRes.y / uRes.x, 1.0) * amount * SCOPE_BLUR;
  float turn = hash1(ivec2(gl_FragCoord.xy)) * TAU;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < SCOPE_BLUR_TAPS; i++) {
    float fi = float(i) + 0.5;
    float a = fi * 2.39996323 + turn;
    // Explicit LOD: no gradients inside the loop (drivers translating to D3D stall on those).
    sum += textureLod(uScene, uv + vec2(cos(a), sin(a)) * sqrt(fi / float(SCOPE_BLUR_TAPS)) * scale, 0.0).rgb;
  }
  return sum / float(SCOPE_BLUR_TAPS);
}

void main() {
  vec2 uv = vUv;
  vec2 shock = texture(uShock, uv).rg;
  uv += shock;
  vec2 dc = uv - 0.5;
  float r2 = dot(dc, dc);
  vec2 caOff = dc * uPost.z * (0.25 + r2 * 2.5) + shock * 0.12;
  vec3 col;
  float blur = uPost4.w * uPost5.w;
  if (blur > 0.002) {
    col = scopeBlur(uv, blur);
  } else {
    col.r = texture(uScene, uv - caOff).r;
    col.g = texture(uScene, uv).g;
    col.b = texture(uScene, uv + caOff).b;
  }
  col += texture(uBloom, uv).rgb * uPost.y;
  // Flashbang afterimage: the frozen frame of the bang, fading out.
  col = mix(col, texture(uAfterimage, vUv).rgb * 1.4, uPost4.y);
  col *= uPost.x;
  col += uPost3.rgb * uPost3.a;
  col = aces(col);

  vec2 vv = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float edge = smoothstep(0.45, 1.2, length(vv));

  // Low HP: the world drains of colour.
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(luma) * vec3(1.05, 0.95, 0.95), uPost2.z * 0.75);

  // Damage: a red arc on the side each recent blow came from (uArcs), over a faint general edge pulse.
  float ang = atan(-vv.y, vv.x);
  float dmg = uPost2.w * edge * 0.3;
  for (int i = 0; i < MAX_ARCS; i++) {
    vec4 arc = uArcs[i];
    if (arc.y <= 0.0) continue;
    float side = 0.5 + 0.5 * cos(ang - arc.x);
    float band = smoothstep(0.3, 1.05, length(vv)) * (0.75 + 0.25 * smoothstep(0.9, 1.3, length(vv)));
    dmg += arc.y * band * pow(side, 6.0) * 1.1;
  }
  dmg = clamp(dmg, 0.0, 1.0);
  col = mix(col, col * vec3(1.0, 0.35, 0.35), dmg * 0.75);
  col += vec3(0.32, 0.01, 0.02) * dmg;

  // Lightning (weather round): the sky toward the strike glows on that edge of the screen as it flashes.
  if (uWeather3.z > 0.0) {
    float toward = 0.5 + 0.5 * cos(ang - atan(uWeather4.y, uWeather4.x));
    float rim = smoothstep(0.3, 1.25, length(vv));
    col += vec3(0.62, 0.7, 0.9) * min(uWeather3.z, 1.5) * pow(toward, 3.0) * rim * 0.22;
  }

  // Low HP also closes in a little: the edges darken.
  col *= 1.0 - edge * uPost2.z * 0.35;
  col *= 1.0 - smoothstep(0.3, 1.15, length(vv)) * uPost2.x;

  // Sniper scope: black outside a circle round the aim; inside, a darkening lens rim, a faint
  // cool tint, a thin cross with a gap at the centre and stadia ticks.
  if (uPost4.w > 0.0) {
    vec2 sc = (vUv - vec2(uPost5.y, 1.0 - uPost5.z)) * vec2(uRes.x / uRes.y, 1.0);
    float R = max(uPost5.x, 1e-3);
    float sr = length(sc) / R;
    float mask = smoothstep(1.0, 0.99, sr);
    float lens = 1.0 - smoothstep(0.62, 1.0, sr) * 0.55;
    vec3 inside = col * lens * vec3(0.96, 1.0, 1.03);
    float px = 1.0 / uRes.y;
    float line = 1.0 - smoothstep(px * 0.6, px * 1.6, min(abs(sc.x), abs(sc.y)));
    float gap = smoothstep(R * 0.035, R * 0.05, length(sc));
    float thick = 1.0 - smoothstep(px * 1.5, px * 3.0, min(abs(sc.x), abs(sc.y)));
    float outer = smoothstep(0.55, 0.6, sr);
    float cross = max(line * gap, thick * outer) * step(sr, 1.0);
    vec2 tick = abs(sc) / R;
    float ticks = (step(abs(fract(tick.x * 10.0 + 0.5) - 0.5), 0.04) * step(tick.y * R, px * 4.0) + step(abs(fract(tick.y * 10.0 + 0.5) - 0.5), 0.04) * step(tick.x * R, px * 4.0)) * step(sr, 0.55) * gap;
    inside = mix(inside, vec3(0.015), clamp(cross + ticks, 0.0, 1.0) * 0.9);
    // The line of fire from the shooter to the circle: a dim, cool lane through the black, so a body
    // in the way reads before the shot hits it (client/post.ts scopeShows is the same shape).
    float lane = 0.0;
    if (uPost6.z > 0.0) {
      vec2 ab = (vec2(uPost6.x, 1.0 - uPost6.y) - vec2(uPost5.y, 1.0 - uPost5.z)) * vec2(uRes.x / uRes.y, 1.0);
      float t = clamp(dot(sc, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      float d = length(sc - ab * t);
      lane = 1.0 - smoothstep(uPost6.z * 0.75, uPost6.z, d);
    }
    vec3 outside = col * vec3(0.42, 0.45, 0.5) * lane;
    col = mix(col, mix(outside, inside, mask), uPost4.w);
  }

  // Flashbang whiteout.
  col = mix(col, vec3(1.0), clamp(uPost4.x, 0.0, 1.0));

  float g = hash1(ivec2(gl_FragCoord.xy) + ivec2(int(TIME * 60.0) * 131, int(TIME * 60.0) * 71)) - 0.5;
  col += g * uPost.w * (0.3 + 0.7 * smoothstep(0.0, 0.1, luma));
  col = mix(col, vec3(0.0), uPost2.y);
  outColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)), 1.0);
}
`;

/**
 * Screen-space displacement from explosion shockwaves (rings) and heat haze
 * (blobs, plus the global noon shimmer), rendered at quarter resolution.
 * Output: rg = uv offset.
 */
export const SHOCK_FS = /* glsl */ `${HEADER}
${NOISE}
in vec2 vNdc;
out vec4 outColor;
void main() {
  vec2 p = floorAtNdc(vNdc);
  vec2 off = vec2(0.0);
  int n = min(SHOCK_COUNT, MAX_SHOCKS);
  for (int i = 0; i < n; i++) {
    vec4 A = uShockA[i];
    vec4 B = uShockB[i];
    vec2 dp = p - A.xy;
    float d = length(dp);
    if (B.y < 0.5) {
      float x = d - A.z;
      float w = max(B.x, 1e-3);
      if (abs(x) > w * 3.0) continue;
      off += dp / max(d, 1e-3) * x * exp(-x * x / (w * w)) * A.w;
    } else {
      float k = 1.0 - smoothstep(0.0, A.z, d);
      if (k <= 0.0) continue;
      vec2 q = p * 3.0 + vec2(0.0, -TIME * 2.2);
      off += vec2(gnoise(q), gnoise(q + 17.0)) * k * A.w * 0.05;
    }
  }
  if (uEnv.w > 0.0) {
    vec2 q = p * 1.7 + vec2(TIME * 0.4, -TIME * 1.1);
    off += vec2(gnoise(q), gnoise(q + 9.0)) * uEnv.w * 0.012;
  }
  // World metres → uv (screen y runs opposite to world y).
  outColor = vec4(off.x / (2.0 * uCam.z), -off.y / (2.0 * uCam.w), 0.0, 1.0);
}
`;
