/**
 * Natural rock and cast concrete for solids (part of MATERIALS, world+light
 * track; Dust Valley's ridges and outcrops, its T-walls and road barriers):
 *  - rock: bedded sandstone — strata of ochre, rust and bleached layers, the
 *    soft ones weathered back, vertical joints, a dark foot — and on top a
 *    wind-scoured surface of domes and cracks with sand lodged in the hollows,
 *    its exposed edges rounded off (no mortar, no coping, no roof);
 *  - concrete: precast panels between dark seams, tie holes, rust streaks
 *    running down from them, a sand-splashed foot; plain cast tops with a
 *    chamfer;
 *  - hedge (what grows: sim/areas/raise.ts): a thicket of thorn — clumps of
 *    deep green leaf, the dark of the thicket between them, brown canes
 *    winding through and pale thorns along them, on its sides and its top
 *    alike; its top's open edges ragged, the clumps thinning out there.
 * One function each for faces and tops (q: surface coordinates in metres,
 * nIn: its normal, T and B the directions q runs in; e, eg: a top's distance
 * to its exposed edge and its gradient), one call site each in solidMat().
 * Requires HEADER, NOISE, SDF, WORLD and the helpers of MATERIALS.
 */
export const ROCK_MATERIALS = /* glsl */ `
// ------------------------------------------------------------------- rock ---

/** Strata relief (m, recessed where the layer is soft) and the layer's tint id, at height z along a face. */
float strataH(vec2 q, out float layer) {
  // Bed thickness wanders; the beds dip a little along the face.
  float z = q.y + (vnoise(vec2(q.x * 0.15, 3.0)) - 0.5) * 0.5 + q.x * 0.03;
  float bed = z / 0.34;
  float bi = floor(bed + (vnoise(vec2(q.x * 0.6, bed)) - 0.5) * 0.3);
  layer = hash1(ivec2(int(bi), 57));
  float soft = step(0.62, layer);
  float fz = fract(bed);
  float lip = smoothstep(0.0, 0.18, fz) * smoothstep(1.0, 0.82, fz);
  float h = lip * 0.025 - soft * 0.03 * lip;
  h += (vnoise(q * vec2(2.2, 5.0)) - 0.5) * 0.02 + (vnoise(q * 9.0) - 0.5) * 0.008;
  return h;
}

Mat rockSurface(bool isTop, vec2 q, vec3 nIn, vec3 T, vec3 B, float e, vec2 eg) {
  Mat m;
  if (isTop) {
    // A wind-scoured top: low domes and hollows, cracks, sand lodged in the hollows.
    vec3 d1 = vnoiseD(q * 0.9);
    vec3 d2 = vnoiseD(q * 3.1 + 7.0);
    float hollow = smoothstep(0.55, 0.25, d1.x * 0.7 + d2.x * 0.3);
    // Bedding planes cropping out across the top: bands of ochre, rust and bleached stone.
    float bed = fract(vnoise(q * 0.12) * 2.6 + vnoise(q * 0.5) * 0.35);
    vec3 c = mix(vec3(0.62, 0.45, 0.3), vec3(0.78, 0.62, 0.44), smoothstep(0.15, 0.85, bed));
    c = mix(c, vec3(0.66, 0.38, 0.24), smoothstep(0.78, 0.9, bed) * 0.7);
    c = mix(c, vec3(0.84, 0.74, 0.58), (1.0 - smoothstep(0.05, 0.14, bed)) * 0.6);
    c *= 0.9 + 0.18 * d2.x;
    // Few, long fractures.
    vec3 v = voronoi(q * 0.55 + d1.x * 0.4);
    float crack = (1.0 - smoothstep(0.012, 0.03, v.y)) * smoothstep(0.35, 0.6, vnoise(q * 0.4 + 9.0));
    c = mix(c, vec3(0.26, 0.18, 0.13), crack * 0.75);
    // Sand in the hollows, finer and paler.
    c = mix(c, vec3(0.86, 0.71, 0.5), hollow * 0.5);
    // Rounded off where it drops away: the rim darker (desert varnish), the stone rolling over.
    float rounded = 1.0 - smoothstep(0.0, 0.55, e);
    c *= 1.0 - rounded * smoothstep(0.35, 0.7, vnoise(q * 2.0 + 1.0)) * 0.35;
    m = matBase(c);
    m.n = normalize(vec3(-(d1.yz * 0.08 + d2.yz * 0.03) * (1.0 - hollow * 0.7) - eg * rounded * rounded * 1.6, 1.0));
    m.spec = 0.04;
    m.gloss = 10.0;
    m.ao = (1.0 - crack * 0.35 - hollow * 0.1) * mix(0.8, 1.0, smoothstep(0.0, 0.4, e));
    return m;
  }
  const float k = 0.005;
  float hs[3];
  float layer = 0.0;
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    vec2 o = i == 1 ? vec2(k, 0.0) : (i == 2 ? vec2(0.0, k) : vec2(0.0));
    float l2;
    hs[i] = strataH(q + o, l2);
    if (i == 0) layer = l2;
  }
  vec3 c = mix(vec3(0.62, 0.44, 0.29), vec3(0.8, 0.63, 0.44), layer);
  c = mix(c, vec3(0.66, 0.36, 0.22), step(0.8, fract(layer * 7.0)) * 0.6);
  c = mix(c, vec3(0.86, 0.76, 0.6), step(0.88, fract(layer * 13.0)) * 0.5);
  c *= 0.86 + 0.24 * vnoise(q * vec2(1.2, 3.0) + layer * 5.0);
  // Vertical joints: a few dark cracks running down the face.
  float jx = q.x * 0.55 + (vnoise(vec2(q.y * 0.8, q.x * 0.2)) - 0.5) * 0.35;
  float joint = (1.0 - smoothstep(0.0, 0.05, abs(fract(jx) - 0.5) * 2.0 - 0.94)) * step(0.45, hash1(ivec2(int(floor(jx)), 83)));
  c *= 1.0 - joint * 0.45;
  // Darker toward the foot (sand-blasted, damp), streaks of varnish from the top.
  c *= mix(0.72, 1.0, smoothstep(0.0, 0.9, q.y));
  c *= 1.0 - smoothstep(0.5, 0.85, vnoise(vec2(q.x * 3.0, q.y * 0.3))) * 0.18;
  m = matBase(c);
  m.n = normalize(nIn - T * (hs[1] - hs[0]) / k * 0.8 - B * (hs[2] - hs[0]) / k * 0.8);
  m.spec = 0.03;
  m.gloss = 8.0;
  m.ao = 1.0 - joint * 0.3;
  return m;
}

// --------------------------------------------------------------- concrete ---

Mat concreteSurface(bool isTop, vec2 q, vec3 nIn, vec3 T, vec3 B, float e, vec2 eg) {
  vec3 base = vec3(0.6, 0.58, 0.54) * (0.92 + 0.12 * vnoise(q * 0.8)) * (0.97 + 0.06 * (vnoise(q * 12.0) - 0.5));
  Mat m;
  if (isTop) {
    float chamfer = 1.0 - smoothstep(0.0, 0.06, e);
    vec3 c = base * (1.0 - smoothstep(0.55, 0.8, vnoise(q * 1.1)) * 0.15);
    m = matBase(c * (1.0 - chamfer * 0.12));
    m.n = normalize(vec3(-eg * chamfer * 1.4, 1.0));
    m.spec = 0.06;
    m.gloss = 18.0;
    return m;
  }
  // Panels 1.5 m wide between dark seams; two rows of tie holes; rust streaks under them.
  float u = q.x / 1.5;
  float seam = 1.0 - smoothstep(0.006, 0.02, min(fract(u), 1.0 - fract(u)) * 1.5);
  vec2 tie = vec2(fract(q.x / 0.75 + 0.5) - 0.5, fract(q.y / 0.9) - 0.5) * vec2(0.75, 0.9);
  float hole = 1.0 - smoothstep(0.012, 0.02, length(tie));
  float streak = (1.0 - smoothstep(0.01, 0.05, abs(tie.x))) * smoothstep(0.0, -0.4, tie.y) * smoothstep(0.4, 0.8, vnoise(vec2(q.x * 7.0, q.y * 0.5)));
  vec3 c = base;
  c = mix(c, vec3(0.45, 0.3, 0.2), streak * 0.35);
  c *= 1.0 - seam * 0.45 - hole * 0.5;
  // Sand splashed up the foot.
  c = mix(vec3(0.62, 0.5, 0.36), c, smoothstep(0.0, 0.35, q.y + (vnoise(q * 3.0) - 0.5) * 0.15));
  m = matBase(c);
  m.n = normalize(nIn + T * (seam * sign(fract(u) - 0.5)) * 0.4);
  m.spec = 0.05;
  m.gloss = 14.0;
  m.ao = 1.0 - seam * 0.3 - hole * 0.3;
  return m;
}

// ------------------------------------------------------------------ hedge ---

Mat hedgeSurface(vec2 q, vec3 nIn, vec3 T, vec3 B, float e) {
  // Leaves in clumps: their own greens, the dark of the thicket where there are none — and along a top's open
  // edge (e: how far in from it, m), where the clumps thin out raggedly: no ruled line round a thicket.
  vec3 l = vnoiseD(q * 13.0);
  float fine = vnoise(q * 37.0 + 11.0);
  float leaf = smoothstep(0.3, 0.6, l.x * 0.75 + fine * 0.25) * smoothstep(0.0, 0.16, e + (fine - 0.5) * 0.2);
  vec3 c = mix(vec3(0.012, 0.022, 0.01), mix(vec3(0.045, 0.11, 0.028), vec3(0.13, 0.2, 0.05), fine), leaf);
  // Canes: two sets of stems winding through; pale thorns along them.
  float w = vnoise(q * 2.3);
  float cane = 1.0 - smoothstep(0.035, 0.07, abs(fract(q.x * 1.6 + q.y * 0.9 + w * 0.9) - 0.5));
  cane = max(cane, 1.0 - smoothstep(0.03, 0.06, abs(fract(q.x * 0.7 - q.y * 1.9 + w * 1.3) - 0.5)));
  c = mix(c, vec3(0.16, 0.09, 0.05), cane * 0.85);
  c = mix(c, vec3(0.62, 0.55, 0.4), cane * step(0.8, vnoise(q * 55.0)));
  Mat m = matBase(c);
  m.n = normalize(nIn - (T * l.y + B * l.z) * 0.35 * leaf);
  m.spec = 0.08 * leaf;
  m.gloss = 22.0;
  m.ao = mix(0.45, 1.0, max(leaf, cane));
  return m;
}
`;
