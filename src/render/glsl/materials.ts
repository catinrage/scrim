/**
 * MATERIALS — procedural surfaces for the scene shader, built the way Sonic
 * Sense builds its flagstones and bricks (height functions → finite-difference
 * normals, per-block ids, chipped edges). Owned by the world+light track.
 *
 *  - floorMat(p, tile, ti):              open tiles (materials-floor.ts), with
 *                                        sand drifting over the edges from
 *                                        sandy neighbours and piling at walls
 *  - solidMat(isTop, pos, n, tile, ti):  faces and tops of solids
 *                                        (materials-wall.ts, materials-top.ts):
 *                                        chipped convex corners, dark inner ones
 *  - applyDecals(m, p):                  HOOK (M3, effects track) for floors and roofs
 *
 * Shader compilers inline every call, so each material has exactly one call
 * site below (a crate's side and its lid are the same call); this keeps the
 * scene program small enough to build quickly, even in software GL. And each
 * call site is a shader feature (render/shader-features.ts `FLOOR_<NAME>`,
 * `WALL_<NAME>`, `TILE_PAINT`, `LOW_RUBBLE`): where FXC compiles, a match's
 * programs hold only the materials its map has and its content can raise. A
 * new material's call site is wrapped the same way.
 * Material ids match FLOOR / WALL in sim/map-types.ts.
 * Requires HEADER, NOISE, SDF, WORLD and LIGHTING (wallDistAt) before it.
 */
import { FLOOR, SOLID, SOLID_HEIGHT, TILE_FLAG, WALL } from "../../sim/map-types";
import { SCENE_PART } from "./scene-parts";
import { FLOOR_MATERIALS } from "./materials-floor";
import { GROUND_MATERIALS } from "./materials-ground";
import { TERRAIN_MATERIALS } from "./materials-terrain";
import { ROCK_MATERIALS } from "./materials-rock";
import { TOP_MATERIALS } from "./materials-top";
import { WALL_MATERIALS } from "./materials-wall";

/**
 * The materials' ids (sim/map-types.ts FLOOR, WALL, TILE_FLAG) and the scene's parts (SCENE_PART, HAS_PART): MATERIALS'
 * head, and all the scene trace needs (glsl/scene.ts SCENE_TRACE_FS: whose part each pixel's ray meets).
 */
export const MATERIAL_IDS = /* glsl */ `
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
#define WALL_ROCK ${WALL.rock}
#define WALL_CONCRETE ${WALL.concrete}
#define WALL_HEDGE ${WALL.hedge}
#define FLOOR_CONCRETE ${FLOOR.concrete}
#define FLOOR_GRAVEL ${FLOOR.gravel}
#define FLOOR_GRASS ${FLOOR.grass}
#define FLOOR_MUD ${FLOOR.mud}
#define FLOOR_METAL ${FLOOR.metal}
#define FLOOR_BRICK ${FLOOR.brick}
#define FLOOR_SHALLOW ${FLOOR.shallow}
#define FLOOR_DEEP ${FLOOR.deep}
#define FLAG_COVERED ${TILE_FLAG.Covered}
#define FLAG_CRACKS ${TILE_FLAG.Cracks}
#define FLAG_TRIM ${TILE_FLAG.Trim}
#define LOW_TOP ${(SOLID_HEIGHT[SOLID.Low]! + 0.05).toFixed(3)}

/**
 * The scene's parts (render/glsl/scene.ts SCENE_PART): the scene is drawn by one program per part, each holding only
 * its own materials (FXC's time grows nearly with the square of a program's size). SCENE_PART: this program's part
 * (-1: every part, one program).
 */
#ifndef SCENE_PART
#define SCENE_PART -1
#endif
#define PART_GROUND ${SCENE_PART.ground}
#define PART_PAVED ${SCENE_PART.paved}
#define PART_MASONRY ${SCENE_PART.masonry}
#define PART_WORKS ${SCENE_PART.works}
#define HAS_PART(k) (SCENE_PART < 0 || SCENE_PART == (k))
`;

export const MATERIALS = /* glsl */ `${MATERIAL_IDS}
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

Mat mixMat(Mat a, Mat b, float t) {
  Mat m;
  m.albedo = mix(a.albedo, b.albedo, t);
  m.n = normalize(mix(a.n, b.n, t));
  m.spec = mix(a.spec, b.spec, t);
  m.gloss = mix(a.gloss, b.gloss, t);
  m.ao = mix(a.ao, b.ao, t);
  m.emissive = mix(a.emissive, b.emissive, t);
  return m;
}

/** Value noise (as vnoise) with its gradient: x value 0..1, yz d/dp. */
vec3 vnoiseD(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  vec4 h = hash1x4(ivec2(i));
  float a = h.x;
  float b = h.y;
  float d = h.z;
  float e = h.w;
  float k = a - b - d + e;
  return vec3(a + (b - a) * u.x + (d - a) * u.y + k * u.x * u.y, du * vec2(b - a + k * u.y, d - a + k * u.x));
}

${FLOOR_MATERIALS}
${GROUND_MATERIALS}
${TERRAIN_MATERIALS}
${WALL_MATERIALS}
${TOP_MATERIALS}
${ROCK_MATERIALS}

// ----------------------------------------------------------------- floors ---

/** Nearest neighbouring sand and different open floor (metres, capped at 1), in one set of tile reads. */
vec2 floorBorders(vec2 p, ivec2 t, int mat) {
  vec2 f = p - vec2(t);
  vec2 d = vec2(1.0);
  for (int dy = -1; dy <= 1 + LOOP_ZERO; dy++) {
    for (int dx = -1; dx <= 1 + LOOP_ZERO; dx++) {
      if (dx == 0 && dy == 0) continue;
      int other = openFloorAt(t + ivec2(dx, dy));
      if (other < 0 || (other != FLOOR_SAND && other == mat)) continue;
      vec2 lo = vec2(float(dx), float(dy));
      vec2 q = max(lo - f, f - lo - 1.0);
      float gap = length(max(q, 0.0));
      if (other == FLOOR_SAND) d.x = min(d.x, gap);
      if (other != mat) d.y = min(d.y, gap);
    }
  }
  return d;
}

Mat floorMat(vec2 p, ivec2 t, Tile ti) {
  float wallD = wallDistAt(p).r * WALLDIST_MAX;
  int mat = ti.floorMat;
  bool sandy = mat == FLOOR_SAND;
  Mat m = matBase(vec3(0.0));
  float sand = 1.0;
  if (!sandy) {
    // (Each part's program holds only its own floors' code: scene.ts scenePart sends it only those.)
    if (mat == FLOOR_EARTH) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_EARTH)
      m = earthMat(p);
#endif
    } else if (mat == FLOOR_PLANKS) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_PLANKS)
      m = planksMat(p);
#endif
    } else if (mat == FLOOR_ASPHALT) {
#if HAS_PART(PART_PAVED) && !defined(NO_FLOOR_ASPHALT)
      m = asphaltMat(p, t, ti);
#endif
    } else if (mat == FLOOR_CONCRETE) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_CONCRETE)
      m = concreteMat(p);
#endif
    } else if (mat == FLOOR_GRAVEL) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_GRAVEL)
      m = gravelMat(p);
#endif
    } else if (mat == FLOOR_GRASS) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_GRASS)
      m = grassMat(p);
#endif
    } else if (mat == FLOOR_MUD) {
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_MUD)
      m = mudMat(p);
#endif
    } else if (mat == FLOOR_METAL) {
#if HAS_PART(PART_PAVED) && !defined(NO_FLOOR_METAL)
      m = metalFloorMat(p);
#endif
    } else if (mat == FLOOR_BRICK) {
#if HAS_PART(PART_PAVED) && !defined(NO_FLOOR_BRICK)
      m = brickMat(p);
#endif
    } else if (mat == FLOOR_SHALLOW) {
#if HAS_PART(PART_PAVED) && !defined(NO_FLOOR_SHALLOW)
      return shallowWaterMat(p, t);
#endif
    } else if (mat == FLOOR_DEEP) {
#if HAS_PART(PART_PAVED) && !defined(NO_FLOOR_DEEP)
      return deepWaterMat(p);
#endif
    } else {
#if HAS_PART(PART_PAVED) && (!defined(NO_FLOOR_PAVING) || !defined(NO_FLOOR_STONE))
      bool setts = mat == FLOOR_STONE;
      m = slabMat(p, setts ? 2.0 : 1.0, setts ? vec3(0.43, 0.39, 0.34) : vec3(0.66, 0.56, 0.43), setts ? vec3(0.57, 0.51, 0.43) : vec3(0.8, 0.7, 0.55), setts || (ti.flags & FLAG_CRACKS) != 0 || ti.variant > 0.6);
#endif
    }
#if (HAS_PART(PART_GROUND) || HAS_PART(PART_PAVED)) && !defined(NO_TILE_PAINT)
    if ((ti.flags & (FLAG_PAINT | FLAG_BAY)) != 0) applyPaint(m, p, t, ti.flags);
#endif
    // Sand drifts over the edges from sandy neighbours, and gathers at wall bases.
    float jag = (vnoise(p * 3.5) - 0.5) * 0.4 + (vnoise(p * 14.0) - 0.5) * 0.12;
    vec2 border = floorBorders(p, t, mat);
    // Turf and mud meet in a narrow, irregular strip of bare soil; hard floors keep their cut edges.
    if (mat == FLOOR_GRASS || mat == FLOOR_MUD) {
      float soil = 1.0 - smoothstep(0.0, 0.2, border.y + jag * 0.5);
      m.albedo = mix(m.albedo, vec3(0.24, 0.17, 0.085), soil * 0.8);
      m.n = normalize(mix(m.n, UP, soil * 0.7));
    }
    sand = 1.0 - smoothstep(0.0, 0.42, border.x + jag);
    sand = max(sand, (1.0 - smoothstep(0.0, 0.28, wallD + jag * 0.6)) * 0.75);
  }
  if (sand > 0.01) {
    Mat s = sandMat(p, sandy ? wallD : max(wallD, 0.9));
    if (sandy) m = s;
    else m = mixMat(m, s, sand);
  }
  return m;
}

// ----------------------------------------------------------------- solids ---

/** 1 if tile t is a sandbag solid. */
float bagAt(ivec2 t) {
  Tile n = tileAt(t);
  return n.height > 0.0 && n.wallMat == WALL_SANDBAG ? 1.0 : 0.0;
}

/** A face (isTop false: hit at pos with outward normal n) or the top of solid tile t. */
Mat solidMat(bool isTop, vec3 pos, vec3 n, ivec2 t, Tile ti) {
  float top = ti.height;
  float z = pos.z;
  // The surface's frame: q in metres along T and B, nIn its normal.
  vec2 q;
  vec3 T;
  vec3 B;
  vec3 nIn;
  float fu = 0.0;
  float e = 1.0;
  vec2 eg = vec2(0.0);
  vec2 f = pos.xy - vec2(t);
  if (isTop) {
    q = pos.xy;
    T = vec3(1.0, 0.0, 0.0);
    B = vec3(0.0, 1.0, 0.0);
    nIn = UP;
    float h = top - 0.01;
    vec4 expo = vec4(
      heightAt(t + ivec2(-1, 0)) < h ? 1.0 : 0.0,
      heightAt(t + ivec2(1, 0)) < h ? 1.0 : 0.0,
      heightAt(t + ivec2(0, -1)) < h ? 1.0 : 0.0,
      heightAt(t + ivec2(0, 1)) < h ? 1.0 : 0.0
    );
    vec4 diag = vec4(
      expo.x + expo.z < 0.5 && heightAt(t + ivec2(-1, -1)) < h ? 1.0 : 0.0,
      expo.y + expo.z < 0.5 && heightAt(t + ivec2(1, -1)) < h ? 1.0 : 0.0,
      expo.x + expo.w < 0.5 && heightAt(t + ivec2(-1, 1)) < h ? 1.0 : 0.0,
      expo.y + expo.w < 0.5 && heightAt(t + ivec2(1, 1)) < h ? 1.0 : 0.0
    );
    const float k = 0.004;
    e = topEdge(f, expo, diag);
    eg = vec2(topEdge(f + vec2(k, 0.0), expo, diag) - e, topEdge(f + vec2(0.0, k), expo, diag) - e) / k;
  } else {
    bool alongY = abs(n.x) > 0.5;
    q = vec2(alongY ? pos.y : pos.x, z);
    T = alongY ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    B = UP;
    nIn = n;
    fu = q.x - (alongY ? float(t.y) : float(t.x));
  }
  int wm = ti.wallMat;
  // (Each part's program holds only its own solids' code: scene.ts scenePart sends it only those.)
  Mat m = matBase(vec3(0.0));
  if (wm == WALL_CRATE) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_CRATE)
    // One crate per tile (two stacked on a wall-height stack); a lid on top.
    float modH = top > 1.5 ? top * 0.5 : top;
    float stack = floor(z / modH);
    vec2 cq = isTop ? f.yx : vec2(fu, z - stack * modH);
    m = crateMat(cq, isTop ? vec2(1.0) : vec2(1.0, modH), nIn, isTop ? B : T, isTop ? T : B, fract(ti.variant * 7.0 + stack * 0.37));
#endif
  } else if (wm == WALL_SANDBAG) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_SANDBAG)
    // From above, the bags lie along the berm's run: the axis with more sandbags beside it (two tiles out
    // count half, so a berm two bags deep runs its long way to its very ends; walls beside it do not count).
    // The eight tiles through one bagAt in a loop the compiler keeps rolled (FXC inlines every call site: one copy,
    // not eight; the counts are halves and wholes, exact in any order), and only for a top: a face's bags lie as
    // its face runs.
    vec2 run = vec2(0.0);
    if (isTop) {
      for (int k = 0; k < 8 + LOOP_ZERO; k++) {
        int far = (k & 2) == 0 ? 1 : 2;
        int d = (k & 1) == 0 ? -far : far;
        float bag = bagAt(t + (k < 4 ? ivec2(d, 0) : ivec2(0, d))) * (far == 1 ? 1.0 : 0.5);
        run += k < 4 ? vec2(bag, 0.0) : vec2(0.0, bag);
      }
    }
    bool alongX = run.x >= run.y;
    vec2 sq = isTop ? (alongX ? q : q.yx) : q;
    vec3 sT = isTop ? (alongX ? T : B) : T;
    vec3 sB = isTop ? (alongX ? B : T) : B;
    m = sandbagSurface(sq, isTop ? 0.33 : 0.19, isTop ? 0.52 : 0.5, nIn, sT, sB);
#endif
  } else if (wm == WALL_METAL) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_METAL)
    if (isTop) m = metalTop(q, e, eg);
    else m = metalFace(q, n, T);
#endif
  } else if (wm == WALL_ROCK) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_ROCK)
    m = rockSurface(isTop, q, nIn, T, B, e, eg);
#endif
  } else if (wm == WALL_CONCRETE) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_CONCRETE)
    m = concreteSurface(isTop, q, nIn, T, B, e, eg);
#endif
  } else if (wm == WALL_HEDGE) {
#if HAS_PART(PART_WORKS) && !defined(NO_WALL_HEDGE)
    m = hedgeSurface(q, nIn, T, B, isTop ? e : 1.0);
#endif
  } else if (top < LOW_TOP) {
#if HAS_PART(PART_WORKS) && !defined(NO_LOW_RUBBLE)
    m = rubbleSurface(q * (isTop ? vec2(3.2) : vec2(3.2, 4.2)), nIn, T, B);
    if (isTop) m.n = normalize(m.n + vec3(-eg * (1.0 - smoothstep(0.0, 0.1, e)) * 0.8, 0.0));
#endif
  } else if (isTop) {
#if HAS_PART(PART_MASONRY)
    if (top > WALL_H + 0.1) m = roofMat(q, e, eg, (ti.flags & FLAG_TRIM) != 0, wm == WALL_PLASTER);
    else m = copingMat(q, e, eg);
#endif
  } else {
#if HAS_PART(PART_MASONRY)
    // Stone faces: lime plaster over ashlar, or bare ashlar.
    float bare = 1.0;
    float lip = 0.0;
    Mat pl = matBase(vec3(0.0));
#ifndef NO_WALL_PLASTER
    if (wm == WALL_PLASTER) pl = plasterFace(q, n, T, top, bare, lip);
#endif
    if (bare > 0.001) {
      Mat st = sandstoneFace(q, n, T, top);
      if (wm == WALL_PLASTER) m = mixMat(pl, st, bare);
      else m = st;
    } else {
      m = pl;
    }
#endif
  }
  if (!isTop) {
    // Where the face ends along its run: a convex corner (chipped), or a concave one (shadowed).
    ivec2 side = abs(n.x) > 0.5 ? ivec2(0, 1) : ivec2(1, 0);
    ivec2 front = ivec2(int(n.x), int(n.y));
    float corner = 9.0;
    float cornerSign = 0.0;
    float inner = 9.0;
    if (heightAt(t - side) < z) { corner = fu; cornerSign = -1.0; }
    else if (heightAt(t - side + front) >= z) inner = fu;
    if (heightAt(t + side) < z) { if (1.0 - fu < corner) { corner = 1.0 - fu; cornerSign = 1.0; } }
    else if (heightAt(t + side + front) >= z) inner = min(inner, 1.0 - fu);
    if ((wm == WALL_SANDSTONE || wm == WALL_PLASTER || wm == WALL_ROCK) && corner < 0.12) {
      float jag = (vnoise(q * 17.0) - 0.5) * 0.05 + (vnoise(q * 4.0) - 0.5) * 0.03;
      float b = 1.0 - smoothstep(0.0, 0.07, corner + jag);
      m.n = normalize(m.n + T * cornerSign * b * 1.1);
      m.albedo *= 1.0 - b * 0.12;
    }
    m.ao *= mix(0.58, 1.0, smoothstep(0.0, 0.9, z)) * mix(0.55, 1.0, smoothstep(0.0, 0.4, inner));
  }
  return m;
}

/** HOOK (M3): world decals over floors and roofs (premultiplied RGBA). */
void applyDecals(inout Mat m, vec2 p) {
  vec4 d = textureLod(uDecals, p / MAP_SIZE, 0.0) * gPlayMask;
  m.albedo = m.albedo * (1.0 - d.a) + d.rgb;
}

#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_MUD)
/**
 * How far the marks at p are pressed into mud (−) or heaped up out of it (+), from the decal map alone: a print's or a
 * rut's dark hollow is down, the pale lip squeezed out of it up. Blood (red) is a stain, neither.
 */
float mudRelief(vec2 p) {
  vec4 d = textureLod(uDecals, p / MAP_SIZE, 0.0);
  float stain = clamp((d.r - d.g) * 8.0 / max(d.a, 0.02) - 0.4, 0.0, 1.0);
  return (dot(d.rgb, vec3(0.3, 0.55, 0.15)) - 0.17 * d.a) * (1.0 - stain);
}

/**
 * Marks in mud are shaped, not only stained (client/systems/mud-marks.ts): the walls of a hollow and the lip round it
 * catch the light as the mud's own relief does, and water stands shining in the bottom of a deep one.
 */
void pressMud(inout Mat m, vec2 p) {
  const float e = 0.045;
  float c = mudRelief(p) * gPlayMask;
  vec2 g = vec2(mudRelief(p + vec2(e, 0.0)) - mudRelief(p - vec2(e, 0.0)), mudRelief(p + vec2(0.0, e)) - mudRelief(p - vec2(0.0, e))) * (gPlayMask / (2.0 * e));
  m.n = normalize(m.n - vec3(g * 0.55, 0.0));
  float pool = smoothstep(-0.05, -0.1, c);
  m.spec = mix(m.spec, 0.8, pool);
  m.gloss = mix(m.gloss, 180.0, pool);
}
#endif
`;
