import { FRAME_BLOCK_GLSL } from "../frame-uniforms";
import { HEIGHT_UNITS_PER_METRE, MAX_TILE_HEIGHT, TILE_FLAG } from "../../sim/map-types";

/**
 * Shared GLSL: the header (version, precision, the Frame uniform block,
 * projection), world samplers, noise and SDF helpers. Ported from Sonic Sense;
 * the uniform block now comes from frame-uniforms.ts (lights instead of waves).
 */

/**
 * Texture units, shared by every program (renderer binds samplers by name). faceSlots, faceAtlas: the wall-face
 * decals (effects track, appended); models: the model atlas (render/model-atlas.ts, P7b, appended); melt: where heat
 * melted the snow (render/melt.ts, the fix round, appended; 12 is the portals' windows').
 */
export const TEX_UNIT = {
  tiles: 0,
  wallDist: 1,
  occlusion: 2,
  decals: 3,
  scene: 4,
  bloom: 5,
  shock: 6,
  source: 7,
  afterimage: 8,
  faceSlots: 9,
  faceAtlas: 10,
  models: 11,
  melt: 13,
} as const;

export const HEADER = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

#define PI 3.14159265359
#define TAU 6.28318530718
#define MAX_H ${MAX_TILE_HEIGHT.toFixed(4)}
#define HEIGHT_UNITS ${HEIGHT_UNITS_PER_METRE.toFixed(1)}

${FRAME_BLOCK_GLSL}

#define TIME uCam2.y
/** Always 0 at runtime; adding it to a loop bound stops shader compilers from unrolling the loop. */
#define LOOP_ZERO int(uCam3.y)
#define MAP_SIZE uCam2.zw
#define CAM_H uCam2.x
#define LIGHT_COUNT int(uCam3.z)
#define SHOCK_COUNT int(uCam3.w)
#define SMOKE_COUNT int(uFog2.z)

/**
 * Where light i shines on p from: its position — or, a line light (a beam: uLightC.w below -3, its half length
 * uLightC.xyz from its middle uLightA.xyz), the point of its segment nearest p. Every light loop takes a light's
 * distance and direction from here.
 */
vec3 lightFrom(int i, vec3 p) {
  vec4 C = uLightC[i];
  vec3 c = uLightA[i].xyz;
  if (C.w > -3.0) return c;
  float t = clamp(dot(p - c, C.xyz) / max(dot(C.xyz, C.xyz), 1e-6), -1.0, 1.0);
  return c + C.xyz * t;
}

/** How far light i reaches from where it shines from (m): its radius; a line light's, less its half length. */
float lightReach(int i) {
  vec4 C = uLightC[i];
  return C.w > -3.0 ? uLightA[i].w : uLightA[i].w - length(C.xyz);
}

/** Depth of a point at height z: nearer the camera is smaller. Scene and entities share it. */
float depthOf(float z) { return clamp((CAM_H - z) / (CAM_H + 1.0), 0.0, 1.0); }

/** Project a world point at height z to clip space (camera looks straight down). */
vec4 projectWorld(vec2 w, float z) {
  vec2 p = uCam.xy + (w - uCam.xy) * (CAM_H / (CAM_H - z));
  vec2 ndc = (p - uCam.xy) / uCam.zw;
  return vec4(ndc.x, -ndc.y, depthOf(z) * 2.0 - 1.0, 1.0);
}

/** World point on the floor plane under a fullscreen NDC position. */
vec2 floorAtNdc(vec2 ndc) { return uCam.xy + vec2(ndc.x, -ndc.y) * uCam.zw; }
`;

/**
 * The world as every world-space shader sees it (scene, lighting, entities,
 * lit particles): the shared samplers and the tile decode.
 *  - uTiles:     RGBA8 per tile — height (1/HEIGHT_UNITS m), variant, floor<<4 | wall material, flags
 *  - uWallDist:  RGBA8, WALLDIST_RES per tile — distance (0..WALLDIST_MAX tiles) to any solid,
 *                to solids >= wall height, to tall solids; signed distance to the covered edge
 *  - uOcclusion: RGBA16F, OCC_ANGLES x OCC_ROWS — row 0 the eye's line of sight, row 1 + i light i's shadow
 *    reach per angle (texel layout: render/occlusion-layout.ts)
 *  - uDecals:    RGBA8, DECAL_RES per tile — premultiplied decal colour (M3)
 */
export const WORLD = /* glsl */ `
uniform sampler2D uTiles;
uniform sampler2D uWallDist;
uniform sampler2D uOcclusion;
uniform sampler2D uDecals;

struct Tile { float height; float variant; int floorMat; int wallMat; int flags; };

/**
 * Decoded tile. Outside the map is a tall block of whatever the map's edge
 * is made of (the nearest edge tile's materials and parapet trim): Dust
 * Yard's sandstone buildings go on as buildings, Dust Valley's rock ridges
 * as rock.
 */
Tile tileAt(ivec2 t) {
  Tile ti;
  if (t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y)) {
    vec4 e = texelFetch(uTiles, clamp(t, ivec2(0), ivec2(MAP_SIZE) - 1), 0);
    int eb = int(e.b * 255.0 + 0.5);
    ti.height = MAX_H; ti.variant = e.g; ti.floorMat = eb >> 4; ti.wallMat = eb & 15;
    ti.flags = int(e.a * 255.0 + 0.5) & ${TILE_FLAG.Trim};
    return ti;
  }
  vec4 v = texelFetch(uTiles, t, 0);
  ti.height = floor(v.r * 255.0 + 0.5) / HEIGHT_UNITS;
  ti.variant = v.g;
  int b = int(v.b * 255.0 + 0.5);
  ti.floorMat = b >> 4;
  ti.wallMat = b & 15;
  ti.flags = int(v.a * 255.0 + 0.5);
  return ti;
}

float heightAt(ivec2 t) { return tileAt(t).height; }

/** Height of the ground (floor 0, or a solid's top) under a world point. */
float groundAt(vec2 p) { return heightAt(ivec2(floor(p))); }
`;

export const NOISE = /* glsl */ `
uint hashU(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
uint hashI2(ivec2 c) { return hashU(uint(c.x) * 1597334677u ^ hashU(uint(c.y) + 0x9e3779b9u)); }
float hash1(ivec2 c) { return float(hashI2(c)) * (1.0 / 4294967296.0); }
vec2 hash2(ivec2 c) {
  uint h = hashI2(c);
  return vec2(float(h & 0xffffu), float(h >> 16u)) * (1.0 / 65535.0);
}
float hashF(vec2 p) { return hash1(ivec2(floor(p))); }

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = hash1(c);
  float b = hash1(c + ivec2(1, 0));
  float d = hash1(c + ivec2(0, 1));
  float e = hash1(c + ivec2(1, 1));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}

/** Gradient noise, roughly in [-1, 1]. */
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec2 c = ivec2(i);
  vec2 ga = hash2(c) * 2.0 - 1.0;
  vec2 gb = hash2(c + ivec2(1, 0)) * 2.0 - 1.0;
  vec2 gc = hash2(c + ivec2(0, 1)) * 2.0 - 1.0;
  vec2 gd = hash2(c + ivec2(1, 1)) * 2.0 - 1.0;
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));
  return mix(mix(va, vb, u.x), mix(vc, vd, u.x), u.y) * 1.5;
}

float fbm(vec2 p, int octaves) {
  float s = 0.0;
  float a = 0.5;
  const mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < octaves + LOOP_ZERO; i++) {
    s += a * gnoise(p);
    p = m * p + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return s;
}

/** x: distance to nearest feature, y: F2 - F1 (edge proximity), z: cell id. */
vec3 voronoi(vec2 p) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  float id = 0.0;
  for (int j = -1; j <= 1 + LOOP_ZERO; j++) {
    for (int i = -1; i <= 1 + LOOP_ZERO; i++) {
      ivec2 c = ivec2(n) + ivec2(i, j);
      vec2 o = hash2(c) * 0.8 + 0.1;
      vec2 r = vec2(float(i), float(j)) + o - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; id = hash1(c + ivec2(19, 71)); }
      else if (d < f2) { f2 = d; }
    }
  }
  f1 = sqrt(f1);
  return vec3(f1, sqrt(f2) - f1, id);
}

mat2 rot2(float a) { float c = cos(a); float s = sin(a); return mat2(c, s, -s, c); }
`;

/** SDF helpers for procedurally drawn entities. */
export const SDF = /* glsl */ `
float sdCircle(vec2 p, float r) { return length(p) - r; }
float sdEllipse(vec2 p, vec2 r) {
  // Cheap, good-enough ellipse distance (scaled by the smaller radius).
  float k = length(p / r);
  return (k - 1.0) * min(r.x, r.y);
}
float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float sdRoundBox(vec2 p, vec2 b, float r) { return sdBox(p, b - r) - r; }
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
/** Segment distance that also returns the parameter along the segment. */
vec2 sdSegmentT(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return vec2(length(pa - ba * h), h);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
/** Anti-aliased coverage from a signed distance. */
float cover(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }
/** Dome height for a shape of given signed distance and "radius". */
float dome(float d, float r) { float t = clamp(-d / r, 0.0, 1.0); return sqrt(1.0 - (1.0 - t) * (1.0 - t)); }
`;
