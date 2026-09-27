/**
 * Floor materials (part of MATERIALS, world+light track): wind-rippled sand
 * with darker patches, mineral-dark troughs and pebbles; packed earth with
 * dried-mud cracks; worn paving slabs (Sonic Sense's slab layout and chipped
 * edges, re-skinned in warm limestone with sand in the joints) and smaller
 * stone setts; planks. Each returns a Mat (albedo, normal, spec, gloss, ao).
 *
 * Cost matters here (every open pixel runs one of these): shader compilers
 * inline every call, so each heavy function has one call site and finite
 * differences run in a 3-step loop; the ripples use analytic gradients.
 * Requires HEADER, NOISE, SDF, WORLD and the helpers at the top of MATERIALS.
 */
export const FLOOR_MATERIALS = /* glsl */ `
// ------------------------------------------------------------------- sand ---

/** Phase of the wind ripples (cycles) and its gradient: crests run across the wind, bent by slow noise. */
vec3 ripplePhase(vec2 p) {
  const vec2 dir = vec2(0.93, 0.37);
  vec3 w1 = vnoiseD(p * 0.27);
  vec3 w2 = vnoiseD(p * 0.27 + 5.3);
  vec3 dn = vnoiseD(p * 1.3 + 2.0);
  float ph = dot(p + vec2(w1.x, w2.x) * 2.6, dir) / 0.36 + dn.x * 0.8;
  vec2 g = (dir + 0.702 * (w1.yz * dir.x + w2.yz * dir.y)) / 0.36 + dn.yz * 1.04;
  return vec3(ph, g);
}

/** Ripple profile over one cycle: a long windward slope, a short steep lee face. x: height 0..1, y: slope. */
vec2 rippleProfile(float c) {
  float f = fract(c);
  if (f < 0.72) {
    float t = f / 0.72;
    return vec2(t * t * (3.0 - 2.0 * t), 6.0 * t * (1.0 - t) / 0.72);
  }
  float t = (1.0 - f) / 0.28;
  return vec2(t * t * (3.0 - 2.0 * t), -6.0 * t * (1.0 - t) / 0.28);
}

/** Nearest pebble (searching the 2x2 cells nearest p): xy offset from its centre, z its id, w its radius (0: none). */
vec4 pebbleAt(vec2 p, float scale, float keep) {
  vec2 q = p * scale;
  vec2 n = floor(q - 0.5);
  vec4 best = vec4(0.0);
  float bd = 8.0;
  for (int j = 0; j <= 1 + LOOP_ZERO; j++) {
    for (int i = 0; i <= 1 + LOOP_ZERO; i++) {
      ivec2 c = ivec2(n) + ivec2(i, j);
      float id = hash1(c + ivec2(13, 77));
      if (id < keep) continue;
      vec2 r = vec2(c) + hash2(c) * 0.6 + 0.2 - q;
      float rad = 0.16 + 0.32 * fract(id * 17.0) * fract(id * 5.0);
      float d = length(r) - rad;
      if (d < bd) { bd = d; best = vec4(-r / scale, id, rad / scale); }
    }
  }
  return best;
}

Mat sandMat(vec2 p, float wallD) {
  // Ripples fade in trampled patches and where the wind piles smooth drifts against walls.
  float amp = 0.011 * smoothstep(0.25, 0.65, vnoise(p * 0.33 + 11.0)) * smoothstep(0.08, 0.9, wallD);
  vec3 rp0 = ripplePhase(p);
  vec2 rp = rippleProfile(rp0.x);
  // Broad dunes of a few centimetres, so the light rolls across the yard.
  vec3 dune = vnoiseD(p * 0.4 + 3.0);
  vec3 n = normalize(vec3(-rp0.yz * rp.y * amp - dune.yz * 0.012, 1.0));

  vec3 c = mix(vec3(0.8, 0.61, 0.39), vec3(0.87, 0.7, 0.47), smoothstep(0.2, 0.8, vnoise(p * 0.17) * 0.7 + vnoise(p * 0.5) * 0.3));
  // Coarser, darker, redder sand in wide patches.
  float coarse = smoothstep(0.45, 0.72, vnoise(p * 0.09 + 7.0) * 0.65 + vnoise(p * 0.23) * 0.35);
  c = mix(c, vec3(0.68, 0.49, 0.31), coarse * 0.55);
  // Heavy dark grains collect in the ripple troughs; the crests are bleached.
  float rip = smoothstep(0.002, 0.008, amp);
  c = mix(c, c * vec3(0.72, 0.66, 0.62), (1.0 - smoothstep(0.0, 0.35, rp.x)) * rip * 0.55);
  c *= 1.0 + smoothstep(0.75, 1.0, rp.x) * 0.05 * rip;
  // Grains: sparse dark and light specks.
  float g = hash1(ivec2(floor(p * 64.0)));
  c *= g > 0.965 ? 0.7 : (g < 0.03 ? 1.12 : 1.0);
  // Drifts against walls: finer, paler sand.
  c = mix(c, vec3(0.88, 0.74, 0.54), (1.0 - smoothstep(0.05, 0.5, wallD)) * 0.35);

  Mat m = matBase(c);
  m.n = n;
  m.spec = 0.03;
  m.gloss = 10.0;
  // Pebbles: a few small sandstone stones half sunk in the sand, now and then a bigger one.
  vec4 pb = pebbleAt(p, 2.6, 0.955);
  if (pb.w > 0.0) {
    vec2 o = pb.xy;
    float ang = atan(o.y, o.x);
    float jag = (vnoise(vec2(ang * 1.6, pb.z * 40.0)) - 0.5) * 0.35 + (hash1(ivec2(floor(p * 90.0))) - 0.5) * 0.08;
    float r = length(o) / (pb.w * 0.55);
    float body = 1.0 - smoothstep(0.82, 1.0, r + jag);
    float rim = (1.0 - smoothstep(1.0, 1.3, r + jag)) * (1.0 - body);
    vec3 stone = mix(vec3(0.66, 0.52, 0.38), vec3(0.76, 0.62, 0.46), fract(pb.z * 7.0));
    stone = mix(stone, vec3(0.5, 0.46, 0.42), step(0.7, fract(pb.z * 13.0)));
    stone = mix(stone, vec3(0.34, 0.3, 0.27), step(0.9, fract(pb.z * 29.0)));
    stone *= 0.85 + 0.3 * vnoise(p * 30.0);
    m.albedo = mix(m.albedo * (1.0 - rim * 0.18), stone, body);
    m.n = normalize(mix(m.n, normalize(vec3(o / max(length(o), 1e-4) * r * 0.9, 1.0)), body));
    m.spec = mix(m.spec, 0.12, body);
    m.gloss = mix(m.gloss, 26.0, body);
  }
  return m;
}

// ------------------------------------------------------------------ earth ---

Mat earthMat(vec2 p) {
  vec3 b1 = vnoiseD(p * 2.6);
  vec3 b2 = vnoiseD(p * 7.0 + 3.0);
  vec3 n = normalize(vec3(-(b1.yz * 0.03 + b2.yz * 0.008), 1.0));
  vec3 c = mix(vec3(0.5, 0.36, 0.26), vec3(0.6, 0.45, 0.32), smoothstep(0.2, 0.8, vnoise(p * 0.35) * 0.65 + vnoise(p * 0.9) * 0.35));
  c *= 0.9 + 0.16 * b1.x;
  // Dried-mud plates: cracks between them, in patches, the plate rims paler.
  vec3 v = voronoi(p * 2.4 + b1.x * 0.4);
  float crackMask = smoothstep(0.35, 0.6, vnoise(p * 0.45 + 4.0));
  float width = 0.025 + 0.03 * b2.x;
  float crack = (1.0 - smoothstep(width * 0.5, width, v.y)) * crackMask;
  float rimLight = (1.0 - smoothstep(width, width * 3.5, v.y)) * (1.0 - crack) * crackMask;
  c *= 1.0 + rimLight * 0.1;
  c = mix(c, vec3(0.22, 0.15, 0.1), crack * 0.8);
  c *= 0.96 + 0.08 * v.z;
  // Grit and small stones.
  float g = hash1(ivec2(floor(p * 48.0)));
  c *= g > 0.95 ? 0.72 : (g < 0.04 ? 1.14 : 1.0);
  Mat m = matBase(c);
  m.n = n;
  m.spec = 0.04;
  m.gloss = 12.0;
  m.ao = 1.0 - crack * 0.3;
  return m;
}

// ----------------------------------------------------------------- paving ---

/**
 * Slabs laid over 2x2 tile blocks in one of several bonds (Sonic Sense's
 * slab layout), so slabs vary in size without looking like bathroom tiles.
 * x: distance to the slab border, y: slab id, z: slab size (tiles²).
 */
vec3 slabLayout(vec2 p) {
  ivec2 blk = ivec2(floor(p * 0.5));
  vec2 f = p - vec2(blk) * 2.0;
  float h = hash1(blk + ivec2(17, 3));
  float flip = hash1(blk + ivec2(5, 11));
  if (flip > 0.5) f = f.yx;
  vec2 lo = vec2(0.0);
  vec2 hi = vec2(2.0);
  if (h < 0.18) {
  } else if (h < 0.45) {
    if (f.y < 1.0) hi.y = 1.0; else lo.y = 1.0;
  } else if (h < 0.75) {
    if (f.y < 1.0) { hi.y = 1.0; }
    else { lo.y = 1.0; if (f.x < 1.0) hi.x = 1.0; else lo.x = 1.0; }
  } else if (h < 0.92) {
    if (f.x < 1.0) hi.x = 1.0; else lo.x = 1.0;
    if (f.y < 1.0) hi.y = 1.0; else lo.y = 1.0;
  } else {
    vec2 c = floor(f * 2.0);
    lo = c * 0.5;
    hi = lo + 0.5;
  }
  vec2 a = f - lo;
  vec2 b = hi - f;
  float e = min(min(a.x, a.y), min(b.x, b.y));
  if (flip > 0.5) lo = lo.yx;
  float id = hash1(blk * 8 + ivec2(lo * 4.0) + ivec2(3, 7));
  return vec3(e, id, (hi.x - lo.x) * (hi.y - lo.y));
}

/** Slab edge distance (m) with chipped, irregular borders, less the joint. */
float slabEdge(vec2 p, float e) {
  return e + (vnoise(p * 17.0) - 0.5) * 0.022 + (vnoise(p * 4.3 + 11.0) - 0.5) * 0.016 - (0.009 + 0.01 * vnoise(p * 5.0 + 3.0));
}

float slabH(vec2 p, float scale, bool cracks, out vec3 sl, out float e, out float crack) {
  sl = slabLayout(p * scale);
  e = slabEdge(p, sl.x / scale);
  float bevel = smoothstep(0.0, 0.07, e);
  float sid = sl.y * 65536.0;
  float h = bevel * (0.03 + (hash1(ivec2(int(sid), 3)) - 0.5) * 0.024);
  h += dot(fract(p * scale * 0.5) - 0.5, hash2(ivec2(int(sid), 7)) - 0.5) * 0.02 * bevel;
  h += vnoise(p * 4.5) * 0.009 * bevel;
  // Worn hollows in the middle of big slabs, where feet have passed for centuries.
  h -= smoothstep(0.12, 0.6, e) * 0.007 * sl.z;
  crack = 0.0;
  if (cracks && sl.y > 0.45) {
    vec2 q = p * 1.2 + sl.y * 17.0;
    q += vec2(vnoise(q * 1.7), vnoise(q * 1.7 + 5.2)) * 0.6;
    float w = 0.006 + 0.008 * vnoise(p * 6.0);
    crack = (1.0 - smoothstep(0.0, w, abs(vnoise(q * 1.4) - 0.5) * 1.4)) * smoothstep(0.03, 0.12, e);
    h -= crack * 0.008;
  }
  return h;
}

/** Worn slabs (scale 1: paving) or setts (scale 2: stone), with sand in the joints. */
Mat slabMat(vec2 p, float scale, vec3 lo, vec3 hi, bool cracks) {
  const float k = 0.004;
  float hs[3];
  vec3 sl = vec3(0.0);
  float e = 0.0;
  float crack = 0.0;
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    vec2 o = i == 1 ? vec2(k, 0.0) : (i == 2 ? vec2(0.0, k) : vec2(0.0));
    vec3 s2;
    float e2;
    float c2;
    hs[i] = slabH(p + o, scale, cracks, s2, e2, c2);
    if (i == 0) { sl = s2; e = e2; crack = c2; }
  }
  Mat m = matBase(vec3(0.0));
  m.n = normalize(vec3(-(hs[1] - hs[0]) / k, -(hs[2] - hs[0]) / k, 1.0));
  float id = sl.y;
  vec3 c = mix(lo, hi, id);
  c *= mix(vec3(1.04, 0.98, 0.92), vec3(0.95, 0.98, 1.03), hash1(ivec2(int(id * 9973.0), 5)));
  c *= 0.86 + 0.2 * vnoise(p * 1.8 + id * 13.0) + 0.06 * (vnoise(p * 14.0) - 0.5);
  // Fossil speckle and small pits.
  float sp = hash1(ivec2(floor(p * 60.0)));
  c *= sp > 0.8 ? 1.08 : (sp < 0.04 ? 0.7 : 1.0);
  // Worn smooth and pale in the middle, grimy toward the edges; sand in the joints.
  c *= 0.9 + 0.14 * smoothstep(0.02, 0.43, e);
  float g = smoothstep(-0.004, 0.012, e);
  vec3 grout = vec3(0.66, 0.52, 0.36) * (0.78 + 0.4 * vnoise(p * 34.0));
  c = mix(grout, c, g);
  c *= 1.0 - crack * 0.5;
  m.albedo = c;
  m.spec = 0.06 + 0.06 * smoothstep(0.1, 0.5, e);
  m.gloss = 22.0;
  m.ao = mix(0.86, 1.0, g);
  return m;
}

// ----------------------------------------------------------------- planks ---

Mat planksMat(vec2 p) {
  float row = floor(p.y * 5.0);
  float f = fract(p.y * 5.0);
  float seg = floor(p.x * 0.6 + row * 0.37);
  float id = hash1(ivec2(int(seg), int(row)));
  vec3 c = mix(vec3(0.4, 0.27, 0.16), vec3(0.56, 0.4, 0.24), id);
  c *= 0.86 + 0.14 * sin(p.x * 38.0 + vnoise(p * vec2(1.5, 8.0)) * 7.0);
  float gap = smoothstep(0.0, 0.07, f) * smoothstep(1.0, 0.93, f);
  c *= mix(0.45, 1.0, gap);
  float endGap = fract(p.x * 0.6 + row * 0.37);
  c *= mix(0.5, 1.0, smoothstep(0.0, 0.02, endGap) * smoothstep(1.0, 0.98, endGap));
  Mat m = matBase(c);
  m.n = normalize(vec3(0.0, (f - 0.5) * (1.0 - gap) * 1.2, 1.0));
  m.spec = 0.08;
  m.gloss = 20.0;
  return m;
}
`;
