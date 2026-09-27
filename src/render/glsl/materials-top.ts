/**
 * Tops of stone solids (part of MATERIALS, world+light track): flat roofs of
 * tall buildings with a parapet along every exposed edge (the big sandstone
 * masses split into plots, each its own roof: mud, lime-wash or old clay
 * tiles, with low ridges between plots), and coping stones on wall-height
 * walls and pillars. Crate, sandbag, rubble and metal tops live with their
 * faces in materials-wall.ts.
 * Requires HEADER, NOISE, SDF, WORLD, the helpers of MATERIALS and WALL_MATERIALS.
 */
export const TOP_MATERIALS = /* glsl */ `
/** Distance from f (0..1 in the tile) to the nearest exposed edge of a solid's top (Sonic Sense's wallEdgeDist). */
float topEdge(vec2 f, vec4 expo, vec4 diag) {
  float e = 1.0;
  if (expo.x > 0.5) e = min(e, f.x);
  if (expo.y > 0.5) e = min(e, 1.0 - f.x);
  if (expo.z > 0.5) e = min(e, f.y);
  if (expo.w > 0.5) e = min(e, 1.0 - f.y);
  if (diag.x > 0.5) e = min(e, length(f));
  if (diag.y > 0.5) e = min(e, length(f - vec2(1.0, 0.0)));
  if (diag.z > 0.5) e = min(e, length(f - vec2(0.0, 1.0)));
  if (diag.w > 0.5) e = min(e, length(f - vec2(1.0, 1.0)));
  return e;
}

/** A flat roof: plots with low dividing ridges (sandstone masses only), a parapet on exposed edges. */
Mat roofMat(vec2 p, float e, vec2 eg, bool trim, bool plaster) {
  vec3 n = UP;
  // Plots: the big roof masses read as many buildings.
  vec2 cs = vec2(5.0, 4.0);
  float rowOff = hash1(ivec2(int(floor(p.y / cs.y)), 41)) * cs.x;
  vec2 cq = vec2(p.x + rowOff, p.y) / cs;
  vec2 cell = floor(cq);
  vec2 cf = (cq - cell) * cs;
  float cid = plaster ? 0.6 : hash1(ivec2(cell) + ivec2(7, 19));
  vec3 c;
  float spec = 0.04;
  if (cid < 0.45) {
    // Mud plaster, patched and cracked.
    c = mix(vec3(0.66, 0.53, 0.39), vec3(0.76, 0.63, 0.47), smoothstep(0.25, 0.75, vnoise(p * 0.9 + cid * 9.0) * 0.7 + vnoise(p * 2.3) * 0.3));
    vec3 v = voronoi(p * 1.6 + cid * 5.0);
    c *= 1.0 - (1.0 - smoothstep(0.006, 0.016, v.y)) * smoothstep(0.45, 0.75, vnoise(p * 0.7)) * 0.3;
  } else if (cid < 0.78) {
    // Lime-washed.
    c = vec3(0.84, 0.78, 0.68) * (0.92 + 0.1 * vnoise(p * 2.0 + cid * 3.0));
    c = mix(c, vec3(0.7, 0.58, 0.44), smoothstep(0.45, 0.8, vnoise(p * 0.6 + 3.0)) * 0.35);
  } else {
    // Old clay tiles.
    vec2 tq = p / 0.33;
    vec2 tf = fract(tq);
    float tid = hash1(ivec2(floor(tq)));
    float grout = min(min(tf.x, 1.0 - tf.x), min(tf.y, 1.0 - tf.y));
    c = mix(vec3(0.58, 0.36, 0.24), vec3(0.72, 0.5, 0.34), tid) * (0.88 + 0.2 * vnoise(p * 7.0));
    c = mix(vec3(0.5, 0.42, 0.33), c, smoothstep(0.02, 0.06, grout));
    n.xy += (tf - 0.5) * (1.0 - smoothstep(0.02, 0.1, grout)) * 0.5;
    spec = 0.08;
  }
  c *= 0.96 + 0.08 * (vnoise(p * 11.0) - 0.5);
  if (!plaster) {
    // A low ridge where two plots meet.
    float sx = min(cf.x, cs.x - cf.x);
    float sy = min(cf.y, cs.y - cf.y);
    float seam = min(sx, sy);
    vec2 toSeam = sx < sy ? vec2(cf.x < cs.x * 0.5 ? -1.0 : 1.0, 0.0) : vec2(0.0, cf.y < cs.y * 0.5 ? -1.0 : 1.0);
    float t = clamp((seam - 0.04) / 0.07, 0.0, 1.0);
    float ridge = 1.0 - smoothstep(0.0, 1.0, t);
    n.xy -= toSeam * 6.0 * t * (1.0 - t) * 0.5 * step(0.0, seam - 0.04);
    c = mix(c, vec3(0.8, 0.68, 0.52), ridge * 0.7);
    c *= mix(0.8, 1.0, smoothstep(0.1, 0.22, seam) + ridge);
  }
  Mat m = matBase(c);
  m.spec = spec;
  m.gloss = 14.0;
  if (trim) {
    // Parapet: a rounded coping on the outer edge, a shadowed step down to the roof inside.
    const float PW = 0.2;
    float par = 1.0 - smoothstep(PW - 0.012, PW + 0.004, e);
    float outer = 1.0 - smoothstep(0.0, 0.06, e);
    float inner = exp(-pow((e - PW - 0.01) / 0.018, 2.0));
    n.xy += -eg * outer * outer * 1.6 + eg * inner * 1.4;
    vec3 coping = (plaster ? vec3(0.86, 0.8, 0.7) : vec3(0.84, 0.68, 0.48)) * (0.9 + 0.14 * vnoise(p * 9.0));
    float joint = abs(fract(dot(p, vec2(1.0)) / 0.8) - 0.5);
    coping *= mix(0.8, 1.0, smoothstep(0.0, 0.02, joint * 0.8));
    m.albedo = mix(m.albedo, coping, par);
    m.ao = max(mix(0.55, 1.0, smoothstep(PW, PW + 0.2, e)), par);
  }
  m.n = normalize(n);
  return m;
}

/** Coping stones along the top of a wall-height wall (and a pillar's cap). */
Mat copingMat(vec2 p, float e, vec2 eg) {
  vec2 bp = p / 0.9 + vec2(0.5 * mod(floor(p.y / 0.9), 2.0), 0.0);
  vec2 bf = fract(bp);
  float joint = min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)) * 0.9 + (vnoise(p * 19.0) - 0.5) * 0.01;
  float bid = hash1(ivec2(floor(bp)) + ivec2(4, 9));
  vec3 c = mix(vec3(0.74, 0.58, 0.4), vec3(0.88, 0.72, 0.52), bid) * (0.88 + 0.18 * vnoise(p * 6.0 + bid * 4.0));
  c = mix(vec3(0.6, 0.52, 0.42), c, smoothstep(0.005, 0.02, joint));
  float bev = 1.0 - smoothstep(0.0, 0.16, e);
  vec3 n = normalize(vec3(-eg * bev * bev * 1.5 + (vec2(vnoise(p * 7.0), vnoise(p * 7.0 + 3.0)) - 0.5) * 0.12, 1.0));
  Mat m = matBase(c);
  m.n = n;
  m.spec = 0.05;
  m.gloss = 14.0;
  m.ao = mix(0.8, 1.0, smoothstep(0.005, 0.03, joint));
  return m;
}
`;
