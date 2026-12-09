/**
 * Post-processing (ported from Sonic Sense): dual-filter bloom, the
 * quarter-resolution shock distortion (now driven by explosion rings and heat
 * haze instead of sound fields) and the composite: ACES, chromatic aberration,
 * vignette, grain, flash and fade, plus the new layers — flashbang whiteout
 * with an afterimage, damage vignette with direction, low-HP desaturation and
 * the sniper scope mask.
 */
import { HEADER, NOISE } from "./common";

/**
 * Looking through binoculars (PostParams.scopeShape 1): each eyepiece's circle stands this far either side of the aim,
 * as a share of its radius — the two overlap round the aim. client/post.ts `scopeShows` lets the same shape through.
 */
export const BINOCULAR_SPREAD = 0.62;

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
uniform vec4 uPost6;  // line of fire: the shooter (screen 0..1, y down), the lane's half width (fraction of height); the mask's shape (0 a rifle scope, 1 binoculars)
uniform vec4 uPost7;  // Phase 6 / P7d: night vision, gas mask, burning, gassed (0..1 each)
uniform vec4 uPost8;  // P7d: a wound's pulse (0..1), night vision's warm-up flare; its extra gain (the moonlight); the whiteout as a darkening (0..1: the player's weaker flashes)
uniform vec4 uPost9;  // Phase 7: a drone's feed — its look (0..1), its static, its night gain, a cut's flash of snow
uniform vec4 uPost10; // thermal goggles: the thermal view (0..1), its calibration's flash; the frame held behind a menu (0..1), the bloom chain's share of it
uniform vec4 uZone;   // Battle Royale safe zone: xy centre (m), z radius (m), w active (0/1)
uniform sampler2D uHeat;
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

/** Binoculars: each eyepiece's circle this far (× its radius) either side of the aim (BINOCULAR_SPREAD). */
#define BINO_SPREAD ${BINOCULAR_SPREAD.toFixed(2)}
/** Widest blur through a moving scope (fraction of the screen height). */
#define SCOPE_BLUR 0.014
#define SCOPE_BLUR_TAPS 16

/** Night vision's gain: how much the tube amplifies the light (a dark night street reads, a lamp saturates). */
#define NV_GAIN 7.0
/**
 * Its extra gain on a darker night (uPost8.z, the moonlight: client/systems/sky.ts) works like the tube's automatic
 * gain: whole on the dark, fading out above this amplified level, so a moonless street reads as under a full moon
 * while the lamps' pools do not swell into a white-out.
 */
#define NV_KNEE 0.35
/** Gas in the eyes: the blur at full (as a share of the scope's widest) and how far the tears warp the edges. */
#define GAS_BLUR 0.5
#define GAS_TEARS 0.012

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

/**
 * A drone's camera feed (Phase 7; docs/tracks/drone.md): a small sensor's picture sent over a radio — rows torn
 * sideways as the link breaks up (a band rolling down the screen, lines jumping), a video's colour split, the sensor's
 * noise (heavier in the dark and under gain), faint scanlines, a lens's vignette, and snow in bands, more as the
 * static rises, all of it at a cut. \`uv\` in, torn; the rest on the tone-mapped colour.
 */
float feedHash(float a, float b) { return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453); }

vec2 feedTear(vec2 uv) {
  float st = max(uPost9.y, uPost9.w);
  if (st < 0.02) return uv;
  float f = floor(TIME * 24.0);
  // A digital link breaking up: blocks of the picture gone coarse (the codec's macroblocks, stale for a frame) — more
  // of them as it weakens —, and here and there a band of rows slipped sideways.
  vec2 cell = floor(gl_FragCoord.xy / 16.0);
  if (feedHash(cell.x + cell.y * 131.0, f) > 1.0 - st * st * 0.5) {
    vec2 coarse = (floor(gl_FragCoord.xy / 8.0) * 8.0 + 4.0) / uRes;
    uv = coarse + (uv - vUv);
  }
  float band = floor(gl_FragCoord.y / 18.0);
  float slip = step(1.0 - st * 0.22, feedHash(band, f)) * (feedHash(band + 7.0, f) - 0.5) * 0.02 * st;
  return uv + vec2(slip, 0.0);
}

vec3 droneFeed(vec3 col, vec2 vv) {
  float feed = uPost9.x;
  float st = clamp(uPost9.y, 0.0, 1.0);
  ivec2 px = ivec2(gl_FragCoord.xy);
  int f = int(TIME * 30.0);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  // A small sensor's colour: a little flat and cool; at night, with its gain up, grey-green and grainy (a low-light
  // camera's picture, not the night's blue).
  float gain = clamp(uPost9.z, 0.0, 1.0);
  vec3 c = mix(col, vec3(luma), (0.16 + 0.55 * gain) * feed);
  c = mix(c, c * mix(vec3(0.95, 1.0, 1.04), vec3(0.92, 1.04, 0.94), gain), feed);
  c = (c - 0.5) * (1.0 + 0.08 * feed) + 0.5;
  // Its noise: grainy, heavier in the dark and with the gain up.
  float n = hash1(px + ivec2(f * 131, f * 71)) - 0.5;
  float dark = 1.0 - smoothstep(0.05, 0.45, luma);
  c += n * feed * (0.035 + (0.06 * dark + 0.05 * uPost9.z) * (1.0 - 0.75 * uPost10.x));
  // Scanlines, every other row, faint; a lens's vignette.
  c *= 1.0 - feed * 0.055 * step(0.5, fract(gl_FragCoord.y * 0.5));
  c *= 1.0 - feed * smoothstep(0.55, 1.25, length(vv)) * 0.35;
  // Snow: in bands, more of them and denser as the static rises; all of it at a cut.
  float band = floor(gl_FragCoord.y / 2.0);
  float bandOn = smoothstep(1.0 - st * 0.85, 1.0, feedHash(floor(band / 5.0), float(f)));
  float snow = hash1(px / 2 + ivec2(f * 57, f * 23));
  float amount = max(bandOn * (0.3 + 0.7 * st) * st, uPost9.w);
  c = mix(c, vec3(snow * 0.9 + 0.05), clamp(amount, 0.0, 1.0));
  // A faint rolling bar of brightness, as the signal beats.
  c += feed * st * 0.04 * smoothstep(0.1, 0.0, abs(fract(vUv.y + TIME * 0.23) - 0.5));
  return mix(col, c, max(feed, uPost9.w));
}

/** Night vision (Phase 6): the tube's picture of the HDR light \`hdr\` — amplified (the dark lifted, the bright
 * compressed), green phosphor, grain and scintillation heavier where it is dark, its round field. */
vec3 nightVision(vec3 hdr, vec2 vv) {
  float lum = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
  // The intensifier's response: the dark lifted, the bright compressed, contrast kept (shadows stay shadows).
  float x = lum * NV_GAIN;
  x *= pow(max(uPost8.z, 1.0), NV_KNEE / (NV_KNEE + x));
  float amp = pow(1.0 - exp(-x), 1.35);
  ivec2 px = ivec2(gl_FragCoord.xy);
  int f = int(TIME * 60.0);
  float n = hash1(px + ivec2(f * 97, f * 61)) - 0.5;
  float spark = step(0.9986, hash1(px / 2 + ivec2(f * 13, f * 29)));
  float v = clamp(amp + n * (0.04 + 0.12 * (1.0 - amp)) + spark * 0.6 * (1.0 - amp), 0.0, 1.0);
  vec3 phos = mix(vec3(0.004, 0.024, 0.01), vec3(0.3, 1.05, 0.38), v);
  phos = mix(phos, vec3(0.82, 1.0, 0.8), smoothstep(0.82, 1.0, v) * 0.7);
  // The tube's round field: the image falls off toward its rim, then the dark housing (not on a drone's feed: its
  // camera's night vision fills the frame).
  float r = length(vv * vec2(0.86, 1.0));
  phos *= mix(mix(0.22, 1.0, smoothstep(0.9, 0.45, r)), 1.0, clamp(uPost9.x, 0.0, 1.0));
  // The phosphor screen's faint honeycomb, only up close to the eye.
  phos *= 0.94 + 0.06 * step(0.35, fract((gl_FragCoord.x + mod(floor(gl_FragCoord.y * 0.5), 2.0)) * 0.5));
  return phos;
}

/**
 * Thermal (thermal goggles; a drone's thermal camera): heat, not light. The world is cold — its light read as passive
 * thermal contrast (walls, doorways, sunlit sand warmer than deep shade), compressed into cool dark blues and greys —;
 * the full-res heat map (render/heat.ts) supplies ambient world heat (R: fires, blasts, footprints, exhaust, frost)
 * and 3D articulated body/weapon/vehicle thermal signatures (G: signed thermal delta, B: exact outer-AA body coverage)
 * depth-tested against walls, cover, and roofs. An ironbow palette: indigo-black, steel-blue, violet, fiery orange,
 * golden-yellow, white-hot at the peak.
 */
#define THERMAL_GAIN 2.6
#define THERMAL_COLD 0.04
#define THERMAL_SPAN 0.26

vec3 thermalPalette(float t) {
  vec3 c = mix(vec3(0.01, 0.013, 0.03), vec3(0.17, 0.2, 0.29), smoothstep(0.0, 0.4, t));
  c = mix(c, vec3(0.5, 0.14, 0.46), smoothstep(0.36, 0.52, t));
  c = mix(c, vec3(0.96, 0.36, 0.07), smoothstep(0.5, 0.68, t));
  c = mix(c, vec3(1.0, 0.84, 0.3), smoothstep(0.66, 0.84, t));
  return mix(c, vec3(1.0, 0.99, 0.94), smoothstep(0.82, 1.05, t));
}

vec3 thermalView(vec2 uv, vec2 vv) {
  vec4 sc = texture(uScene, uv);
  float x = max(dot(sc.rgb, vec3(0.2126, 0.7152, 0.0722)) * uPost.x * THERMAL_GAIN, 0.0);
  float worldT = THERMAL_COLD + THERMAL_SPAN * pow(x / (1.0 + x), 0.55);
  float play = playBoxMaskUv(uv);
  vec4 h = texture(uHeat, uv);
  float bodyCov = clamp(h.b, 0.0, 1.0) * play;
  // Subtle microbolometer lens PSF (~1.25 px) softens synthetic edges into realistic FLIR optical radiation bleed
  // without smearing any halo blob onto the surrounding floor.
  vec2 pxOff = 1.25 / max(uRes, vec2(1.0));
  vec4 h1 = texture(uHeat, uv + vec2(pxOff.x, pxOff.y));
  vec4 h2 = texture(uHeat, uv + vec2(-pxOff.x, pxOff.y));
  vec4 h3 = texture(uHeat, uv + vec2(pxOff.x, -pxOff.y));
  vec4 h4 = texture(uHeat, uv + vec2(-pxOff.x, -pxOff.y));
  float psfHeat = 0.25 * (max(h1.g, 0.0) * h1.b + max(h2.g, 0.0) * h2.b + max(h3.g, 0.0) * h3.b + max(h4.g, 0.0) * h4.b) * play;
  // Positive body heat rises cleanly above ambient (so cooling corpses & warming engines blend into sunlit sand);
  // negative body heat cools below ambient (frozen targets and cold metal guns held across a warm chest).
  float bodyT = h.g >= 0.0 ? max(worldT, THERMAL_COLD + 0.04 + h.g) : max(0.0, worldT + h.g);
  float t = mix(worldT, bodyT, bodyCov) + psfHeat * (1.0 - bodyCov) * 0.28 + h.r * play + uPost3.a * 0.4;
  ivec2 px = ivec2(gl_FragCoord.xy);
  int f = int(TIME * 30.0);
  t += (hash1(px + ivec2(f * 97, f * 61)) - 0.5) * 0.028 + (hash1(ivec2(px.x, 7)) - 0.5) * 0.010;
  vec3 c = mix(thermalPalette(t), vec3(0.55, 0.58, 0.62), clamp(uPost10.y, 0.0, 1.0));
  return c * mix(1.0 - 0.55 * smoothstep(0.62, 1.25, length(vv * vec2(0.8, 1.0))), 1.0, clamp(uPost9.x, 0.0, 1.0));
}

/**
 * A frame held behind a menu (uPost10.z; render/bloom.ts heldChain): this much darker at full, and this much of its
 * colour gone — it steps back, the menu over it reads.
 */
#define HELD_DIM 0.5
#define HELD_GREY 0.28

/** Where the scene is this covered by what is drawn over the world (its alpha), the heat haze leaves it be. */
#define HAZE_KEEP_FROM 0.02
#define HAZE_KEEP_FULL 0.35

void main() {
  vec2 uv = vUv;
  vec4 shocks = texture(uShock, uv);
  vec2 shock = shocks.rg;
  uv += shock;
  // The heat haze (noon over the sand, a fire's, a blast's) shimmers the ground only. What lies or stands on it — all
  // that is drawn over the world, whose coverage is the scene's alpha (the world's own pass writes none) — stays
  // crisp where it is (a gun lying on the sand, a body, a grenade), and the ground beside it never borrows its pixels.
  vec2 haze = shocks.ba;
  if (dot(haze, haze) > 1e-12) {
    float over = max(textureLod(uScene, uv, 0.0).a, textureLod(uScene, uv + haze, 0.0).a);
    uv += haze * (1.0 - smoothstep(HAZE_KEEP_FROM, HAZE_KEEP_FULL, over));
  }
  // Gas in the eyes (P7d): tears warp the view toward its edges, rippling.
  if (uPost7.w > 0.001) {
    vec2 vc = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
    float wet = smoothstep(0.25, 0.85, length(vc)) * uPost7.w;
    uv += vec2(gnoise(vc * 5.0 + vec2(0.0, TIME * 0.7)), gnoise(vc * 5.0 + vec2(TIME * 0.5, 7.0))) * GAS_TEARS * wet;
  }
  // A drone's feed (Phase 7): its rows torn as the link breaks up.
  if (uPost9.x > 0.001 || uPost9.w > 0.001) uv = feedTear(uv);
  vec2 dc = uv - 0.5;
  float r2 = dot(dc, dc);
  vec2 caOff = dc * uPost.z * (0.25 + r2 * 2.5) + shock * 0.12;
  // ... and its video's colour split, sideways, wider as it breaks up.
  caOff += vec2(uPost9.x * (0.0011 + 0.004 * uPost9.y), 0.0);
  vec3 col;
  float blur = max(uPost4.w * uPost5.w, uPost7.w * GAS_BLUR);
  if (blur > 0.002) {
    col = scopeBlur(uv, blur);
  } else {
    col.r = texture(uScene, uv - caOff).r;
    col.g = texture(uScene, uv).g;
    col.b = texture(uScene, uv + caOff).b;
  }
  // Night vision: the bloom follows its lowered bright pass (the renderer's), so lights bloom hard through the tube.
  // Held behind a menu, the chain carries the whole frame out of focus, and that is shown in the sharp one's place.
  float held = uPost10.z;
  col = col * (1.0 - held) + texture(uBloom, uv).rgb * mix(uPost.y * (1.0 + uPost7.x * 1.5), uPost10.w, held);
  // Flashbang afterimage: the frozen frame of the bang, fading out.
  col = mix(col, texture(uAfterimage, vUv).rgb * mix(1.4, 0.7, uPost8.w), uPost4.y);
  col *= uPost.x * (1.0 - HELD_DIM * held);
  // A drone's camera lifts the night with its gain (Phase 7).
  col *= 1.0 + uPost9.x * uPost9.z;
  vec3 hdr = col;
  col += uPost3.rgb * uPost3.a;
  col = aces(col);

  vec2 vv = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float edge = smoothstep(0.45, 1.2, length(vv));

  // Night vision (Phase 6): the tube's picture; switching on, a bright green flare as it warms up.
  if (uPost7.x > 0.001) {
    vec3 nv = nightVision(hdr + uPost3.rgb * uPost3.a, vv) + vec3(0.3, 0.8, 0.35) * uPost8.y;
    col = mix(col, nv, uPost7.x);
  }
  // Thermal (thermal goggles; a drone's thermal camera): heat, not light.
  if (uPost10.x > 0.001) col = mix(col, thermalView(uv, vv), uPost10.x);

  // Gas in the lungs (P7d): a sickly yellow-green cast, the colour draining toward it.
  if (uPost7.w > 0.001) {
    float g = uPost7.w;
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(l) * vec3(0.86, 1.02, 0.52) + vec3(0.012, 0.02, 0.0), g * 0.62);
    col *= 1.0 - edge * g * 0.3;
  }
  // On fire (P7d): a hot orange edge closing in, licking and flickering.
  if (uPost7.z > 0.001) {
    float lick = gnoise(vv * 3.2 + vec2(0.0, -TIME * 2.3)) * 0.16 + gnoise(vv * 7.0 + vec2(TIME, -TIME * 3.1)) * 0.06;
    float hot = smoothstep(0.3, 0.95, length(vv) + lick);
    float flick = 0.82 + 0.18 * sin(TIME * 23.0) * sin(TIME * 7.7);
    col = mix(col, col * vec3(1.25, 0.72, 0.4) + vec3(0.5, 0.15, 0.015), hot * uPost7.z * flick * 0.85);
  }
  // A wound (P7d): the edges throb red with the heart.
  if (uPost8.x > 0.001) {
    float throb = smoothstep(0.38, 1.05, length(vv)) * uPost8.x;
    col = mix(col, col * vec3(0.85, 0.2, 0.2) + vec3(0.12, 0.0, 0.0), throb * 0.6);
  }

  // Low HP: the world drains of colour.
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(luma) * vec3(1.05, 0.95, 0.95), uPost2.z * 0.75);
  col = mix(col, vec3(luma), HELD_GREY * held);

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

  // Battle Royale shrinking safe zone (M17): glowing cyan-electric haze wall at the edge, cool storm tint outside.
  if (uZone.w > 0.5) {
    vec2 wp = floorAtNdc(vUv * 2.0 - 1.0);
    float zd = length(wp - uZone.xy) - uZone.z;
    float shimmer = 0.78 + 0.22 * sin(TIME * 3.4 + (wp.x + wp.y) * 0.7);
    float wall = exp(-zd * zd * 1.6) * shimmer;
    float outMask = smoothstep(-0.25, 1.2, zd);
    col = mix(col, col * vec3(0.56, 0.72, 1.06) + vec3(0.04, 0.09, 0.2), outMask * 0.52);
    col += vec3(0.24, 0.72, 1.15) * wall * 0.65;
  }

  // Sniper scope: black outside a circle round the aim; inside, a darkening lens rim, a faint
  // cool tint, a thin cross with a gap at the centre and stadia ticks. Binoculars (uPost6.w): two
  // circles side by side, overlapping round the aim (the eyepieces), and no reticle.
  if (uPost4.w > 0.0) {
    vec2 sc = (vUv - vec2(uPost5.y, 1.0 - uPost5.z)) * vec2(uRes.x / uRes.y, 1.0);
    float R = max(uPost5.x, 1e-3);
    vec2 eyes = vec2(R * BINO_SPREAD * uPost6.w, 0.0);
    float sr = min(length(sc - eyes), length(sc + eyes)) / R;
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
    inside = mix(inside, vec3(0.015), clamp(cross + ticks, 0.0, 1.0) * 0.9 * (1.0 - uPost6.w));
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

  // A gas mask (Phase 6): the view through its two eyes — the dark rubber round them, a glint on their rims, their
  // glass fogging a little at the bottom with each breath. The middle, between them, stays clear.
  if (uPost7.y > 0.001) {
    vec2 eye = vec2(0.4, 0.02);
    float dl = length((vv - vec2(-eye.x, eye.y)) * vec2(1.0, 0.94));
    float dr = length((vv - eye) * vec2(1.0, 0.94));
    float d = min(dl, dr);
    const float R = 0.535;
    float inside = 1.0 - smoothstep(R - 0.04, R + 0.035, d);
    float rim = smoothstep(R - 0.075, R - 0.02, d) * (1.0 - smoothstep(R - 0.02, R + 0.02, d));
    float breath = 0.5 + 0.5 * sin(TIME * 1.9);
    float fog = smoothstep(R - 0.3, R - 0.02, d) * smoothstep(-0.02, -0.42, vv.y - eye.y) * (0.12 + 0.3 * breath);
    vec3 through = mix(col, vec3(0.5, 0.53, 0.55), fog) + vec3(0.85, 0.9, 1.0) * rim * 0.07;
    vec3 rubber = col * 0.035 + vec3(0.006, 0.007, 0.006);
    col = mix(col, mix(rubber, through, inside), uPost7.y);
  }

  // Flashbang whiteout (through night vision, a green-white one) — with the player's weaker flashes, a darkening:
  // as blind, without the glare.
  col = mix(col, mix(mix(vec3(1.0), vec3(0.78, 1.0, 0.74), uPost7.x), vec3(0.035, 0.03, 0.028), uPost8.w), clamp(uPost4.x, 0.0, 1.0));

  // A drone's feed over everything (Phase 7).
  if (uPost9.x > 0.001 || uPost9.w > 0.001) col = droneFeed(col, vv);

  // Fair 16:9 viewport framing (Settings › Video › Viewport):
  // Mode 1 (Fog-masked fill, default): smoothly feathers static outer terrain past the 16:9 arena into dark fog
  // with no sharp border line (dynamic gameplay entities/particles are hardware-scissored to the 16:9 box).
  // Mode 2 (Fit 16:9 GPU fallback): draws clean matte bars whenever the framebuffer itself is non-16:9.
  if (uPlayBox.z > 0.5) {
    vec2 boxPx = (abs(vUv - 0.5) - uPlayBox.xy) * uRes;
    float outPx = max(boxPx.x, boxPx.y);
    if (uPlayBox.z > 1.5) {
      float matte = smoothstep(-0.5, 0.5, outPx);
      float hairline = (1.0 - smoothstep(0.0, 1.35, abs(outPx))) * step(outPx, 1.5);
      col = mix(col, vec3(0.004, 0.0028, 0.0018), matte);
      col = mix(col, vec3(0.11, 0.085, 0.055), hairline * 0.45);
    } else {
      float fade = smoothstep(-16.0, 38.0, outPx);
      if (fade > 0.001) {
        float outerLuma = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 shaded = mix(col, vec3(outerLuma) * vec3(0.74, 0.78, 0.86), 0.72) * 0.16 + vec3(0.005, 0.004, 0.003);
        col = mix(col, shaded, fade);
      }
    }
  }

  float g = hash1(ivec2(gl_FragCoord.xy) + ivec2(int(TIME * 60.0) * 131, int(TIME * 60.0) * 71)) - 0.5;
  col += g * uPost.w * (0.3 + 0.7 * smoothstep(0.0, 0.1, luma));
  col = mix(col, vec3(0.0), uPost2.y);
  outColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.2)), 1.0);
}
`;

/**
 * Screen-space displacement from explosion shockwaves (rings: whole, or cut down
 * to a fan — a scream's ripple down its cone) and heat haze
 * (blobs, plus the global noon shimmer), rendered at quarter resolution.
 * Output: rg = the rings' uv offset (it warps everything), ba = the haze's (it
 * shimmers the ground only: the composite keeps what is drawn over the world
 * crisp).
 */
export const SHOCK_FS = /* glsl */ `${HEADER}
${NOISE}
in vec2 vNdc;
out vec4 outColor;
void main() {
  vec2 p = floorAtNdc(vNdc);
  vec2 off = vec2(0.0);
  vec2 haze = vec2(0.0);
  float pm = playBoxMaskUv(vNdc * 0.5 + 0.5);
  int n = pm > 0.001 ? min(SHOCK_COUNT, MAX_SHOCKS) : 0;
  for (int i = 0; i < n; i++) {
    vec4 A = uShockA[i];
    vec4 B = uShockB[i];
    vec2 dp = p - A.xy;
    float d = length(dp);
    if (B.y < 0.5) {
      float x = d - A.z;
      float w = max(B.x, 1e-3);
      if (abs(x) > w * 3.0) continue;
      // A ring cut down to a fan (B.zw: the way it points over the cosine of its half angle; zero: the whole ring),
      // soft past its edges.
      float fan = dot(B.zw, B.zw) > 0.0 ? smoothstep(0.9, 1.0, dot(dp, B.zw) / max(d, 1e-3)) : 1.0;
      off += dp / max(d, 1e-3) * x * exp(-x * x / (w * w)) * A.w * fan * pm;
    } else {
      float k = 1.0 - smoothstep(0.0, A.z, d);
      if (k <= 0.0) continue;
      vec2 q = p * 3.0 + vec2(0.0, -TIME * 2.2);
      haze += vec2(gnoise(q), gnoise(q + 17.0)) * k * A.w * 0.05 * pm;
    }
  }
  if (uEnv.w > 0.0) {
    vec2 q = p * 1.7 + vec2(TIME * 0.4, -TIME * 1.1);
    haze += vec2(gnoise(q), gnoise(q + 9.0)) * uEnv.w * 0.012;
  }
  // World metres → uv (screen y runs opposite to world y).
  vec2 toUv = vec2(1.0 / (2.0 * uCam.z), -1.0 / (2.0 * uCam.w));
  outColor = vec4(off * toUv, haze * toUv);
}
`;
