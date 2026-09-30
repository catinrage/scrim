/**
 * A palm crown seen from above, as one function: the palm entity draws it and
 * LIGHTING's sunShadow() casts it, so the shadow on the sand is exactly the
 * canopy overhead, frond for frond, swaying with it. Where the crown sits
 * (the trunk's lean, the wind's push) is here too, for the same reason.
 * Owned by the world+light track. Requires HEADER and NOISE.
 */
export const PALM = /* glsl */ `
#define PALM_FRONDS 11

/** Where a palm's trunk leans to at crown height, from its seed (m). */
vec2 palmLean(float seed) {
  float a = fract(seed * 7.13) * TAU;
  return vec2(cos(a), sin(a)) * (0.3 + 0.45 * fract(seed * 3.31));
}

/** Centre of a palm's crown: its base, leaned, pushed downwind by the sway. */
vec2 palmCrownAt(vec2 base, float seed, float sway) {
  float wl = length(uEnv.xy);
  vec2 wd = wl > 1e-3 ? uEnv.xy / wl : vec2(1.0, 0.0);
  return base + palmLean(seed) + wd * sway * 0.4;
}

/**
 * The frond covering a point of a palm crown: x = coverage 0..1, y = along the
 * frond 0..1, z = across it (-1..1, 0 on the spine), w = leaflet phase.
 * r: offset from the crown centre (m), R: crown radius (m), seed 0..1,
 * sway: crown sway (rad; the tips move most), blur: edge softness (m).
 */
vec4 palmFrond(vec2 r, float R, float seed, float sway, float blur) {
  float rr = length(r);
  if (rr > R || rr < 1e-4) return vec4(rr < 1e-4 ? 1.0 : 0.0, 0.0, 0.0, 0.0);
  float n = float(PALM_FRONDS);
  int sd = int(seed * 1000.0);
  float a = atan(r.y, r.x) - seed * TAU - sway * 0.2;
  float base = floor(a / TAU * n);
  vec4 best = vec4(0.0);
  for (int j = -1; j <= 1 + LOOP_ZERO; j++) {
    float k = base + float(j);
    int kk = int(mod(k, n));
    // hash1 at (kk, sd + 7) and (kk + 31, sd), both in one go.
    uvec4 hh = hashI2v(ivec4(kk, kk + 31, 0, 0), ivec4(sd + 7, sd, 0, 0));
    float h = float(hh.x) * (1.0 / 4294967296.0);
    float h2 = float(hh.y) * (1.0 / 4294967296.0);
    float len = R * (0.76 + 0.24 * h);
    float t = rr / len;
    if (t >= 1.0) continue;
    // The spine curves (each frond its own way) and its tip swings with the wind.
    float theta = (k + 0.5 + (h2 - 0.5) * 0.45) / n * TAU;
    float spine = theta + ((h - 0.5) * 0.55 + sway * (0.6 + 0.8 * h2)) * t * t;
    float da = a - spine;
    da -= TAU * floor(da / TAU + 0.5);
    float along = rr * cos(da) / len;
    if (along <= 0.02) continue;
    float halfW = len * 0.21 * pow(sin(PI * pow(clamp(along, 0.0, 1.0), 0.7)), 0.8) + 0.012;
    float across = rr * sin(da) / halfW;
    // Leaflets: a comb swept back from the spine, with gaps between them away from it.
    float phase = along * 26.0 + abs(across) * 1.7;
    float comb = abs(fract(phase) - 0.5) * 2.0;
    float bw = blur / max(halfW, 0.02);
    float gap = smoothstep(0.45 - bw, 0.78 + bw, comb) * smoothstep(0.12, 0.45, abs(across));
    float edge = 1.0 - smoothstep(1.0 - bw - 0.08, 1.0 + bw, abs(across));
    float tip = 1.0 - smoothstep(0.9, 1.0, along);
    float cov = edge * (1.0 - gap * 0.92) * tip;
    if (cov > best.x) best = vec4(cov, along, across, phase);
  }
  // The heart of the crown, where the fronds meet.
  float core = 1.0 - smoothstep(0.16, 0.24 + blur, rr);
  if (core > best.x) best = vec4(core, 0.0, 0.0, 0.0);
  return best;
}

/** Just the coverage of a palm crown (shadows). */
float palmCrown(vec2 r, float R, float seed, float sway, float blur) {
  return palmFrond(r, R, seed, sway, blur).x;
}
`;
