/**
 * MATERIALS — procedural surfaces for the scene shader. Owned by the
 * world+light track. M0 ships placeholders: wind-rippled sand, earth, plain
 * slabs, stone, planks, and sandstone-coloured wall faces and tops. M1
 * re-skins Sonic Sense's slab/brick code into the real desert materials.
 *
 * Material ids match FLOOR / WALL in sim/map-types.ts.
 * Requires HEADER, NOISE, SDF and WORLD before it.
 */
import { FLOOR, TILE_FLAG, WALL } from "../../sim/map-types";

export const MATERIALS = /* glsl */ `
#define FLOOR_SAND ${FLOOR.sand}
#define FLOOR_EARTH ${FLOOR.earth}
#define FLOOR_PAVING ${FLOOR.paving}
#define FLOOR_STONE ${FLOOR.stone}
#define FLOOR_PLANKS ${FLOOR.planks}
#define WALL_SANDSTONE ${WALL.sandstone}
#define WALL_CRATE ${WALL.crate}
#define WALL_SANDBAG ${WALL.sandbag}
#define WALL_PLASTER ${WALL.plaster}
#define WALL_METAL ${WALL.metal}
#define FLAG_COVERED ${TILE_FLAG.Covered}
#define FLAG_TRIM ${TILE_FLAG.Trim}

struct Mat { vec3 albedo; vec3 n; float spec; float gloss; float ao; vec3 emissive; };

Mat matBase(vec3 albedo) {
  Mat m;
  m.albedo = albedo;
  m.n = vec3(0.0, 0.0, 1.0);
  m.spec = 0.04;
  m.gloss = 16.0;
  m.ao = 1.0;
  m.emissive = vec3(0.0);
  return m;
}

// ----------------------------------------------------------------- floors ---

float sandH(vec2 p) {
  vec2 q = p + vec2(fbm(p * 0.35, 2), fbm(p * 0.35 + 7.0, 2)) * 1.6;
  float ripple = sin(dot(q, vec2(5.2, 2.1)) + fbm(q * 0.9, 2) * 2.5);
  return ripple * 0.012 + fbm(p * 3.0, 2) * 0.01;
}

Mat sandMat(vec2 p) {
  const float e = 0.01;
  float h0 = sandH(p);
  vec3 n = normalize(vec3(-(sandH(p + vec2(e, 0.0)) - h0) / e, -(sandH(p + vec2(0.0, e)) - h0) / e, 1.0));
  vec3 c = mix(vec3(0.74, 0.58, 0.40), vec3(0.83, 0.68, 0.49), smoothstep(-0.4, 0.5, fbm(p * 0.22, 3)));
  c *= 0.92 + 0.1 * smoothstep(-0.012, 0.012, h0);
  // Pebbles and darker grit.
  c *= 1.0 - step(0.985, hash1(ivec2(floor(p * 22.0)))) * 0.35;
  Mat m = matBase(c);
  m.n = n;
  return m;
}

Mat slabMat(vec2 p, vec3 base, float size) {
  vec2 q = p / size;
  vec2 f = fract(q + vec2(floor(q.y) * 0.5, 0.0));
  float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * size;
  float id = hash1(ivec2(floor(q + vec2(floor(q.y) * 0.5, 0.0))));
  vec3 c = base * (0.88 + 0.16 * id) * (0.92 + 0.12 * vnoise(p * 3.0));
  float grout = smoothstep(0.015, 0.035, e);
  Mat m = matBase(mix(base * 0.72, c, grout));
  m.n = normalize(vec3(0.0, 0.0, 1.0) + vec3((f - 0.5) * (1.0 - grout) * 0.6, 0.0));
  return m;
}

Mat planksMat(vec2 p) {
  float row = floor(p.y * 5.0);
  float f = fract(p.y * 5.0);
  float id = hash1(ivec2(int(floor(p.x * 0.7 + row * 0.37)), int(row)));
  vec3 c = mix(vec3(0.42, 0.29, 0.17), vec3(0.55, 0.39, 0.24), id);
  c *= 0.9 + 0.1 * sin(p.x * 40.0 + vnoise(p * 4.0) * 6.0);
  c *= smoothstep(0.0, 0.08, f) * smoothstep(1.0, 0.92, f) * 0.35 + 0.65;
  return matBase(c);
}

Mat floorMat(vec2 p, int mat) {
  if (mat == FLOOR_EARTH) {
    Mat m = matBase(vec3(0.56, 0.43, 0.31) * (0.85 + 0.25 * vnoise(p * 2.5)));
    return m;
  }
  if (mat == FLOOR_PAVING) return slabMat(p, vec3(0.72, 0.63, 0.5), 1.0);
  if (mat == FLOOR_STONE) return slabMat(p, vec3(0.5, 0.48, 0.45), 0.5);
  if (mat == FLOOR_PLANKS) return planksMat(p);
  return sandMat(p);
}

// ------------------------------------------------------------------ walls ---

vec3 wallColor(int mat) {
  if (mat == WALL_CRATE) return vec3(0.52, 0.37, 0.22);
  if (mat == WALL_SANDBAG) return vec3(0.62, 0.56, 0.41);
  if (mat == WALL_PLASTER) return vec3(0.84, 0.78, 0.68);
  if (mat == WALL_METAL) return vec3(0.42, 0.44, 0.47);
  return vec3(0.80, 0.65, 0.46);
}

/** A vertical face: u runs along the face, z up. */
Mat wallFaceMat(float u, float z, vec3 n, int mat, float variant) {
  vec3 c = wallColor(mat) * (0.9 + 0.12 * vnoise(vec2(u, z) * vec2(3.0, 5.0)));
  if (mat == WALL_SANDSTONE || mat == WALL_PLASTER) {
    // Plain block courses with faint mortar lines.
    float course = 0.36;
    float row = floor(z / course);
    float fu = fract(u / 0.7 + row * 0.5 + variant);
    float fz = fract(z / course);
    float joint = min(min(fu, 1.0 - fu) * 0.7, min(fz, 1.0 - fz) * course);
    c *= mix(0.78, 1.0, smoothstep(0.004, 0.018, joint));
  } else if (mat == WALL_CRATE) {
    float plank = fract(z / 0.19);
    c *= mix(0.7, 1.0, smoothstep(0.0, 0.1, plank) * smoothstep(1.0, 0.9, plank));
  }
  Mat m = matBase(c);
  m.n = n;
  m.ao = mix(0.62, 1.0, smoothstep(0.0, 1.1, z));
  return m;
}

/** The flat top of a solid; edge is the distance to its nearest exposed edge (tiles). */
Mat wallTopMat(vec2 p, float edge, int mat, int flags) {
  vec3 c = wallColor(mat) * 1.08 * (0.9 + 0.12 * vnoise(p * 4.0));
  if ((flags & FLAG_TRIM) != 0) c *= mix(0.84, 1.0, smoothstep(0.1, 0.14, edge));
  if (mat == WALL_CRATE) {
    float plank = fract(p.x * 5.0);
    c *= mix(0.72, 1.0, smoothstep(0.0, 0.08, plank) * smoothstep(1.0, 0.92, plank));
  }
  return matBase(c);
}

/** HOOK (M3): world decals over floors and roofs (premultiplied RGBA). */
void applyDecals(inout Mat m, vec2 p) {
  vec4 d = textureLod(uDecals, p / MAP_SIZE, 0.0);
  m.albedo = m.albedo * (1.0 - d.a) + d.rgb;
}
`;
