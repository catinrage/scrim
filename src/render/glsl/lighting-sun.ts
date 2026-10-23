/**
 * The sun's shadow (part of LIGHTING, world+light track).
 *
 * sunMarch(): exact shadows from the tile height field. From the shaded
 * point a ray climbs toward the sun and is walked tile by tile until it rises
 * above the tallest solid; a tile whose top (or whose roof, for covered
 * tiles) is above the ray where it enters blocks it. At most SUN_STEPS steps:
 * each goes at least to the next tile, and further when the wall-distance
 * field says nothing tall enough is near, so at 22° a floor point clears the
 * 7.4 m to a 3 m roof in a handful of steps over open sand. Soft edges: the
 * same field gives, at fixed fractions of the climb, how close the ray passes
 * to anything that could block it (a 3D clearance, see sunClearance); the
 * penumbra widens with distance from the occluder (clearance / distance), and
 * inside the shadow the depth of the block below the ray softens the other
 * half. Two blocks that touch only at a corner leave no gap: a ray passing
 * between them is stopped (no sliver of sun through the seam).
 *
 * casterShadow(): props that stand above the floor (palm trunks and crowns,
 * barrels, the well, lamp posts) as analytic shapes from the frame block
 * (uWorld.x casters, uCasterA/B), so a palm's canopy falls on the sand frond
 * for frond, on walls and bodies alike: those its cell of the view lists
 * (uCasterGrid, uCasterBins: render/caster-bins.ts), however wide the view.
 *
 * Requires HEADER, NOISE, WORLD, PALM and the helpers at the top of LIGHTING.
 */
import { TILE_FLAG } from "../../sim/map-types";

export const SUN = /* glsl */ `
#define SUN_STEPS 10
#define SUN_SOFT_SAMPLES 7
#define SUN_TAIL_SAMPLES 3
#define FLAG_COVERED_L ${TILE_FLAG.Covered}

/**
 * How far (m) a point at height z is from anything that could block the sun
 * there: a lower bound on the 3D distance, from the horizontal distance to
 * each height class of solid (and to covered roofs), or the height above it.
 */
float sunClearance(vec2 p, float z) {
  vec4 w = wallDistAt(p) * WALLDIST_MAX;
  float roofD = max(w.a - WALLDIST_MAX * 0.5, 0.0) * 2.0;
  return min(
    min(max(w.r, z - LOW_H), max(w.g, z - WALL_H)),
    min(max(w.b, z - TALL_H), max(roofD, z - ROOF_H))
  );
}

/**
 * Horizontal distance (m) the ray at height z can travel from p without
 * meeting anything that could still block it: only solids (and roofs) taller
 * than z matter, and as the ray climbs that set only shrinks.
 */
float sunSkip(vec2 p, float z) {
  vec4 w = wallDistAt(p) * WALLDIST_MAX;
  float roofD = z < ROOF_H ? max(w.a - WALLDIST_MAX * 0.5, 0.0) * 2.0 : 9.0;
  float solid = z < LOW_H ? w.r : (z < WALL_H ? w.g : w.b);
  return min(solid, roofD);
}

/**
 * The height that blocks the sun over tile t: its solid's top, or its roof's (a covered tile). The tile read alone,
 * not all of tileAt: the march reads three tiles a step (FXC inlines every call).
 */
float sunBlockAt(ivec2 t) {
  bool outside = t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y);
  vec4 v = texelFetch(uTiles, clamp(t, ivec2(0), ivec2(MAP_SIZE) - 1), 0);
  float h = outside ? MAX_H : floor(v.r * 255.0 + 0.5) / HEIGHT_UNITS;
  // (Outside the map a tile keeps only its parapet trim: never a roof.)
  return !outside && (int(v.a * 255.0 + 0.5) & FLAG_COVERED_L) != 0 ? max(h, ROOF_H) : h;
}

/** 0..1 sun reaching P through the tile height field (1 = fully lit). */
float sunMarch(vec3 P) {
  vec3 L = uSunDir.xyz;
  if (L.z < 0.02) return 0.0;
  float lh = length(L.xy);
  if (lh < 1e-4) return 1.0;
  vec2 d = L.xy / lh;
  float slope = L.z / lh;
  float sMax = (TALL_H + 0.02 - P.z) / slope;
  if (sMax <= 0.0) return 1.0;
  float pen = max(uSunCol.w, 0.005);
  // 1. Exact: visit every tile under the ray that could block it. Each step
  //    goes at least to the next tile, and further when the distance field
  //    says nothing tall enough is near (open sand clears in a few steps).
  float vis = 1.0;
  float s = 0.0;
  bool done = false;
  for (int i = 0; i < SUN_STEPS + LOOP_ZERO; i++) {
    if (s >= sMax) { done = true; break; }
    vec2 q = P.xy + d * s;
    float z = P.z + s * slope;
    vec2 cell = floor(q + d * 1e-4);
    float h = sunBlockAt(ivec2(cell));
    vec2 f = q - cell;
    float tx = d.x > 1e-5 ? (1.0 - f.x) / d.x : (d.x < -1e-5 ? f.x / -d.x : 1e9);
    float ty = d.y > 1e-5 ? (1.0 - f.y) / d.y : (d.y < -1e-5 ? f.y / -d.y : 1e9);
    float exitS = min(tx, ty);
    float blur = pen * s + 0.02;
    if (h > z) {
      // The ray runs into the side of this block. Umbra, except where it only
      // grazes it: under the top edge by a little, or across a corner.
      float depth = min(h - z, exitS * 0.7);
      vis = min(vis, clamp(0.5 - depth / blur * 0.5, 0.0, 1.0));
      if (vis <= 0.001) return 0.0;
    }
    // Leaving the tile close to a corner: when both tiles beside that corner
    // stand above the ray, it cannot slip between two blocks that touch only
    // at the corner (each alone would pass for a soft graze).
    if (abs(tx - ty) < blur * 1.6 + 0.02) {
      float zc = z + exitS * slope;
      ivec2 ic = ivec2(cell);
      float hx = sunBlockAt(ic + ivec2(d.x > 0.0 ? 1 : -1, 0));
      float hy = sunBlockAt(ic + ivec2(0, d.y > 0.0 ? 1 : -1));
      if (min(hx, hy) > zc) return 0.0;
    }
    s += max(exitS + 1e-3, sunSkip(q, z) - 0.06);
  }
  // 2. Soft: how close the ray passes to anything, sampled at fixed fractions of
  //    its climb (denser near the start, where penumbrae are narrow), so the
  //    edge moves smoothly from pixel to pixel instead of with the tile grid.
  // 3. If the steps ran out before the ray cleared the roofs (a cluttered spot
  //    under a low sun), the last samples cover the rest of the climb: the
  //    clearance turns negative inside a roof, so it still casts, softly.
  float walked = done ? sMax : min(s, sMax);
  int samples = SUN_SOFT_SAMPLES + (done ? 0 : SUN_TAIL_SAMPLES);
  for (int k = 0; k < samples + LOOP_ZERO; k++) {
    float sk;
    if (k < SUN_SOFT_SAMPLES) {
      float fr = (float(k) + 0.6) / float(SUN_SOFT_SAMPLES);
      sk = walked * fr * fr;
    } else {
      sk = mix(walked, sMax, (float(k - SUN_SOFT_SAMPLES) + 0.5) / float(SUN_TAIL_SAMPLES));
    }
    if (sk < 0.03) continue;
    float c = sunClearance(P.xy + d * sk, P.z + sk * slope);
    vis = min(vis, clamp(0.5 + c / (pen * sk + 0.02) * 0.5, 0.0, 1.0));
  }
  return vis * vis * (3.0 - 2.0 * vis);
}

/** A prop shading itself sets this to its base, so its own caster does not shadow it. */
vec2 gSkipCaster = vec2(-1e4);

/** Shadows of the props in the frame's caster list (1 = unshadowed). */
float casterShadow(vec3 P) {
  int n = min(int(uWorld.x), MAX_CASTERS);
  vec3 L = uSunDir.xyz;
  if (n == 0 || L.z < 0.02) return 1.0;
  vec2 lh = L.xy / L.z;
  float lhLen = length(lh);
  float pen = max(uSunCol.w, 0.005);
  // The casters whose shadow can fall in this point's cell of the view (render/caster-bins.ts).
  ivec2 cell = clamp(ivec2(floor((P.xy - uCasterGrid.xy) / uCasterGrid.zw)), ivec2(0), ivec2(CASTER_GRID_W - 1, CASTER_GRID_H - 1));
  vec4 bin = uCasterBins[cell.y * CASTER_GRID_W + cell.x];
  float vis = 1.0;
  for (int s = 0; s < CASTER_BIN_SLOTS; s++) {
    // Its float by a lane select, not a variable index (tests/shader-dynamic-index.test.ts: ANGLE's D3D11 backend).
    float three = dot(bin, vec4(equal(ivec4(s / 3), ivec4(0, 1, 2, 3))));
    int i = (int(three + 0.5) >> (7 * (s % 3))) & 127;
    if (i >= CASTER_NONE || i >= n) break;
    vec4 A = uCasterA[i];
    vec4 B = uCasterB[i];
    if (distance(A.xy, gSkipCaster) < 0.01) continue;
    float rise = A.z - P.z;
    if (rise <= 0.0) continue;
    bool palm = B.x > 0.5;
    // Quick reject: P must lie within reach of the shadow the prop throws.
    vec2 toBase = P.xy - A.xy;
    vec2 tip = -lh * A.z;
    float along = clamp(dot(toBase, tip) / max(dot(tip, tip), 1e-6), 0.0, 1.0);
    float reach = (palm ? B.z + 1.0 : A.w) + 0.3 + pen * A.z * lhLen;
    if (length(toBase - tip * along) > reach) continue;
    // The body: a vertical cylinder (a palm's trunk leans toward its crown).
    vec2 top = palm ? palmCrownAt(A.xy, B.y, B.w) : A.xy;
    float bodyTop = palm ? A.z - 0.25 : A.z;
    if (bodyTop > P.z) {
      vec2 lean = (top - A.xy) / max(A.z, 0.1);
      vec2 d0 = A.xy + lean * P.z - P.xy;
      vec2 v = lean - lh;
      float r = clamp(-dot(d0, v) / max(dot(v, v), 1e-6), 0.0, bodyTop - P.z);
      float dist = length(d0 + v * r);
      float radius = palm ? A.w * (1.0 - 0.35 * (P.z + r) / A.z) : A.w;
      float soft = 0.015 + pen * r * lhLen;
      vis *= mix(0.06, 1.0, smoothstep(radius - soft, radius + soft, dist));
    }
    if (palm) {
      // The crown, where the ray crosses its height (the fronds droop a little).
      float cz = A.z - 0.15;
      float cr = cz - P.z;
      if (cr > 0.0) {
        vec2 q = P.xy + lh * cr - top;
        if (dot(q, q) < B.z * B.z) {
          float blur = 0.02 + pen * cr * lhLen;
          vis *= 1.0 - palmCrown(q, B.z, B.y, B.w, blur) * 0.93;
        }
      }
    }
  }
  return vis;
}

/** Sun visibility 0..1 at a surface point: roofs, the height field, then props. */
float sunShadow(vec3 pos, vec3 n) {
  float open = 1.0 - roofAt(pos, n);
  if (open <= 0.001) return 0.0;
  vec3 P = pos + n * 0.02;
  float v = sunMarch(P);
  if (v <= 0.001) return 0.0;
  return open * v * casterShadow(P);
}
`;
