/**
 * Made ground (part of MATERIALS, world+light track; Dust Valley's roads and
 * yards): sun-bleached asphalt — patched, cracked in places, its aggregate
 * showing — with worn paint: an edge line wherever the asphalt meets other
 * ground, and a dashed centre line along the tiles the map flags as a road's
 * middle (TILE_FLAG.Lane on the two rows either side of it, or on the one row
 * it runs through); poured concrete in saw-cut slabs with oil stains and
 * hairline cracks; gravel — a bed of small mixed stones. Each has one call
 * site in floorMat() (materials.ts).
 * Requires HEADER, NOISE, SDF, WORLD and the helpers at the top of MATERIALS.
 */
import { FLOOR, TILE_FLAG } from "../../sim/map-types";

export const GROUND_MATERIALS = /* glsl */ `
#define FLOOR_ASPHALT ${FLOOR.asphalt}
#define FLAG_LANE ${TILE_FLAG.Lane}
#define FLAG_PAINT ${TILE_FLAG.Paint}
#define FLAG_BAY ${TILE_FLAG.Bay}

// ---------------------------------------------------------------- asphalt ---

/** Tile t as a road sees it: x — it is open asphalt; y — and a lane row (TILE_FLAG.Lane). */
bvec2 roadAt(ivec2 t) {
  Tile n = tileAt(t);
  bool asphalt = n.height <= 0.0 && n.floorMat == FLOOR_ASPHALT;
  return bvec2(asphalt, asphalt && (n.flags & FLAG_LANE) != 0);
}

/**
 * Paint on the asphalt at p (0..1): edge lines 0.35 m in from every side
 * that meets other ground, and the dashed centre line.
 */
float roadPaint(vec2 p, ivec2 t, int flags) {
  vec2 f = p - vec2(t);
  float paint = 0.0;
  const float IN = 0.35;
  const float HALF = 0.075;
  // The four tiles beside this one, each read once (FXC inlines every tile read: they were read fourteen times).
  bvec2 west = roadAt(t + ivec2(-1, 0));
  bvec2 east = roadAt(t + ivec2(1, 0));
  bvec2 north = roadAt(t + ivec2(0, -1));
  bvec2 south = roadAt(t + ivec2(0, 1));
  // Edge lines: solid, on the sides where the asphalt ends.
  if (!west.x) paint = max(paint, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(f.x - IN)));
  if (!east.x) paint = max(paint, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(1.0 - f.x - IN)));
  if (!north.x) paint = max(paint, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(f.y - IN)));
  if (!south.x) paint = max(paint, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(1.0 - f.y - IN)));
  if ((flags & FLAG_LANE) != 0) {
    // The centre line: on the side shared with the lane row across, or through this row's middle.
    bool acrossY = north.y || south.y;
    bool acrossX = west.y || east.y;
    // A road runs along x when its lane rows continue along x (and its centre is across y), and the other way round.
    bool alongX = west.y && east.y;
    bool alongY = north.y && south.y;
    float across = 9.0;
    float along = 0.0;
    if (alongX && !alongY) {
      along = p.x;
      across = acrossY ? (north.y ? f.y : 1.0 - f.y) : abs(f.y - 0.5);
    } else if (alongY && !alongX) {
      along = p.y;
      across = acrossX ? (west.y ? f.x : 1.0 - f.x) : abs(f.x - 0.5);
    }
    float dash = smoothstep(0.02, 0.12, fract(along / 6.0) * 6.0) * (1.0 - smoothstep(3.0, 3.1, fract(along / 6.0) * 6.0));
    paint = max(paint, (1.0 - smoothstep(0.06, 0.09, across)) * dash);
  }
  // Worn: scuffed away in the wheel paths and in patches, the grains showing through.
  float wear = smoothstep(0.25, 0.7, vnoise(p * 1.7) * 0.6 + vnoise(p * 9.0) * 0.4);
  return paint * mix(0.9, 0.35, wear) * (0.75 + 0.25 * hash1(ivec2(floor(p * 40.0))));
}

Mat asphaltMat(vec2 p, ivec2 t, Tile ti) {
  vec3 b1 = vnoiseD(p * 3.1);
  vec3 b2 = vnoiseD(p * 11.0 + 5.0);
  vec3 c = mix(vec3(0.105, 0.1, 0.095), vec3(0.17, 0.16, 0.15), smoothstep(0.2, 0.85, vnoise(p * 0.21) * 0.6 + vnoise(p * 0.8) * 0.4));
  // Patches of newer, darker asphalt: a few irregular cells, their edges ragged.
  vec3 pv = voronoi(p * 0.19 + 3.7);
  float patchEdge = pv.y + (vnoise(p * 2.3) - 0.5) * 0.12;
  float inPatch = step(0.86, pv.z) * smoothstep(0.08, 0.12, patchEdge);
  c = mix(c, c * 0.62, inPatch);
  // Aggregate: pale stones in the black, a fine speckle.
  float agg = hash1(ivec2(floor(p * 70.0)));
  c *= agg > 0.9 ? 1.35 : (agg < 0.05 ? 0.7 : 1.0);
  c *= 0.92 + 0.12 * b2.x;
  // Cracks: a net of them in some stretches (alligator cracking), sand gathered in them.
  vec3 v = voronoi(p * 1.9 + b1.x * 0.5);
  float crackMask = smoothstep(0.55, 0.8, vnoise(p * 0.3 + 2.0)) * (1.0 - inPatch);
  float crack = (1.0 - smoothstep(0.012, 0.03, v.y)) * crackMask;
  c = mix(c, vec3(0.5, 0.4, 0.3), crack * 0.55);
  // Paint.
  float paint = roadPaint(p, t, ti.flags);
  c = mix(c, vec3(0.82, 0.8, 0.72), paint);
  Mat m = matBase(c);
  m.n = normalize(vec3(-(b1.yz * 0.006 + b2.yz * 0.004), 1.0));
  m.spec = 0.05 + paint * 0.05;
  m.gloss = 16.0;
  m.ao = 1.0 - crack * 0.25;
  return m;
}

// ------------------------------------------------------------------ paint ---

/** Is tile t open ground inside a bay? (The tile read alone, not all of tileAt: FXC inlines every call.) */
bool bayAt(ivec2 t) {
  if (t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y)) return false;
  vec4 v = texelFetch(uTiles, t, 0);
  return v.r * 255.0 + 0.5 < 1.0 && (int(v.a * 255.0 + 0.5) & FLAG_BAY) != 0;
}

/**
 * Paint on made ground: a painted tile (FLAG_PAINT) white all over; a bay
 * (FLAG_BAY) a yellow line 0.15 m in from every side where the bay ends.
 * Worn, scuffed and faded in patches.
 */
void applyPaint(inout Mat m, vec2 p, ivec2 t, int flags) {
  vec2 f = p - vec2(t);
  float white = (flags & FLAG_PAINT) != 0 ? 1.0 : 0.0;
  float yellow = 0.0;
  if ((flags & FLAG_BAY) != 0) {
    const float IN = 0.18;
    const float HALF = 0.065;
    if (!bayAt(t + ivec2(-1, 0))) yellow = max(yellow, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(f.x - IN)));
    if (!bayAt(t + ivec2(1, 0))) yellow = max(yellow, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(1.0 - f.x - IN)));
    if (!bayAt(t + ivec2(0, -1))) yellow = max(yellow, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(f.y - IN)));
    if (!bayAt(t + ivec2(0, 1))) yellow = max(yellow, 1.0 - smoothstep(HALF - 0.02, HALF + 0.01, abs(1.0 - f.y - IN)));
  }
  float wear = smoothstep(0.3, 0.75, vnoise(p * 1.3 + 4.0) * 0.6 + vnoise(p * 7.0) * 0.4);
  float grain = 0.75 + 0.25 * hash1(ivec2(floor(p * 36.0)));
  float k = mix(0.95, 0.55, wear) * grain;
  m.albedo = mix(m.albedo, vec3(0.86, 0.84, 0.77), white * k);
  m.albedo = mix(m.albedo, vec3(0.86, 0.62, 0.1), yellow * k);
  m.spec = max(m.spec, 0.06 * max(white, yellow));
}

// --------------------------------------------------------------- concrete ---

/** Poured concrete: 3 m slabs between saw cuts, trowel marks, stains, a hairline crack now and then. */
Mat concreteMat(vec2 p) {
  const float SLAB = 3.0;
  vec2 s = p / SLAB;
  vec2 cell = floor(s);
  vec2 f = fract(s);
  float id = hash1(ivec2(cell) + ivec2(41, 7));
  float joint = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * SLAB;
  vec3 c = mix(vec3(0.56, 0.54, 0.5), vec3(0.66, 0.64, 0.6), id) * (0.93 + 0.1 * vnoise(p * 0.7 + id * 9.0));
  c *= 0.96 + 0.06 * (vnoise(p * 6.0) - 0.5) + 0.03 * (hash1(ivec2(floor(p * 55.0))) - 0.5);
  // Oil and water stains, darker toward some slabs' middles.
  float stain = smoothstep(0.55, 0.85, vnoise(p * 0.5 + id * 4.0)) * smoothstep(0.3, 0.7, vnoise(p * 2.2));
  c *= 1.0 - stain * 0.28;
  // Saw-cut joints, dark and thin, with sand in them.
  float cut = 1.0 - smoothstep(0.012, 0.028, joint);
  c = mix(c, vec3(0.3, 0.27, 0.24), cut * 0.8);
  // A hairline crack across a few slabs.
  float crack = 0.0;
  if (id > 0.7) {
    vec2 q = p * 0.8 + id * 11.0;
    q += vec2(vnoise(q * 1.5), vnoise(q * 1.5 + 3.3)) * 0.5;
    crack = (1.0 - smoothstep(0.0, 0.008, abs(vnoise(q) - 0.5) * 1.2)) * smoothstep(0.05, 0.2, joint);
    c *= 1.0 - crack * 0.22;
  }
  Mat m = matBase(c);
  vec3 g = vnoiseD(p * 8.0);
  m.n = normalize(vec3(-g.yz * 0.004, 1.0));
  m.spec = 0.06;
  m.gloss = 18.0;
  m.ao = 1.0 - cut * 0.3;
  return m;
}

// ----------------------------------------------------------------- gravel ---

/** Gravel: small stones of mixed colour packed on earth, each a little dome. */
Mat gravelMat(vec2 p) {
  vec3 v = voronoi(p * 7.0);
  float id = v.z;
  vec3 stone = mix(vec3(0.6, 0.54, 0.47), vec3(0.72, 0.65, 0.56), fract(id * 3.7));
  stone = mix(stone, vec3(0.5, 0.48, 0.45), step(0.74, fract(id * 11.0)) * 0.7);
  stone = mix(stone, vec3(0.64, 0.47, 0.34), step(0.9, fract(id * 23.0)) * 0.7);
  float gap = 1.0 - smoothstep(0.03, 0.12, v.y);
  vec3 c = mix(stone * (0.94 + 0.1 * vnoise(p * 21.0)), vec3(0.5, 0.41, 0.31), gap * 0.8);
  // Broad variation: packed ruts and loose patches, a drift of sand here and there.
  c *= 0.9 + 0.14 * vnoise(p * 0.6);
  c = mix(c, vec3(0.8, 0.64, 0.44), smoothstep(0.62, 0.85, vnoise(p * 0.35 + 8.0)) * 0.5);
  vec3 g = vnoiseD(p * 7.0);
  Mat m = matBase(c);
  m.n = normalize(vec3(-g.yz * 0.012 * (1.0 - gap), 1.0));
  m.spec = 0.05;
  m.gloss = 14.0;
  m.ao = 1.0 - gap * 0.35;
  return m;
}
`;
