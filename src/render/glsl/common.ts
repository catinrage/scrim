import { CONE_GLSL } from "../../core/light-cone";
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
  // appended (thermal goggles: render/heat.ts, the composite's thermal view)
  heat: 14,
  /** The body scratch (render/body-scratch.ts): a body drawn in passes hands its surface on through it. */
  bodyScratch: 15,
  /**
   * The scene trace's depth (render/scene-trace.ts, FXC's backend), on the body scratch's unit (the 16th and last):
   * the scene is drawn before any body, and a body binds its scratch before it reads it.
   */
  sceneTrace: 15,
  /**
   * Grass that grows (render/grass.ts): its bend field and the light at its foot, on the bloom's and the shock's units
   * — free in the world pass, the composite binding its own before it reads them.
   */
  grassBend: 5,
  grassLight: 6,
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

/**
 * The lights whose reach may touch the floor point xy: its cell of the view's grid (render/light-bins.ts), four
 * 6-bit indices to a lane. The s-th is (bin[s >> 2] >> (6 * (s & 3))) & 63, LIGHT_NONE (or one past the count) ending.
 */
ivec4 lightBin(vec2 xy) {
  ivec2 cell = clamp(ivec2(floor((xy - uCasterGrid.xy) / uCasterGrid.zw)), ivec2(0), ivec2(CASTER_GRID_W - 1, CASTER_GRID_H - 1));
  return ivec4(uLightBins[cell.y * CASTER_GRID_W + cell.x] + 0.5);
}

/** A cone light's soft cone (core/light-cone.ts: coneShare, and coneAt — light i's share toward a point). */
${CONE_GLSL}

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
  // One fetch either way (FXC inlines every tileAt: one texel read in each copy, not two): inside the map the
  // clamped tile is the tile itself.
  bool outside = t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y);
  vec4 v = texelFetch(uTiles, clamp(t, ivec2(0), ivec2(MAP_SIZE) - 1), 0);
  int b = int(v.b * 255.0 + 0.5);
  int flags = int(v.a * 255.0 + 0.5);
  Tile ti;
  ti.height = outside ? MAX_H : floor(v.r * 255.0 + 0.5) / HEIGHT_UNITS;
  ti.variant = v.g;
  ti.floorMat = b >> 4;
  ti.wallMat = b & 15;
  ti.flags = outside ? flags & ${TILE_FLAG.Trim} : flags;
  return ti;
}

/**
 * A tile's height alone: tileAt's, without the rest of the tile. (FXC inlines every call and pays for every
 * instruction of a copy before it drops what the caller does not read; most callers want only this.)
 */
float heightAt(ivec2 t) {
  bool outside = t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y);
  return outside ? MAX_H : floor(texelFetch(uTiles, clamp(t, ivec2(0), ivec2(MAP_SIZE) - 1), 0).r * 255.0 + 0.5) / HEIGHT_UNITS;
}

/** The floor material of open tile t, or -1 where a solid stands (outside the map one does): tileAt's, alone. */
int openFloorAt(ivec2 t) {
  if (t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y)) return -1;
  vec4 v = texelFetch(uTiles, t, 0);
  return v.r * 255.0 + 0.5 < 1.0 ? int(v.b * 255.0 + 0.5) >> 4 : -1;
}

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

/**
 * hashU and hashI2 four at a time, bit for bit: lane k is hashI2(ivec2(x[k], y[k])). The noises hash their four
 * lattice corners through one of these: ANGLE's D3D compiler (FXC) pays for every instruction of a program, and
 * nearly superlinearly, and a vector instruction costs it what a scalar one does.
 */
uvec4 hashU4(uvec4 x) {
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
uvec4 hashI2v(ivec4 x, ivec4 y) { return hashU4(uvec4(x) * 1597334677u ^ hashU4(uvec4(y) + 0x9e3779b9u)); }
/** hashI2 at the corners of the lattice cell at c: c, c + (1, 0), c + (0, 1), c + (1, 1). */
uvec4 hashCorners(ivec2 c) { return hashI2v(ivec4(c.x, c.x + 1, c.x, c.x + 1), ivec4(c.y, c.y, c.y + 1, c.y + 1)); }
/** hash1 at the corners of the lattice cell at c (hashCorners' order). */
vec4 hash1x4(ivec2 c) { return vec4(hashCorners(c)) * (1.0 / 4294967296.0); }

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec4 h = hash1x4(ivec2(i));
  return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y);
}

/** Gradient noise, roughly in [-1, 1]. */
float gnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  // hash2 at the four corners: the low and the high halves of their hashes.
  uvec4 h = hashCorners(ivec2(i));
  vec4 lo = vec4(h & 0xffffu) * (1.0 / 65535.0);
  vec4 hi = vec4(h >> 16u) * (1.0 / 65535.0);
  vec2 ga = vec2(lo.x, hi.x) * 2.0 - 1.0;
  vec2 gb = vec2(lo.y, hi.y) * 2.0 - 1.0;
  vec2 gc = vec2(lo.z, hi.z) * 2.0 - 1.0;
  vec2 gd = vec2(lo.w, hi.w) * 2.0 - 1.0;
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
      // hash2(c) and hash1(c + (19, 71)) in one go.
      uvec4 h = hashI2v(ivec4(c.x, c.x + 19, 0, 0), ivec4(c.y, c.y + 71, 0, 0));
      vec2 o = vec2(float(h.x & 0xffffu), float(h.x >> 16u)) * (1.0 / 65535.0) * 0.8 + 0.1;
      vec2 r = vec2(float(i), float(j)) + o - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; id = float(h.y) * (1.0 / 4294967296.0); }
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
