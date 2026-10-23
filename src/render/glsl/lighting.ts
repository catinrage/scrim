/**
 * LIGHTING — the one GLSL module that lights everything: the floor and walls
 * (scene), entities (finish()) and lit particles. It replaces Sonic Sense's
 * SONAR module. Owned by the world+light track.
 *
 *  - Sun and moon: sunShadow() (lighting-sun.ts) — an exact ray march toward
 *    the sun through the tile height field, soft from the wall-distance field,
 *    plus the props' analytic shadows (palms, barrels, the well).
 *  - Sky and bounce: a hemisphere (sky above, warm ground below) times ambient
 *    occlusion from the wall-distance field. Under a roof (covered tiles) there
 *    is no sun, less sky the deeper in, and warm light bounced in off the
 *    sunlit ground near the openings.
 *  - Point, cone and flash lights (≤ MAX_LIGHTS, culled on the CPU): each
 *    reads its occlusion row once (lightShadow): hard reach for walls at least
 *    as tall as the light, and the shadow a lower solid throws beyond itself;
 *    and, when its reach touches a smoke cloud, its smoke rows (lightSmoke,
 *    smoke-light.ts): the smoke on the way dims it (smoke-lights round).
 *  - Fog of war: visibility() / applyFog() (lighting-fog.ts) read row 0, the
 *    eye's, as a light's row from eye height (rowLight); the weather's mist
 *    and haze go on after it (weather-mist.ts).
 *
 * Requires HEADER, NOISE and WORLD before it.
 */
import { OCC_ANGLES, OCC_TEX_ROWS } from "../occlusion-layout";
import { WALLDIST_MAX } from "../level-textures";
import { COVERED_ROOF_HEIGHT, SOLID, SOLID_HEIGHT } from "../../sim/map-types";
import { EYE_HEIGHT } from "../../sim/types";
import { LIGHT_ROWS } from "./light-rows";
import { FOG } from "./lighting-fog";
import { SUN } from "./lighting-sun";
import { PALM } from "./palm";
import { SMOKE_LIGHT_GLOW, SMOKE_LIGHT_READ } from "./smoke-light";
import { MIST } from "./weather-mist";

export const LIGHTING = /* glsl */ `
#define OCC_ANGLES ${OCC_ANGLES.toFixed(1)}
#define OCC_TEX_ROWS ${OCC_TEX_ROWS.toFixed(1)}
#define WALLDIST_MAX ${WALLDIST_MAX.toFixed(1)}
#define ROOF_H ${COVERED_ROOF_HEIGHT.toFixed(3)}
#define LOW_H ${SOLID_HEIGHT[SOLID.Low]!.toFixed(3)}
#define WALL_H ${SOLID_HEIGHT[SOLID.Wall]!.toFixed(3)}
#define TALL_H ${SOLID_HEIGHT[SOLID.Tall]!.toFixed(3)}
#define EYE_H ${EYE_HEIGHT.toFixed(3)}

/** Wall-distance texel at a world point (see level-textures.ts). */
vec4 wallDistAt(vec2 p) { return textureLod(uWallDist, p / MAP_SIZE, 0.0); }

/** 0 open sky .. 1 under a roof, soft across the covered edge. */
float coveredAt(vec2 p) { return 1.0 - smoothstep(0.47, 0.53, wallDistAt(p).a); }

/** How far in under a roof: 0 at the opening .. 1 two tiles or more inside. */
float coverDepth(vec2 p) { return clamp((0.5 - wallDistAt(p).a) * 2.0, 0.0, 1.0); }

/**
 * How roofed a surface is: covered tiles have a roof at ROOF_H, so floors,
 * bodies, smoke and the faces of pillars below it are shaded. The lookup is
 * nudged along the normal so a wall face reads the tile it faces.
 */
float roofAt(vec3 pos, vec3 n) { return pos.z < ROOF_H - 0.01 ? coveredAt(pos.xy + n.xy * 0.2) : 0.0; }

/** Occlusion row texel toward dir: (hard reach, low-run start, low-run end, low-run height). */
vec4 occRow(float row, vec2 dir) {
  float a = atan(dir.y, dir.x) / TAU + 0.5;
  return textureLod(uOcclusion, vec2(a, (row + 0.5) / OCC_TEX_ROWS), 0.0);
}

/** How far light in occlusion row \`row\` travels toward \`dir\` before a wall (metres). */
float occReach(float row, vec2 dir) { return occRow(row, dir).r; }

${PALM}
${SUN}

${LIGHT_ROWS}

${SMOKE_LIGHT_READ}

/** Ambient occlusion from the wall-distance field: wall bases, corners and narrow alleys darken. */
float wallAO(vec3 pos) {
  vec4 w = wallDistAt(pos.xy) * WALLDIST_MAX;
  float k = smoothstep(0.0, 0.85, w.r + pos.z * 0.6);
  float alley = mix(0.82, 1.0, smoothstep(0.0, 1.8, w.b + pos.z * 0.4));
  return mix(1.0 - uGround.w, 1.0, k) * alley;
}

/** Hemisphere ambient: sky from above, warm bounce from below; dimmer and warmer-edged under a roof. */
vec3 ambientLight(vec3 pos, vec3 n) {
  float up = n.z * 0.5 + 0.5;
  vec3 amb = mix(uGround.rgb, uSky.rgb, up);
  float roof = roofAt(pos, n);
  if (roof > 0.0) {
    float deep = coverDepth(pos.xy + n.xy * 0.2);
    float open = 1.0 - deep;
    // Sunlit ground outside bounces warm light in through the openings.
    vec3 bounce = uSunCol.rgb * max(uSunDir.z, 0.0) * 0.16 * open * open;
    vec3 inside = amb * uSky.w * mix(1.0, 0.4, deep) + bounce * mix(0.6, 1.0, 1.0 - up);
    amb = mix(amb, inside, roof);
  }
  return amb;
}

vec3 viewDir(vec3 pos) { return normalize(vec3(uCam.xy - pos.xy, CAM_H - pos.z)); }

/**
 * Wet ground (weather round, weather-surface.ts sets these for the pixel it
 * shades): lights reflect in it as long streaks drawn toward the viewer —
 * the slope widths of an anisotropic lobe along and across that direction.
 * 0: the plain Blinn-Phong highlight.
 */
float gStreakX = 0.0;
float gStreakY = 0.0;

/** The specular lobe for a light from L seen from V on normal n (H their half vector): a streak on wet ground, else Blinn-Phong. */
float specLobe(vec3 n, vec3 H, vec3 L, vec3 V, float gloss) {
#ifdef NO_WEATHER
  return pow(max(dot(n, H), 0.0), gloss);
#else
  if (gStreakX <= 0.0) return pow(max(dot(n, H), 0.0), gloss);
  vec3 t = V - L;
  t -= n * dot(t, n);
  float tl = length(t);
  t = tl > 1e-4 ? t / tl : vec3(1.0, 0.0, 0.0);
  vec3 b = cross(n, t);
  float hz = max(dot(H, n), 1e-3);
  float hx = dot(H, t) / (hz * gStreakX);
  float hy = dot(H, b) / (hz * gStreakY);
  return exp(-(hx * hx + hy * hy));
#endif
}

/** Diffuse + specular from every point / cone light. */
void pointLights(vec3 pos, vec3 n, float gloss, inout vec3 diff, inout vec3 spec) {
  vec3 V = viewDir(pos);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  vec3 P = pos + n * 0.03;
#ifndef NO_SMOKE_LIGHT
  // Lights crossing smoke (smoke-light.ts; compiled out of the lean copies, render/weather-free.ts).
  bool smoky = SMOKE_LIT > 0;
#endif
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(pos.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    // From its position, or a line light's nearest point (common.ts lightFrom).
    vec3 toL = lightFrom(i, pos) - pos;
    float d = length(toL);
    float R = lightReach(i);
    if (d > R) continue;
    vec3 L = toL / max(d, 1e-4);
    float ndl = dot(n, L);
    if (ndl <= 0.0) continue;
    float u = d / R;
    // Its falloff, and its soft cone (core/light-cone.ts: a spot's core, penumbra and spill; 1 all round).
    float fall = (1.0 - u * u) * (1.0 - u * u) / (1.0 + d * d * uLightD[i].x) * coneAt(i, -L);
    if (fall <= 0.0) continue;
    fall *= lightShadow(i, P);
    if (fall <= 0.0) continue;
#ifndef NO_SMOKE_LIGHT
    // The smoke on the way (smoke-light.ts), and over the point for the camera (gLightVeil, the scene's).
    if (smoky) fall *= lightSmoke(i, P) * gLightVeil;
#endif
    vec3 col = uLightB[i].rgb * fall;
    diff += col * ndl;
    vec3 H = normalize(L + V);
    spec += col * specLobe(n, H, L, V, gloss);
  }
}

${SMOKE_LIGHT_GLOW}

/** How sunlit the last point shade() lit is (its sun shadow; a face turned away: partly): the weather's mist over it is lit alike. */
float gSunVis = 1.0;

/** Light a surface: albedo, normal, specular strength and gloss, ambient occlusion. */
vec3 shade(vec3 pos, vec3 n, vec3 albedo, float specAmt, float gloss, float ao) {
  vec3 L = uSunDir.xyz;
  float ndl = max(dot(n, L), 0.0);
  gSunVis = ndl > 0.0 ? sunShadow(pos, n) : 0.3;
  float sun = ndl * gSunVis;
  vec3 V = viewDir(pos);
  vec3 H = normalize(L + V);
  vec3 diff = uSunCol.rgb * sun + ambientLight(pos, n) * ao;
  vec3 spec = uSunCol.rgb * sun * specLobe(n, H, L, V, gloss);
  pointLights(pos, n, gloss, diff, spec);
  return albedo * diff + spec * specAmt;
}

${MIST}
${FOG}
`;
