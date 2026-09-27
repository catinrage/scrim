/**
 * LIGHTING — the one GLSL module that lights everything: the floor and walls
 * (scene), entities (finish()) and lit particles. It replaces Sonic Sense's
 * SONAR module. Owned by the world+light track.
 *
 * M0 state: a sun direction term + hemisphere ambient with wall-distance AO,
 * unshadowed point/cone lights, no fog of war. Hook points:
 *  - sunShadow():   M1 ray-marches toward the sun through the tile height field
 *                   (soft edges from the wall-distance field).
 *  - lightShadow(): M1 reads the light's occlusion row (uOcclusion, one fetch).
 *  - visibility():  M6 reads occlusion row 0 (the eye) for fog of war.
 *
 * Requires HEADER, NOISE and WORLD before it (tileAt / heightAt for shadow marches).
 */
import { OCC_ANGLES, OCC_ROWS } from "../occlusion";
import { WALLDIST_MAX } from "../level-textures";
import { COVERED_ROOF_HEIGHT } from "../../sim/map-types";

export const LIGHTING = /* glsl */ `
#define OCC_ANGLES ${OCC_ANGLES.toFixed(1)}
#define OCC_ROWS ${OCC_ROWS.toFixed(1)}
#define WALLDIST_MAX ${WALLDIST_MAX.toFixed(1)}
#define ROOF_H ${COVERED_ROOF_HEIGHT.toFixed(3)}

/** Wall-distance texel at a world point (see level-textures.ts). */
vec4 wallDistAt(vec2 p) { return textureLod(uWallDist, p / MAP_SIZE, 0.0); }

/** 0 open sky .. 1 under a roof, soft across the covered edge. */
float coveredAt(vec2 p) { return 1.0 - smoothstep(0.47, 0.53, wallDistAt(p).a); }

/**
 * How roofed a surface is: covered tiles have a roof at ROOF_H, so floors,
 * bodies, smoke and the faces of pillars below it are shaded. The lookup is
 * nudged along the normal so a wall face reads the tile it faces.
 */
float roofAt(vec3 pos, vec3 n) { return pos.z < ROOF_H - 0.01 ? coveredAt(pos.xy + n.xy * 0.2) : 0.0; }

/** How far light in occlusion row \`row\` travels toward \`dir\` before a wall (metres). */
float occReach(float row, vec2 dir) {
  float a = atan(dir.y, dir.x) / TAU + 0.5;
  return textureLod(uOcclusion, vec2(a, (row + 0.5) / OCC_ROWS), 0.0).r;
}

/** Sun visibility 0..1 at a surface point. M1: soft ray-marched shadow. */
float sunShadow(vec3 pos, vec3 n) {
  // Nothing under a roof sees the sun (the roof is not drawn, so the camera still sees in).
  return 1.0 - roofAt(pos, n);
}

/** Shadow term of light i toward a point (M1: occlusion row). */
float lightShadow(int i, vec3 pos) {
  float row = uLightB[i].w;
  if (row < 0.0) return 1.0;
  vec2 d = pos.xy - uLightA[i].xy;
  float reach = occReach(row, d);
  return 1.0 - smoothstep(reach - 0.05, reach + 0.1, length(d));
}

/** Ambient occlusion from the wall-distance field: wall bases and corners darken. */
float wallAO(vec3 pos) {
  float d = wallDistAt(pos.xy).r * WALLDIST_MAX;
  float k = smoothstep(0.0, 0.9, d + pos.z * 0.6);
  return mix(1.0 - uGround.w, 1.0, k);
}

/** Hemisphere ambient: sky from above, warm bounce from below. */
vec3 ambientLight(vec3 pos, vec3 n) {
  float up = n.z * 0.5 + 0.5;
  vec3 amb = mix(uGround.rgb, uSky.rgb, up);
  return amb * mix(1.0, uSky.w, roofAt(pos, n));
}

vec3 viewDir(vec3 pos) { return normalize(vec3(uCam.xy - pos.xy, CAM_H - pos.z)); }

/** Diffuse + specular from every point / cone light. */
void pointLights(vec3 pos, vec3 n, float gloss, inout vec3 diff, inout vec3 spec) {
  vec3 V = viewDir(pos);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  for (int i = 0; i < count; i++) {
    vec4 A = uLightA[i];
    vec3 toL = vec3(A.xy, A.z) - pos;
    float d = length(toL);
    if (d > A.w) continue;
    vec3 L = toL / max(d, 1e-4);
    float u = d / A.w;
    float fall = (1.0 - u * u) * (1.0 - u * u) / (1.0 + d * d * 0.35);
    vec4 C = uLightC[i];
    if (C.w > -1.0) {
      float c = dot(-L.xy / max(length(L.xy), 1e-4), C.xy);
      fall *= smoothstep(C.w, C.z, c);
    }
    fall *= lightShadow(i, pos);
    if (fall <= 0.0) continue;
    vec3 col = uLightB[i].rgb * fall;
    diff += col * max(dot(n, L), 0.0);
    vec3 H = normalize(L + V);
    spec += col * pow(max(dot(n, H), 0.0), gloss);
  }
}

/** Light a surface: albedo, normal, specular strength and gloss, ambient occlusion. */
vec3 shade(vec3 pos, vec3 n, vec3 albedo, float specAmt, float gloss, float ao) {
  vec3 L = uSunDir.xyz;
  float sun = max(dot(n, L), 0.0) * sunShadow(pos, n);
  vec3 V = viewDir(pos);
  vec3 H = normalize(L + V);
  vec3 diff = uSunCol.rgb * sun + ambientLight(pos, n) * ao;
  vec3 spec = uSunCol.rgb * sun * pow(max(dot(n, H), 0.0), gloss);
  pointLights(pos, n, gloss, diff, spec);
  return albedo * diff + spec * specAmt;
}

/** Fog of war: 1 where the eye can see, 0 where it cannot (M6). */
float visibility(vec2 p) { return 1.0; }

/** Darken, desaturate and cool what the eye cannot see (M6). */
vec3 applyFog(vec3 col, vec2 p) {
  if (uEye.w <= 0.0) return col;
  float vis = mix(1.0, visibility(p), uEye.w);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 unseen = mix(col, vec3(luma), uFog.y) * (1.0 - uFog.x);
  unseen *= mix(vec3(1.0), vec3(0.8, 0.9, 1.15), uFog.z);
  return mix(unseen, col, vis);
}
`;
