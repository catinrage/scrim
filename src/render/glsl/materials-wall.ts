/**
 * Wall materials (part of MATERIALS, world+light track): sandstone ashlar
 * with lime mortar, honeycomb weathering, a sand-splashed footing and rain
 * streaks; lime plaster with roof-beam ends, falling away in patches (the
 * dispatcher shows the ashlar there); wooden crates (frame, brace, planks,
 * nails, a stencil); sandbags; rough fieldstone; corrugated metal.
 *
 * Surfaces take (q: coordinates on the surface in metres, nIn: its normal,
 * T and B: the directions q.x and q.y run in), so a crate or a sandbag is one
 * function for its sides and its top. Each has a single call site in
 * solidMat() (materials.ts) and runs its finite differences in a loop.
 * Requires HEADER, NOISE, SDF, WORLD and the helpers at the top of MATERIALS.
 */
export const WALL_MATERIALS = /* glsl */ `
const vec3 UP = vec3(0.0, 0.0, 1.0);

// -------------------------------------------------------------- sandstone ---

/** Ashlar courses: blocks proud of recessed joints with chipped, irregular edges. info: joint distance (m), block id. */
float ashlarH(vec2 uv, out vec2 info) {
  const float course = 0.44;
  float row = floor(uv.y / course);
  float fz = uv.y / course - row;
  float len = 0.72 + 0.34 * hash1(ivec2(int(row) + 3, 17));
  float bu = uv.x / len + hash1(ivec2(int(row), 91)) + row * 0.5;
  float bi = floor(bu);
  float fu = bu - bi;
  float id = hash1(ivec2(int(bi), int(row)) + ivec2(71, 5));
  float j = min(min(fu, 1.0 - fu) * len, min(fz, 1.0 - fz) * course);
  j += (vnoise(uv * 21.0) - 0.5) * 0.014 + (vnoise(uv * 5.0 + id * 9.0) - 0.5) * 0.02;
  info = vec2(j, id);
  return smoothstep(0.004, 0.04, j) * (0.02 + id * 0.012) + vnoise(uv * 6.0 + id * 3.0) * 0.006;
}

Mat sandstoneFace(vec2 uv, vec3 n, vec3 T, float top) {
  const float k = 0.004;
  float hs[3];
  vec2 info = vec2(0.0);
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    vec2 o = i == 1 ? vec2(k, 0.0) : (i == 2 ? vec2(0.0, k) : vec2(0.0));
    vec2 i2;
    hs[i] = ashlarH(uv + o, i2);
    if (i == 0) info = i2;
  }
  float j = info.x;
  float id = info.y;
  float z = uv.y;
  vec3 c = mix(vec3(0.7, 0.52, 0.35), vec3(0.85, 0.67, 0.46), id);
  c *= mix(vec3(1.05, 0.97, 0.91), vec3(0.95, 1.0, 1.05), hash1(ivec2(int(id * 997.0), 3)));
  c *= 0.86 + 0.22 * vnoise(uv * vec2(3.0, 5.0) + id * 7.0) + 0.06 * (vnoise(uv * 19.0) - 0.5);
  // Honeycomb weathering on some blocks.
  float pits = 0.0;
  if (id > 0.58) {
    vec3 v = voronoi(uv * 11.0 + id * 5.0);
    pits = (1.0 - smoothstep(0.05, 0.13, v.x)) * step(0.55, v.z) * smoothstep(0.58, 0.75, id);
  }
  c *= 1.0 - pits * 0.4;
  // Pale lime mortar in the recessed joints.
  float mortar = 1.0 - smoothstep(0.004, 0.014, j);
  c = mix(c, vec3(0.64, 0.57, 0.47) * (0.85 + 0.3 * vnoise(uv * 40.0)), mortar);
  // A sand-splashed, darker footing, with sand piled against the base.
  c *= mix(0.74, 1.0, smoothstep(0.02, 0.5, z + (vnoise(uv * vec2(2.0, 1.0)) - 0.5) * 0.2));
  float sandLine = 1.0 - smoothstep(0.03, 0.09, z - vnoise(uv * vec2(3.0, 1.0)) * 0.08);
  c = mix(c, vec3(0.8, 0.63, 0.42), sandLine);
  // Dark streaks washed down from the top edge.
  float streak = smoothstep(0.55, 0.85, vnoise(vec2(uv.x * 7.0, uv.y * 0.35 + 3.0))) * smoothstep(top - 1.8, top - 0.1, z);
  c *= 1.0 - streak * 0.2;
  Mat m = matBase(c);
  float bump = 0.8 * (1.0 - sandLine);
  m.n = normalize(n - T * (hs[1] - hs[0]) / k * bump - UP * (hs[2] - hs[0]) / k * bump);
  m.spec = 0.05;
  m.gloss = 14.0;
  m.ao = 1.0 - mortar * 0.25 - pits * 0.25;
  return m;
}

// ---------------------------------------------------------------- plaster ---

/**
 * Lime plaster, hand-trowelled; bare: where it has fallen away (0..1, the
 * dispatcher shows the ashlar there), lip: its broken edge.
 */
Mat plasterFace(vec2 uv, vec3 n, vec3 T, float top, out float bare, out float lip) {
  float z = uv.y;
  float fall = vnoise(uv * 0.8 + 13.0) * 0.6 + vnoise(uv * 1.9 + 4.0) * 0.3 + vnoise(uv * 7.0) * 0.1 + (1.0 - smoothstep(0.0, 0.8, z)) * 0.2;
  bare = smoothstep(0.62, 0.64, fall);
  lip = smoothstep(0.58, 0.62, fall) * (1.0 - bare);
  vec3 w1 = vnoiseD(uv * 1.7);
  vec3 w2 = vnoiseD(uv * 9.0);
  vec2 g = w1.yz * 1.7 * 0.02 + w2.yz * 9.0 * 0.002;
  vec3 c = vec3(0.87, 0.81, 0.71) * (0.93 + 0.1 * vnoise(uv * vec2(2.0, 3.0) + 4.0));
  // Dust climbs the lower wall; rain streaks hang from the parapet.
  c = mix(c, vec3(0.72, 0.6, 0.45), (1.0 - smoothstep(0.05, 0.9, z + (vnoise(uv * vec2(4.0, 1.0)) - 0.5) * 0.3)) * 0.55);
  float streak = smoothstep(0.5, 0.85, vnoise(vec2(uv.x * 5.0, uv.y * 0.3))) * smoothstep(top - 1.6, top - 0.15, z);
  c *= 1.0 - streak * 0.16;
  Mat m = matBase(c);
  m.n = normalize(n - T * g.x - UP * g.y);
  m.spec = 0.04;
  m.gloss = 10.0;
  // Roof beams (vigas) poke out below the parapet of tall buildings, each with a shadow under it.
  if (top > 2.6) {
    float cell = floor(uv.x / 0.9 + 0.5);
    vec2 q = vec2(uv.x - cell * 0.9, z - (top - 0.45));
    float r = length(q);
    float under = (1.0 - smoothstep(0.05, 0.08, abs(q.x))) * smoothstep(-0.2, -0.07, q.y) * step(q.y, -0.05);
    m.albedo *= 1.0 - under * 0.35;
    float end = 1.0 - smoothstep(0.062, 0.074, r);
    vec3 wood = vec3(0.3, 0.19, 0.1) * (0.8 + 0.3 * vnoise(q * 60.0 + cell)) * (0.9 + 0.1 * sin(r * 160.0));
    m.albedo = mix(m.albedo, wood, end);
    m.n = normalize(mix(m.n, normalize(n + UP * 0.2), end));
    bare *= 1.0 - end;
    lip *= 1.0 - end;
  }
  m.albedo *= 1.0 - lip * 0.35;
  m.ao = mix(1.0, 0.7, lip);
  return m;
}

// ----------------------------------------------------------------- crates ---

/**
 * One crate side: a frame, a diagonal brace and planks with gaps. q: metres
 * from its corner, size: its extent. kind: 0 plank, 1 frame, 2 brace.
 * Returns relief (m).
 */
float crateH(vec2 q, vec2 size, out float kind, out float nail) {
  const float fw = 0.085;
  float frame = min(min(q.x, size.x - q.x), min(q.y, size.y - q.y));
  float brace = sdSegment(q, vec2(fw, fw), size - vec2(fw));
  float fp = fract((q.y - fw) / 0.182);
  float h = -(1.0 - smoothstep(0.0, 0.08, min(fp, 1.0 - fp))) * 0.01;
  kind = 0.0;
  if (brace < fw * 0.5) { h = 0.014 - smoothstep(fw * 0.5 - 0.008, fw * 0.5, brace) * 0.008; kind = 2.0; }
  if (frame < fw) { h = 0.02 - smoothstep(fw - 0.008, fw, frame) * 0.006; kind = 1.0; }
  h -= (1.0 - smoothstep(0.0, 0.014, frame)) * 0.008;
  vec2 c = min(q, size - q);
  float nd = min(length(c - vec2(fw * 0.5)), length(vec2(abs(q.x - size.x * 0.5), c.y) - vec2(0.0, fw * 0.5)));
  nail = 1.0 - smoothstep(0.006, 0.011, nd);
  return h;
}

/** A stencil on some crates: two "this way up" arrows over a bar, in worn paint. */
float crateStencil(vec2 q, vec2 size, float seed) {
  if (seed < 0.4) return 0.0;
  vec2 c = size * 0.5;
  float s = sdBox(q - c - vec2(0.0, -0.13), vec2(0.13, 0.014));
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    vec2 a = q - c - vec2((float(i) - 0.5) * 0.16, -0.02);
    float shaft = sdBox(a - vec2(0.0, -0.03), vec2(0.018, 0.06));
    float head = max(abs(a.x) * 1.2 + (a.y - 0.07), -(a.y - 0.02));
    s = min(s, min(shaft, head));
  }
  float wear = smoothstep(0.35, 0.6, vnoise(q * 26.0 + seed * 10.0));
  return (1.0 - smoothstep(-0.002, 0.004, s)) * wear;
}

Mat crateMat(vec2 q, vec2 size, vec3 nIn, vec3 T, vec3 B, float seed) {
  const float k = 0.004;
  float hs[3];
  float kind = 0.0;
  float nail = 0.0;
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    vec2 o = i == 1 ? vec2(k, 0.0) : (i == 2 ? vec2(0.0, k) : vec2(0.0));
    float kd;
    float nl;
    hs[i] = crateH(q + o, size, kd, nl);
    if (i == 0) { kind = kd; nail = nl; }
  }
  float board = kind > 0.5 ? kind * 7.0 : floor(q.y / 0.182);
  float id = hash1(ivec2(int(board), int(seed * 997.0)));
  vec3 c = mix(vec3(0.5, 0.33, 0.18), vec3(0.66, 0.47, 0.27), id);
  float along = kind == 1.0 && min(q.x, size.x - q.x) < 0.1 ? q.y : q.x;
  c *= 0.84 + 0.16 * sin(along * 55.0 + vnoise(q * vec2(2.0, 14.0) + id * 9.0) * 8.0);
  c *= kind == 1.0 ? 0.88 : 1.0;
  c = mix(c, vec3(0.16, 0.12, 0.09), crateStencil(q, size, seed) * 0.8);
  c = mix(c, vec3(0.22, 0.2, 0.19), nail);
  Mat m = matBase(c);
  m.n = normalize(nIn - T * (hs[1] - hs[0]) / k * 0.9 - B * (hs[2] - hs[0]) / k * 0.9);
  m.spec = 0.06 + nail * 0.8;
  m.gloss = mix(12.0, 60.0, nail);
  m.ao = kind < 0.5 ? 0.82 : 1.0;
  return m;
}

// --------------------------------------------------------------- sandbags ---

/**
 * Bags laid in a running bond: q in metres (x along the run, y across / up).
 * Each bag is a stuffed pillow (a domed rounded rectangle), nudged off the
 * grid a little, one end gathered and tied. id: the bag; seam: 0..1 on its
 * stitched seam.
 */
float bagH(vec2 q, float rowH, float bagL, out vec2 id, out float seam) {
  float row = floor(q.y / rowH);
  float bx = q.x / bagL + mod(row, 2.0) * 0.5 + hash1(ivec2(int(row), 5)) * 0.2;
  float bi = floor(bx);
  id = vec2(bi, row);
  ivec2 ci = ivec2(int(bi), int(row));
  float h1 = hash1(ci + ivec2(11, 0));
  float h2 = hash1(ci + ivec2(0, 23));
  // Local metres from the bag's (jittered) centre.
  vec2 l = vec2((bx - bi - 0.5) * bagL - (h1 - 0.5) * 0.03, (q.y / rowH - row - 0.5) * rowH - (h2 - 0.5) * rowH * 0.06);
  float tie = h1 > 0.5 ? 1.0 : -1.0;
  float endT = clamp(l.x * tie / (bagL * 0.5), 0.0, 1.0);
  vec2 ext = vec2(bagL * (0.46 - 0.03 * h2), rowH * 0.45);
  ext.y *= 1.0 - 0.32 * smoothstep(0.55, 1.0, endT);
  float r = min(ext.x, ext.y) * 0.85;
  float d = sdRoundBox(l, ext, r);
  float fill = clamp(-d / ext.y, 0.0, 1.0);
  float h = (1.0 - pow(1.0 - fill, 2.6)) * rowH * 0.42;
  // A slack fold across the bag and a lengthwise stitched seam.
  h -= exp(-pow((l.x - (h2 - 0.5) * bagL * 0.5) / 0.02, 2.0)) * 0.006 * fill;
  float sy = abs(l.y - ext.y * 0.45);
  seam = (1.0 - smoothstep(0.003, 0.008, sy)) * smoothstep(0.2, 0.4, fill) * (0.5 + 0.5 * step(0.5, fract(l.x / 0.025)));
  h -= seam * 0.0015;
  h += (vnoise(q * 16.0 + h1 * 7.0) - 0.5) * 0.008;
  return h;
}

Mat sandbagSurface(vec2 q, float rowH, float bagL, vec3 nIn, vec3 T, vec3 B) {
  const float k = 0.005;
  float hs[3];
  vec2 id = vec2(0.0);
  float seam = 0.0;
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    vec2 o = i == 1 ? vec2(k, 0.0) : (i == 2 ? vec2(0.0, k) : vec2(0.0));
    vec2 i2;
    float s2;
    hs[i] = bagH(q + o, rowH, bagL, i2, s2);
    if (i == 0) { id = i2; seam = s2; }
  }
  float bid = hash1(ivec2(id) + ivec2(3, 9));
  // Burlap in several fades, now and then an olive army bag.
  vec3 c = mix(vec3(0.6, 0.5, 0.34), vec3(0.74, 0.63, 0.45), fract(bid * 3.7));
  c = mix(c, vec3(0.44, 0.45, 0.31), step(0.8, bid));
  c *= 0.9 + 0.1 * (vnoise(q * 110.0) - 0.5) + 0.08 * vnoise(q * 9.0 + bid * 5.0);
  c *= 1.0 - seam * 0.25;
  // Dust settles in the creases between bags.
  float lowH = smoothstep(0.0, rowH * 0.16, hs[0]);
  c = mix(vec3(0.5, 0.4, 0.28), c, 0.35 + 0.65 * lowH);
  Mat m = matBase(c);
  m.n = normalize(nIn - T * (hs[1] - hs[0]) / k * 0.9 - B * (hs[2] - hs[0]) / k * 0.9);
  m.spec = 0.03;
  m.gloss = 8.0;
  m.ao = mix(0.55, 1.0, smoothstep(0.0, rowH * 0.25, hs[0]));
  return m;
}

// ----------------------------------------------------------------- rubble ---

/** Rough fieldstones set in mortar (low walls): each stone a gentle dome. */
Mat rubbleSurface(vec2 q, vec3 nIn, vec3 T, vec3 B) {
  vec2 w = q + vec2(vnoise(q * 1.3), vnoise(q * 1.3 + 7.0)) * 0.25;
  vec2 n0 = floor(w);
  vec2 f = w - n0;
  float f1 = 8.0;
  float f2 = 8.0;
  vec2 toC = vec2(0.0);
  float id = 0.0;
  for (int j = -1; j <= 1 + LOOP_ZERO; j++) {
    for (int i = -1; i <= 1 + LOOP_ZERO; i++) {
      ivec2 c = ivec2(n0) + ivec2(i, j);
      vec2 r = vec2(float(i), float(j)) + hash2(c) * 0.8 + 0.1 - f;
      float d = dot(r, r);
      if (d < f1) { f2 = f1; f1 = d; toC = r; id = hash1(c + ivec2(19, 71)); }
      else if (d < f2) { f2 = d; }
    }
  }
  float edge = sqrt(f2) - sqrt(f1);
  vec3 c = mix(vec3(0.62, 0.48, 0.34), vec3(0.8, 0.65, 0.46), id);
  c *= mix(vec3(1.05, 0.98, 0.92), vec3(0.94, 0.97, 1.02), fract(id * 7.0)) * (0.85 + 0.25 * vnoise(q * 11.0));
  float mortar = 1.0 - smoothstep(0.03, 0.09, edge);
  c = mix(c, vec3(0.6, 0.53, 0.43), mortar);
  vec2 slope = -toC * (1.0 - smoothstep(0.05, 0.3, edge)) * 1.6;
  Mat m = matBase(c);
  m.n = normalize(nIn + T * slope.x + B * slope.y);
  m.spec = 0.04;
  m.gloss = 12.0;
  m.ao = 1.0 - mortar * 0.3;
  return m;
}

// ------------------------------------------------------------------ metal ---

Mat metalFace(vec2 uv, vec3 n, vec3 T) {
  float ph = uv.x / 0.076 * TAU;
  float dh = cos(ph) * 0.009 * TAU / 0.076;
  float rust = smoothstep(0.35, 0.7, vnoise(uv * vec2(1.5, 0.8) + 3.0) * 0.7 + vnoise(uv * 4.0) * 0.3 + (1.0 - smoothstep(0.0, 0.6, uv.y)) * 0.25);
  float streak = smoothstep(0.55, 0.8, vnoise(vec2(uv.x * 6.0, uv.y * 0.4)));
  vec3 c = mix(vec3(0.52, 0.54, 0.55), vec3(0.44, 0.25, 0.12), rust * 0.85);
  c *= (1.0 - streak * 0.25) * (0.94 + 0.06 * sin(ph));
  float lap = 1.0 - smoothstep(0.012, 0.02, abs(fract(uv.y / 1.1 + 0.5) - 0.5) * 1.1);
  float rivet = lap * (1.0 - smoothstep(0.008, 0.014, abs(fract(uv.x / 0.152) - 0.5) * 0.152));
  c *= 1.0 - lap * 0.25;
  Mat m = matBase(c);
  m.n = normalize(n - T * dh * 0.9);
  m.spec = mix(0.55, 0.05, rust) + rivet * 0.5;
  m.gloss = mix(45.0, 12.0, rust);
  return m;
}

Mat metalTop(vec2 p, float e, vec2 eg) {
  vec3 c = vec3(0.46, 0.47, 0.48) * (0.85 + 0.2 * vnoise(p * 5.0));
  c = mix(c, vec3(0.42, 0.24, 0.12), smoothstep(0.4, 0.7, vnoise(p * 2.0)) * 0.7);
  Mat m = matBase(c);
  m.n = normalize(vec3(-eg * (1.0 - smoothstep(0.0, 0.08, e)) * 1.2, 1.0));
  m.spec = 0.3;
  m.gloss = 30.0;
  return m;
}
`;
