/**
 * What burns in the lit particle batch (glsl/particles.ts): the emissive fire
 * kinds, drawn over the scene (premultiplied: they cover what is under them,
 * so they keep their colour on sunlit sand) and never lit.
 *
 *  - fireColor(I, heat): the flame palette — HDR ratios chosen through the
 *    tone curve (green saturates early): a sooty red, orange, yellow, then
 *    white-hot; I its brightness.
 *  - fireBall: kind 11, a blast's ball of flame, boiling, cooling as it
 *    fades (c.a).
 *  - fireSlice: kind 14, a slice of a burning pool's flames at one height
 *    (foundation P5.2): the flames' field there — turbulent noise rising
 *    through the slices (a flame climbs from one to the next; seen from the
 *    camera above, drawn at their heights, the slices part toward the view's
 *    edge as a tall thing leans), thresholded ever thinner as it rises: a
 *    dense sheet of flame low, a few licks high; hot low and inside a flame,
 *    a sooty red at the tips. In world space, so a slice's quads make one.
 *  - fireFuel: kind 15, a burning pool's fuel: a sheet of low flame on the
 *    ground — cells of fire boiling fast between darker veins, in world space
 *    (neighbouring quads make one sheet), ragged toward its quad's rim.
 *  - fireCore: kind 16, a burning core of its own colour (a flare's): its rim
 *    sputtering, its heart white-hot; c.rgb its colour (HDR), c.a how
 *    white-hot its heart is.
 *  - fireStream: kind 19, a blob of a flamethrower's burning fuel (Phase 4):
 *    a ragged lick of flame stretched along its flight (the quad's
 *    direction), rolling back along it as it flies, hot in its heart and
 *    cooling toward its rim, where it turns to black smoke; c.r its
 *    brightness, c.g its heat (0..1), c.b its soot (how much of its cool rim
 *    is smoke), c.a how opaque it is.
 *
 * For 14 and 15, c.r is the brightness, c.g the heat at the root (1:
 * white-hot), c.a how fully it burns (0..1); for 14, c.b the slice's
 * height. Each returns colour and alpha.
 * Requires HEADER and NOISE.
 */
export const PARTICLE_FIRE = /* glsl */ `
vec3 fireColor(float I, float heat) {
  vec3 col = mix(I * vec3(0.28, 0.035, 0.01), I * vec3(0.9, 0.12, 0.02), smoothstep(0.06, 0.3, heat));
  col = mix(col, I * vec3(1.0, 0.3, 0.06), smoothstep(0.3, 0.6, heat));
  return mix(col, I * vec3(1.1, 0.85, 0.5), smoothstep(0.7, 1.0, heat));
}

vec4 fireBall(vec2 local, float r, float seed, vec4 c) {
  float turn = seed * 6.2832 + TIME * (seed - 0.5) * 1.2;
  vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * local;
  float n = vnoise(q * 2.4 + seed * 23.0 + vec2(0.0, TIME * 1.7)) * 0.6 + vnoise(q * 5.3 + seed * 7.0 - TIME * 1.1) * 0.4;
  float edge = r + (n - 0.5) * 0.55;
  float body = 1.0 - smoothstep(0.45, 0.9, edge);
  float heat = c.a * (1.0 - smoothstep(0.0, 0.85, edge)) * (0.6 + 0.5 * n);
  return vec4(fireColor(c.r, heat), body * clamp(c.a * 1.6, 0.0, 1.0));
}

/** Value noise over (p, w): 2-D noise in layers along w (each its own), blended — a field rising through slices. */
float vnoise3(vec2 p, float w) {
  float i = floor(w);
  float f = fract(w);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o0 = hash2(ivec2(int(i), 71)) * 97.0;
  vec2 o1 = hash2(ivec2(int(i) + 1, 71)) * 97.0;
  return mix(vnoise(p + o0), vnoise(p + o1), f);
}

/** How fine a pool's flames are (per m) for its layer's quads of that size (m): a small patch's finer than a pool's. */
float fireGrain(float size) { return mix(3.4, 2.2, smoothstep(0.35, 1.0, size)); }

/**
 * r: the distance from the quad's centre (its radius 1); world: where the fragment lies; size: the quad's (m);
 * c.b: the slice's height as a share of the flames' (0 low .. 1 at their tips).
 */
vec4 fireSlice(float r, vec2 world, float size, vec4 c) {
  float hgt = c.b;
  float t = TIME;
  vec2 p = world * fireGrain(size);
  vec2 warp = vec2(vnoise(p * 0.5 + vec2(t * 0.45, 3.1)), vnoise(p * 0.5 + vec2(7.7, -t * 0.45))) - 0.5;
  p += warp * 2.2;
  // The field rises through the slices (a flame climbs from one to the next), faster than it swirls.
  float w = hgt * 2.4 - t * 3.1;
  float n = vnoise3(p, w) * 0.55 + vnoise3(p * 2.3 + 5.0, w * 1.6 + 3.0) * 0.3 + vnoise(p * 5.1 - vec2(0.0, t * 2.3)) * 0.15;
  // Ever thinner as it rises; its flames end at the quad's rim rather than fade there.
  float thr = mix(0.4, 0.7, hgt) + smoothstep(0.4, 1.0, r) * 0.5;
  float body = smoothstep(thr - 0.03, thr + 0.07, n);
  float inside = clamp((n - thr) / 0.22, 0.0, 1.0);
  float heat = c.g * c.a * (1.0 - 0.65 * hgt) * (0.4 + 0.6 * inside);
  float a = body * clamp(c.a * 1.4, 0.0, 1.0) * (1.0 - 0.3 * hgt);
  return vec4(fireColor(c.r * (0.75 + 0.45 * inside), heat), a);
}

/** r: the distance from the quad's centre (its radius 1); world: where the fragment lies; size: the quad's (m). */
vec4 fireFuel(float r, vec2 world, float size, vec4 c) {
  vec2 w = world * fireGrain(size) * 1.1;
  float t = TIME;
  vec2 warp = vec2(vnoise(w * 0.55 + vec2(t * 0.8, 3.1)), vnoise(w * 0.55 + vec2(7.7, -t * 0.7))) - 0.5;
  vec2 p = w + warp * 2.4;
  float n = vnoise(p + vec2(t * 1.3, -t * 2.1)) * 0.6 + vnoise(p * 2.3 - vec2(t * 2.7, t * 1.2)) * 0.4;
  float body = 1.0 - smoothstep(0.5, 0.92, r + (0.5 - n) * 0.6);
  float cells = smoothstep(0.38, 0.72, n);
  float heat = c.g * c.a * mix(0.2, 0.95, cells);
  float a = body * c.a * mix(0.25, 0.85, cells);
  return vec4(fireColor(c.r * mix(0.55, 1.0, cells), heat), a);
}

/** local: the quad's corner space (x along its flight); seed its own; c: brightness, heat, soot, opacity. */
vec4 fireStream(vec2 local, float r, float seed, vec4 c) {
  float t = TIME;
  // The flame's field, rolling back along the flight and churning, the blob's own.
  vec2 p = local * vec2(1.25, 1.9) + vec2(t * 3.2 + seed * 29.0, seed * 13.0);
  vec2 warp = vec2(vnoise(p * 0.7 + vec2(0.0, t * 1.3)), vnoise(p * 0.7 + vec2(5.2, -t * 1.1))) - 0.5;
  p += warp * 1.6;
  float n = vnoise(p * 1.5) * 0.55 + vnoise(p * 3.2 + 7.0) * 0.3 + vnoise(p * 6.7 - t * 2.0) * 0.15;
  float edge = r + (0.5 - n) * 0.8;
  float body = 1.0 - smoothstep(0.55, 0.95, edge);
  float heart = 1.0 - smoothstep(0.0, 0.75, edge);
  float heat = clamp(c.g * mix(0.45, 1.15, heart) * (0.75 + 0.45 * n), 0.0, 1.0);
  vec3 col = fireColor(c.r * (0.7 + 0.5 * heart), heat);
  // Where it has cooled (its rim, and the more so the sootier it is), it is black smoke.
  float soot = c.b * (1.0 - smoothstep(0.08, 0.42, heat)) * smoothstep(0.35, 0.85, edge);
  col = mix(col, vec3(0.045, 0.034, 0.028) * (0.55 + 0.6 * n), clamp(soot * 1.4, 0.0, 1.0));
  return vec4(col, body * clamp(c.a, 0.0, 1.0));
}

/** local: the quad's corner space; c.rgb its colour (HDR); c.a how white-hot its heart is (0..1). */
vec4 fireCore(vec2 local, float r, float seed, vec4 c) {
  float t = TIME * 13.0 + seed * 40.0;
  float ang = atan(local.y, local.x);
  float n = vnoise(vec2(ang * 1.6 + t * 0.3, t)) * 0.6 + vnoise(vec2(ang * 3.1 - t * 0.2, t * 1.7 + 5.0)) * 0.4;
  float edge = r / (0.5 + 0.45 * n);
  float body = 1.0 - smoothstep(0.55, 1.0, edge);
  float heart = exp(-edge * edge * 18.0) * c.a;
  vec3 col = mix(c.rgb, vec3(max(c.r, max(c.g, c.b))) * vec3(1.0, 0.78, 0.76), heart);
  return vec4(col, body);
}
`;
