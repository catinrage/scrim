/** Living turf, churned wet earth, industrial tread plate and reclaimed brick. Metres throughout; fine detail
 * fades to its coverage below a pixel, so a wide view keeps the colour and relief without sparkling. */
export const TERRAIN_MATERIALS = /* glsl */ `
// ------------------------------------------------------------------ grass ---

Mat grassMat(vec2 p) {
  vec3 growth = vnoiseD(p * 0.48 + 17.0);
  vec3 tufts = vnoiseD(p * 9.0);
  float dry = smoothstep(0.48, 0.78, growth.x);
  vec3 c = mix(vec3(0.19, 0.29, 0.075), vec3(0.39, 0.39, 0.15), dry);
  c *= 0.65 + 0.55 * tufts.x;
  // Three overlapping blades per tuft, with independent roots in a warped, jittered bed. Their tapered tips and pale spines
  // catch the light; the dark root layer stays visible between them. No time noise: no texture shimmer.
  vec2 q = p * 16.0 + vec2(tufts.x, growth.x) * 1.8;
  q.x += mod(floor(q.y), 2.0) * 0.5;
  ivec2 cell = ivec2(floor(q));
  vec2 h = hash2(cell);
  vec2 f = fract(q) - 0.5 - (h - 0.5) * 0.65;
  float aa = max(fwidth(q.x), fwidth(q.y));
  float blades = 0.0;
  float spine = 0.0;
  vec2 lean = vec2(0.0);
  for (int k = 0; k < 3 + LOOP_ZERO; k++) {
    float a = float(k) * 2.094 + h.x * 6.28;
    vec2 dir = vec2(cos(a), sin(a));
    vec2 root = (hash2(cell + ivec2(k * 13 + 5, k * 7 + 3)) - 0.5) * 0.8;
    vec2 b = vec2(dot(f - root, vec2(-dir.y, dir.x)), dot(f - root, dir));
    float along = clamp((b.y + 0.28) / 0.8, 0.0, 1.0);
    float width = 0.055 * (1.0 - along);
    float d = max(abs(b.x - along * along * (h.y - 0.5) * 0.22) - width, max(-0.28 - b.y, b.y - 0.52));
    float leaf = 1.0 - smoothstep(-aa * 0.4, max(0.015, aa * 0.6), d);
    blades = max(blades, leaf);
    spine = max(spine, leaf * along);
    lean += dir * leaf * (along - 0.3);
  }
  float detail = 1.0 - smoothstep(0.65, 1.7, aa);
  c = mix(c, c * (0.9 + blades * 0.22) + vec3(0.025, 0.035, 0.008) * spine, detail);
  // A few straw fragments, rather than a uniform green carpet.
  float straw = step(0.94, h.y) * blades * detail;
  c = mix(c, vec3(0.51, 0.44, 0.23), straw * 0.65);
  Mat m = matBase(c);
  m.n = normalize(vec3(-tufts.yz * 0.16 + lean * detail * 0.12, 1.0));
  m.spec = 0.035;
  m.gloss = 9.0;
  m.ao = 0.78 + 0.22 * tufts.x;
  return m;
}

// -------------------------------------------------------------------- mud ---

Mat mudMat(vec2 p) {
  vec3 broad = vnoiseD(p * 0.65 + 31.0);
  vec3 clods = vnoiseD(p * 6.0 + broad.x * 0.4);
  vec3 v = voronoi(p * 3.4 + broad.x * 0.7);
  float hollow = 1.0 - smoothstep(0.02, 0.28, v.y);
  float damp = smoothstep(0.2, 0.68, broad.x);
  vec3 c = mix(vec3(0.29, 0.19, 0.105), vec3(0.115, 0.075, 0.04), damp);
  c *= (0.85 + 0.2 * clods.x) * (1.0 - 0.08 * hollow);
  // Shallow churned furrows: broken up by clods, with pale raised shoulders and glossy low pockets.
  float phase = p.x * 5.0 + p.y * 1.3 + broad.x * 2.5;
  float furrow = sin(phase);
  float pocket = smoothstep(0.4, 0.72, damp * 0.5 + clods.x * 0.4 + hollow * 0.2 - furrow * 0.15);
  c *= 0.94 + 0.06 * furrow;
  c = mix(c, vec3(0.075, 0.07, 0.052), pocket * 0.8);
  float grit = hash1(ivec2(floor(p * 43.0)));
  c *= grit > 0.995 ? 1.2 : 1.0;
  Mat m = matBase(c);
  vec2 g = broad.yz * 0.045 + clods.yz * 0.19 + cos(phase) * vec2(0.065, 0.017);
  m.n = normalize(vec3(-g * (1.0 - pocket * 0.9), 1.0));
  m.spec = mix(0.12, 1.05, pocket);
  m.gloss = mix(28.0, 220.0, pocket);
  m.ao = 1.0 - hollow * 0.08;
  return m;
}

// ------------------------------------------------------------------ metal ---

Mat metalFloorMat(vec2 p) {
  vec2 plate = p / 2.0;
  vec2 f = fract(plate) * 2.0;
  vec2 edge = min(f, 2.0 - f);
  float joint = min(edge.x, edge.y);
  float id = hash1(ivec2(floor(plate)) + ivec2(71, 12));
  vec3 wear = vnoiseD(p * 3.2 + id * 4.0);
  vec3 c = mix(vec3(0.27, 0.33, 0.35), vec3(0.4, 0.44, 0.44), id);
  // Raised alternating lozenges, stamped into the plate. Their bevel supplies the actual light-facing normal.
  vec2 q = p * 5.0;
  vec2 d = fract(q) - 0.5;
  float flip = mod(floor(q.x) + floor(q.y), 2.0) * 2.0 - 1.0;
  vec2 r = vec2(d.x + d.y * flip, d.y - d.x * flip) * 0.7071;
  float treadD = abs(r.x) * 0.42 + abs(r.y) * 2.3;
  float aa = max(fwidth(treadD), 0.018);
  float tread = 1.0 - smoothstep(0.16 - aa, 0.16 + aa, treadD);
  float bevel = (1.0 - smoothstep(0.02, 0.12, abs(treadD - 0.16))) * tread;
  vec2 g = vec2(sign(r.x) * 0.42, sign(r.y) * 2.3);
  g = vec2(g.x - g.y * flip, g.x * flip + g.y) * 0.7071;
  c *= 0.88 + 0.18 * wear.x + 0.15 * tread;
  float rust = smoothstep(0.48, 0.76, wear.x + (1.0 - smoothstep(0.0, 0.18, joint)) * 0.4);
  c = mix(c, vec3(0.3, 0.145, 0.055) * (0.8 + 0.3 * wear.x), rust * 0.8);
  float seam = 1.0 - smoothstep(0.008, 0.025, joint);
  c *= 1.0 - seam * 0.75;
  // Recessed fasteners at the four corners of each two-metre plate, with a small bright rim.
  float boltD = length(edge - 0.09);
  float bolt = 1.0 - smoothstep(0.024, 0.038, boltD);
  float rim = (1.0 - smoothstep(0.038, 0.052, boltD)) * (1.0 - bolt);
  c = mix(c, vec3(0.12, 0.15, 0.16), bolt * 0.75);
  c += rim * 0.12;
  Mat m = matBase(c);
  m.n = normalize(vec3(g * bevel * 0.24 - wear.yz * 0.025, 1.0));
  m.spec = mix(0.55, 0.09, rust);
  m.gloss = mix(100.0, 18.0, rust);
  m.ao = 1.0 - seam * 0.4 - bolt * 0.15;
  return m;
}

// ------------------------------------------------------------------ brick ---

Mat brickMat(vec2 p) {
  vec2 q = p / vec2(0.56, 0.28);
  q.x += mod(floor(q.y), 2.0) * 0.5;
  float id = hash1(ivec2(floor(q)) + ivec2(19, 7));
  vec2 f = fract(q) * vec2(0.56, 0.28);
  vec2 edge = min(f, vec2(0.56, 0.28) - f);
  float joint = min(edge.x, edge.y);
  vec3 grain = vnoiseD(p * 18.0 + id * 7.0);
  float chipped = joint + (grain.x - 0.5) * 0.012;
  float body = smoothstep(0.007, 0.025, chipped);
  vec3 c = mix(vec3(0.37, 0.17, 0.095), vec3(0.62, 0.36, 0.21), id);
  c = mix(c, vec3(0.32, 0.28, 0.22), step(0.9, id) * 0.5);
  c *= 0.88 + grain.x * 0.18;
  // Old lime mortar darkens into moss in the damp joints; fired faces stay warm and worn smooth.
  float moss = smoothstep(0.55, 0.78, vnoise(p * 0.8 + 9.0));
  vec3 mortar = mix(vec3(0.35, 0.32, 0.25), vec3(0.19, 0.23, 0.085), moss);
  c = mix(mortar, c, body);
  vec2 g = edge.x < edge.y ? vec2(f.x < 0.28 ? -1.0 : 1.0, 0.0) : vec2(0.0, f.y < 0.14 ? -1.0 : 1.0);
  float bevel = body * (1.0 - smoothstep(0.018, 0.04, joint));
  Mat m = matBase(c);
  m.n = normalize(vec3(g * bevel * 0.42 - grain.yz * 0.035 * body, 1.0));
  m.spec = 0.055 + body * 0.045;
  m.gloss = 20.0;
  m.ao = 0.7 + 0.3 * body;
  return m;
}

// ------------------------------------------------------------------ water ---

Mat waterFloorMat(vec2 p, ivec2 t, bool deep) {
  vec2 flow = vec2(TIME * 0.24, TIME * 0.38);
  vec3 w1 = vnoiseD(p * 0.9 + flow * 0.6);
  vec3 w2 = vnoiseD(p * 2.4 - flow * 0.9 + vec2(w1.x * 1.1, -w1.x * 0.8));
  float wave = w1.x * 0.55 + w2.x * 0.45;
  vec2 grad = w1.yz * 0.14 + w2.yz * 0.22;
  // Translucent riverbed and caustics in shallow water; rich deep river channel in deep water.
  vec3 bed = mix(vec3(0.32, 0.3, 0.21), vec3(0.18, 0.36, 0.34), smoothstep(0.25, 0.85, wave));
  vec3 deepCol = mix(vec3(0.035, 0.11, 0.17), vec3(0.075, 0.22, 0.29), wave);
  vec3 c = deep ? deepCol : mix(bed, vec3(0.11, 0.32, 0.38), 0.52);
  // Subtle sunlit caustic shimmer on shallow riverbeds.
  if (!deep) {
    float caustic = smoothstep(0.62, 0.92, w2.x) * (1.0 - smoothstep(0.92, 1.0, w2.x));
    c += vec3(0.09, 0.14, 0.13) * caustic;
    // Gentle shoreline foam against non-water land edges.
    vec2 f = p - vec2(t);
    float edge = 1.0;
    if (openFloorAt(t + ivec2(-1, 0)) < FLOOR_SHALLOW) edge = min(edge, f.x);
    if (openFloorAt(t + ivec2(1, 0)) < FLOOR_SHALLOW) edge = min(edge, 1.0 - f.x);
    if (openFloorAt(t + ivec2(0, -1)) < FLOOR_SHALLOW) edge = min(edge, f.y);
    if (openFloorAt(t + ivec2(0, 1)) < FLOOR_SHALLOW) edge = min(edge, 1.0 - f.y);
    float foam = (1.0 - smoothstep(0.04, 0.32 + w2.x * 0.14, edge)) * (0.55 + 0.45 * sin(TIME * 2.2 + wave * 6.0));
    c = mix(c, vec3(0.74, 0.82, 0.85), clamp(foam, 0.0, 0.72));
  }
  Mat m = matBase(c);
  m.n = normalize(vec3(-grad, 1.0));
  m.spec = deep ? 0.92 : 0.68;
  m.gloss = deep ? 210.0 : 120.0;
  m.ao = 1.0;
  return m;
}
`;
