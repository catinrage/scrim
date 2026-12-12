/** Joint-local tailoring shared by the soldier's body and head passes. Dimensions in body metres. */
export const SOLDIER_FIELD = /* glsl */ `
#if SEG(0) || SEG(1) || SEG(2) || SEG(4)
// Distances on a garment are softened by the pixel footprint. Keep broad panels at play
// scale but let stitching, nicks and individual threads disappear before they sparkle.
float trim(float d, float halfWidth) {
  return clamp(0.5 + (halfWidth - abs(d)) / gEdgePx, 0.0, min(1.0, 2.0 * halfWidth / gEdgePx));
}
float clothGrain(vec2 p) {
  return 1.0 + (hashF(p * 510.0) - 0.5) * 0.52 * (1.0 - smoothstep(0.001, 0.005, bodyPx()));
}

// A rounded case, with flat panels and rolled edges. Project the inset box onto the three
// screen normals perpendicular to its edges for coverage. Start at the outer slab and
// correct the height at the bevel using the distance to the inset box. q is in metres.
Hit fieldCase(vec3 centre, mat3 axes, vec3 size, float bevel, float px) {
  vec3 o = (rO - centre) * axes;
  vec3 d = rD * axes;
  vec3 v = abs(d);
  vec3 core = size - bevel;
  vec3 span = core.yzx * v.zxy + core.zxy * v.yzx;
  vec3 sep = (abs(cross(o, d)) - span) / max(length(d) * vec3(0.0001), sqrt(v.yzx * v.yzx + v.zxy * v.zxy));
  float dist = max(max(sep.x, sep.y), sep.z) - bevel;
  // Test the diagonal at a corner as well. The three side tests alone would
  // leave the outline square even where the normal had already turned.
  vec3 mid = o - d * (dot(o, d) / dot(d, d));
  vec3 corner = mid - clamp(mid, -core, core);
  vec3 outDir = corner - d * (dot(corner, d) / dot(d, d));
  float diagonal = length(outDir) > 1e-6 ? (dot(outDir, mid) - dot(abs(outDir), core)) / length(outDir) : -1.0;
  dist = max(dist, diagonal - bevel);
  edge(dist);
  Hit h;
  h.a = cover(dist, px);
  h.s = 0.0;
  if (h.a < 0.002) return h;
  vec3 front = (size - o * sign(d)) / max(v, vec3(0.00001));
  h.z = min(min(front.x, front.y), front.z);
  vec3 p = o + d * h.z;
  vec3 delta = p - clamp(p, -core, core);
  h.z -= max(0.0, length(delta) - bevel) / max(0.3, dot(normalize(delta), d));
  h.q = o + d * h.z;
  h.n = axes * normalize(h.q - clamp(h.q, -core, core) + d * 1e-6);
  return h;
}

// Longitudinal coordinate at the actual visible point, including the end caps.
// Near-vertical limbs can otherwise protrude right through the shoulder or cuff.
void fitSleeve(inout Hit h, vec3 a, vec3 b, float ra, float rb) {
  vec3 bone = b - a;
  float len = max(0.001, length(bone));
  vec3 axis = bone / len;
  vec3 w = rO - a;
  float along = dot(w, axis);
  float slope = dot(rD, axis);
  vec3 o = w - axis * along;
  vec3 d = rD - axis * slope;
  float taper = (rb - ra) / len;
  float r = ra + taper * along;
  float dr = taper * slope;
  float A = dot(d, d) - dr * dr;
  float B = dot(o, d) - dr * r;
  float disc = B * B - A * (dot(o, o) - r * r);
  float t = (sqrt(max(0.0, disc)) - B) / max(A, 1e-7);
  float y = along + t * slope;
  if (A < 1e-6 || y < 0.0 || y > len || disc < 0.0) {
    bool end = A < 1e-6 ? slope > 0.0 : y > len;
    vec3 c = end ? b : a;
    float radius = end ? rb : ra;
    float mid = dot(c - rO, rD) / dot(rD, rD);
    vec3 q = rayAt(mid) - c;
    t = mid + sqrt(max(0.0, radius * radius - dot(q, q)) / dot(rD, rD));
  }
  h.z = t;
  h.s = clamp((along + slope * t) / len, 0.0, 1.0);
  h.q = rayAt(t) - mix(a, b, h.s);
  h.n = normalize(h.q + axis * 1e-6);
}

// Long irregular folds catch light along the outer seams. Shorter wrinkles bunch at
// the joints. The sleeve's across direction follows the pose, even while turning.
vec3 fatigues(inout Hit h, vec3 a, vec3 b, vec3 across, vec3 base, bool cuff, bool bare) {
  vec3 axis = normalize(b - a + vec3(0.0, 0.0, 1e-5));
  float u = dot(h.q, across);
  float t = h.s;
  float v = t * length(b - a);
  float fine = 1.0 - smoothstep(0.003, 0.015, bodyPx());
  float folds = v * 97.0 + u * 36.0 + 1.8 * sin(v * 41.0 - u * 65.0);
  float roll = sin(folds) + 0.48 * sin(1.87 * folds + u * 51.0);
  float strength = bare ? 0.0 : fine * smoothstep(0.0, 0.1, t) * (0.56 + 0.55 * abs(2.0 * t - 1.0));
  h.n = normalize(h.n + strength * (axis * cos(folds) * 0.55 + across * sin(roll) * 0.21));
  vec3 col = base * (0.94 + roll * strength * 0.24) * clothGrain(vec2(u, v));
  if (!bare) {
    float seam = abs(u + 0.008 + 0.009 * sin(16.0 * v));
    col *= 1.0 - 0.42 * trim(seam, 0.002) + 0.27 * trim(seam - 0.004, 0.001);
  }
  if (cuff) {
    float wrist = smoothstep(0.69, 0.74, t);
    float piping = trim(abs(t - 0.835) * 0.3 - 0.025, 0.003);
    float tab = trim(u, 0.019) * trim((t - 0.83) * 0.3, 0.016);
    vec3 band = mix(GLOVE * 0.36, GLOVE * 1.22, tab);
    col = mix(col, band * (1.0 + 1.1 * piping), wrist);
  }
  return col;
}
#endif

#if SEG(0)
// A leather satchel or nylon patrol pack. The padded lid and outside pocket
// have independent heights, so they overlap correctly as the spine pitches.
void fieldPack(inout Surf s, vec3 chest, mat3 frame, float px, float fallen) {
  bool leather = PACK_STYLE == PACK_SATCHEL;
  bool large = PACK_STYLE == PACK_RUCK;
  bool roll = large || PACK_STYLE == PACK_BEDROLL;
  float width = large ? 0.177 : (leather ? 0.148 : 0.159);
  float top = large ? 0.19 : (leather ? 0.13 : 0.163);
  vec3 base = chest - frame[0] * (large ? 0.194 : 0.177);
  for (int i = 0; i < (leather ? 2 : 4) + LOOP_ZERO; ++i) {
    vec3 offset = i == 0 ? vec3(0, 0, -0.01) : i == 1 ? vec3(-0.02, 0, top)
                  : vec3(-0.026, (i == 2 ? 1.0 : -1.0) * width, 0.0);
    vec3 size = i == 0 ? vec3(0.094, width, top + 0.015)
              : i == 1 ? vec3(0.088, width, 0.043) : vec3(0.06,0.037,0.132);
    Hit h = fieldCase(base + frame * offset, frame, size, i == 0 ? 0.056 : 0.028, px);
    if (h.a < 0.002) continue;
    vec3 p = h.q;
    float y = abs(p.y);
    float strip = y - width * 0.63;
    float hem = max(abs(p.x) - size.x, y - size.y);
    float material = clothGrain(p.xy + vec2(p.z, 0.0));
    vec3 c = PACK * (i == 1 ? 1.23 : 0.81);
    float shine = 0.07;
    float id = 0.0;
    if (i < 2) {
      // A leather flap curls over the satchel. On nylon, a two-way zip with
      // exposed teeth crosses the lid, turning down each side.
      float line = i == 1 ? p.x + 0.018 : p.z - 0.048;
      float zip = trim(line, 0.008);
      if (leather) {
        c *= 0.84 + 0.34 * vnoise(p.xy * 42.0);
        c *= 1.0 - 0.56 * trim(hem + 0.011, 0.003) + 0.46 * trim(hem + 0.016, 0.0015);
        shine = 0.15;
      } else {
        c *= 1.0 - 0.75 * zip + trim(line, 0.003) * (0.65 + 0.4 * cos(p.y * 790.0));
        c *= 1.0 - 0.52 * trim(hem + 0.016, 0.004);
        id = trim(p.x - 0.018, 0.024) * trim(y, 0.063) * (roll || i != 1 ? 0.0 : 1.0);
        c = mix(c, TEAM * (1.0 - 0.5 * trim(y - 0.052, 0.003)), id);
      }
      float strap = trim(strip, 0.02);
      c *= 1.0 - 0.61 * trim(strip, 0.026);
      c = mix(c, STRAP * (0.75 + 0.64 * trim(abs(strip) - 0.014, 0.0018)), strap);
      float slider = max(abs(strip) - 0.021, abs(p.x + 0.034) - 0.019);
      float metal = trim(slider, 0.004) + trim(length(vec2(strip, p.x - 0.018)), 0.005);
      c = mix(c, leather ? vec3(0.31, 0.185, 0.068) : vec3(0.125, 0.129, 0.116), metal);
      shine += metal * 0.68;
    } else {
      c *= 1.0 - trim(p.x, 0.015) * 0.66 + trim(hem + 0.01, 0.002) * 0.5;
    }
    float fold = sin(p.y * 115.0 + 1.7 * cos(p.x * 80.0));
    h.n = normalize(h.n + frame[1] * (fold * 0.14));
    c *= 0.94 + 0.1 * fold;
    float shade = 0.55 + 0.45 * smoothstep(0.0, 0.086, -p.x);
    layHit(s, h, c * material * shade * bodyAO(h.z, fallen), TEAM_EMI * id, shine, 32.0);
  }
}

// Both kinds of pack carry the same bedroll. Fit it to the height of the lid.
void packRoll(inout Surf s, vec3 chest, vec3 F, vec3 R, vec3 U, float px, float fallen) {
  bool large = PACK_STYLE == PACK_RUCK;
  if (!large && PACK_STYLE != PACK_BEDROLL) return;
  vec2 at = large ? vec2(0.2, 0.23) : vec2(0.19, 0.14);
  if (FIELD_KIT) at = large ? vec2(0.219, 0.256) : vec2(0.202, 0.229);
  vec3 top = chest - F * at.x + U * at.y;
  vec3 end = R * (large ? 0.17 : 0.21);
  vec3 mat = large ? (TORSO_STYLE == TORSO_PARKA ? CAMO_B : VEST * 1.2) : GEAR;
  bedroll(s, top - end, top + end, large ? 0.05 : 0.055, mat, px, fallen);
}

#endif

#if SEG(2)
// A fitted yoke with a bound edge, embroidered team tabs and twin rank stripes.
// Both caps turn with the chest. The inside edge falls into the carrier's shadow.
void fieldShoulders(inout Surf s, vec3 left, vec3 right, mat3 frame, bool heavy, float px, float fallen) {
  for (int i = 0; i < 2 + LOOP_ZERO; ++i) {
    float side = i == 0 ? -1.0 : 1.0;
    vec3 centre = (i == 0 ? left : right) + frame[1] * side * 0.006;
    vec3 extent = heavy ? vec3(0.125, 0.094, 0.109) : vec3(0.103, 0.082, 0.095);
    Hit h = ellipsoid(centre, frame[0], frame[1], frame[2], extent, px);
    if (h.a < 0.002) continue;
    vec2 p = h.q.xy * extent.xy;
    p.y *= side;
    float rim = max(abs(p.x) - 0.067, abs(p.y - 0.009) - 0.055);
    float badge = cover(rim, px) * PATCH;
    float close = 1.0 - smoothstep(0.003, 0.015, px);
    float stitch = trim(rim + 0.007, 0.0015);
    float chevron = abs(p.y - 0.021 + abs(p.x) * 0.44);
    float ink = trim(chevron - 0.012, 0.005) * trim(p.x, 0.034);
    vec3 under = heavy ? VEST : CLOTH * SLEEVE;
    vec3 c = mix(under * 1.5, under * 0.28, trim(rim, 0.006));
    c = mix(c, TEAM * (0.65 + 0.5 * stitch), badge);
    c = mix(c, vec3(0.76, 0.72, 0.59), ink * badge * 0.66 * close);
    float ridge = trim(rim - 0.01, 0.003);
    c *= (1.0 + ridge) * clothGrain(p) * smoothstep(-0.102, -0.02, p.y);
    layHit(s, h, c * bodyAO(h.z, fallen), TEAM_EMI * badge, heavy ? 0.26 : 0.055, 22.0);
  }
}

// Two padded risers over the clavicles, with dark sliders and worn metal catches.
// Three gusseted pockets across the chest leave the bandolier and hoodie clear.
void harness(inout Surf s, vec3 chest, mat3 frame, float px, float fallen) {
  bool pockets = TORSO_STYLE != TORSO_BANDOLIER;
  if (TORSO_STYLE == TORSO_HOODIE) return;
  for (int i = 0; i < (pockets ? 5 : 2) + LOOP_ZERO; ++i) {
    bool strap = i < 2;
    float side = i == 0 ? -1.0 : 1.0;
    vec3 offset = strap ? vec3(-0.012, side * 0.122, TORSO_R.z - 0.05)
                        : vec3(TORSO_R.x - 0.003, float(i - 3) * 0.091, 0.012);
    vec3 size = strap ? vec3(0.121, 0.037, 0.05) : vec3(0.045, 0.044, 0.106);
    Hit h = fieldCase(chest + frame * offset, frame, size, strap ? 0.026 : 0.015, px);
    if (h.a < 0.002) continue;
    vec3 p = h.q;
    vec3 c = strap ? STRAP * 1.25 : VEST * 1.44;
    float seam = abs(p.y) - size.y + 0.009;
    c *= (0.48 + 0.52 * smoothstep(-0.002, 0.012, -seam) + 0.56 * trim(seam, 0.0018)) * clothGrain(p.xy + p.z);
    float band = trim(p.y, strap ? 0.017 : 0.012);
    c = mix(c, STRAP * 0.52, band);
    float buckle = max(abs(p.x + 0.053) - 0.022, abs(p.y) - 0.024);
    float metal = strap ? trim(buckle, 0.004) : trim(length(p.yz - vec2(0.0, 0.043)), 0.007);
    if (strap) {
      c *= 1.0 - 0.64 * trim(buckle, 0.009);
      c *= 1.0 + 0.22 * sin(p.x * 880.0) * (1.0 - smoothstep(0.001, 0.004, px));
    } else {
      c *= 1.0 - 0.65 * trim(p.z - 0.021 + abs(p.y) * 0.33, 0.004);
    }
    c = mix(c, vec3(0.16, 0.145, 0.105), metal);
    layHit(s, h, c * bodyAO(h.z, fallen), vec3(0.0), 0.07 + metal * 0.65, 36.0);
  }
}
#endif

#if SEG(4)
// Closed gloves along the forearm. The four padded fingers curl towards the palm,
// with the thumb crossing on the inside. Keep the span small enough for a bandage.
void fieldGloves(inout Surf s, vec3 elL, vec3 elR, vec3 haL, vec3 haR, mat3 frame, float px, float fallen) {
  for (int i = 0; i < 4 + LOOP_ZERO; ++i) {
    bool left = i < 2;
    bool thumb = i == 1 || i == 3;
    vec3 hand = left ? haL : haR;
    vec3 x = normalize(hand - (left ? elL : elR) + frame[0] * 1e-5);
    vec3 y = normalize(cross(frame[2], x) + frame[1] * 1e-4);
    vec3 z = cross(x, y);
    float side = left ? 1.0 : -1.0;
    vec3 centre = hand + (thumb ? (y * side + z) * 0.032 : z * 0.013);
    vec3 size = thumb ? vec3(0.038, 0.019, 0.018) : vec3(0.063, 0.046, 0.041);
    Hit g = ellipsoid(centre, x, y, z, size, px);
    if (g.a < 0.002) continue;
    vec3 c = GLOVE;
    float spec = 0.12;
    if (!thumb) {
      float u = g.q.y * 0.046 * side;
      float v = g.q.x * 0.063 + u * u * 9.0;
      float rib = cos(u * 314.16);
      float fingers = smoothstep(-0.018, 0.0, v);
      float pad = trim(v - 0.009, 0.017);
      c = GLOVE * (1.3 - 0.53 * pad) * clothGrain(vec2(u, v));
      c *= 1.0 - fingers * smoothstep(0.1, 0.95, rib) * 0.78;
      c *= 1.0 - 0.58 * trim(v + 0.027, 0.004);
      g.n = normalize(g.n - y * side * sin(u * 314.16) * fingers * 0.37);
      spec = 0.1 + pad * 0.18;
    }
    layHit(s, g, c * bodyAO(g.z, fallen), vec3(0.0), spec, 30.0);
  }
}
#endif
`;
