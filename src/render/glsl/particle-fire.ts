/**
 * What burns in the lit particle batch (glsl/particles.ts): the small emissive fire kinds, drawn over the scene
 * (premultiplied: they cover what is under them, so they keep their colour on sunlit sand) and never lit. The big
 * fires — a burning pool, a body on fire, a burning hull, a blast's fireball — are volumes (entity-fire.ts).
 *
 *  - FIRE_RAMP `fireRamp(T)`: a blackbody's colours, shared with the volumes — a dull deep red, orange, yellow,
 *    then white-hot through the tone curve (T 0..1), its brightness rising steeply with T; `fireColor(I, heat)` the
 *    same at brightness I.
 *  - fireBall: kind 11, a small flame (a burning drop, a lick off a rag, a launch's flash, a bit of burning debris):
 *    a hot heart and ragged tongues flickering round it, leaning back along its flight, cooling as it fades (c.a)
 *    to a sooty red with a smoky rim.
 *  - fireStream: kind 19, a blob of a flamethrower's burning fuel: a ragged lick of flame stretched along its flight
 *    (the quad's direction), its tongues streaming back along it and churning, hot in its heart and cooling toward
 *    its rim, where it turns to black smoke; c.r its brightness, c.g its heat (0..1), c.b its soot (how much of its
 *    cool rim is smoke), c.a how opaque it is.
 *  - fireCore: kind 16, a burning core of its own colour (a flare's, a laser's muzzle): its rim sputtering, its
 *    heart white-hot; c.rgb its colour (HDR), c.a how white-hot its heart is.
 *
 * Kinds 14 and 15 (a pool's flames in slices and its fuel: the pools are volumes now) draw as fireBall.
 * Each returns colour and alpha. Requires HEADER and NOISE.
 */
export const FIRE_RAMP = /* glsl */ `
#ifndef FIRE_RAMP_DONE
#define FIRE_RAMP_DONE
/**
 * A blackbody's colour at T (0 cold .. 1 white-hot): its hue a deep red, orange, then yellow (linear: little green,
 * less blue, as a flame's soot glows at 1000–1800 K), its brightness rising steeply (as T⁴) — so the tone curve
 * (post.ts ACES) turns its bright heart yellow-white and keeps its cooler body orange and its tips a dull red.
 */
vec3 fireRamp(float T) {
  T = clamp(T, 0.0, 1.0);
  float T2 = T * T;
  return vec3(1.0, 0.035 + 0.5 * T2, 0.002 + 0.2 * T2 * T) * (0.015 + 6.0 * T2 * T2);
}
#endif
`;

export const PARTICLE_FIRE = /* glsl */ `
${FIRE_RAMP}
/** Flame at brightness I and heat (0..1): the ramp, as bright at a middling heat as the old palette was. */
vec3 fireColor(float I, float heat) { return fireRamp(heat) * (I * 1.7); }

/** local: the quad's corner space (x along its flight); r its distance from the centre; c: brightness, 0, 0, heat. */
vec4 fireBall(vec2 local, float r, float seed, vec4 c) {
  float t = TIME;
  // Tongues round a hot heart, flickering fast, streaming back along its flight and churning.
  float ang = atan(local.y, local.x);
  vec2 q = local * 2.2 + vec2(t * 2.6 + seed * 31.0, seed * 17.0);
  float n = vnoise(q + vec2(0.0, t * 1.3)) * 0.6 + vnoise(q * 2.3 - t * 1.9) * 0.4;
  float tongue = vnoise(vec2(ang * 1.9 + seed * 40.0, t * 6.0 - r * 3.0));
  float edge = r - (n - 0.5) * 0.55 - (tongue - 0.5) * 0.4 * smoothstep(0.2, 0.7, r) + min(local.x, 0.0) * 0.18;
  float body = 1.0 - smoothstep(0.42, 0.9, edge);
  float heart = 1.0 - smoothstep(0.0, 0.7, edge);
  float heat = clamp(c.a * (0.35 + 0.75 * heart) * (0.8 + 0.4 * n), 0.0, 1.0);
  vec3 col = fireColor(c.r * (0.75 + 0.35 * heart), heat);
  // Cooling, its rim turns to smoke.
  float soot = (1.0 - smoothstep(0.15, 0.45, heat)) * smoothstep(0.35, 0.85, edge);
  col = mix(col, vec3(0.05, 0.04, 0.035) * (0.6 + 0.5 * n), clamp(soot * 1.2, 0.0, 1.0));
  return vec4(col, body * clamp(c.a * 1.5, 0.0, 1.0));
}

/** local: the quad's corner space (x along its flight); seed its own; c: brightness, heat, soot, opacity. */
vec4 fireStream(vec2 local, float r, float seed, vec4 c) {
  float t = TIME;
  // The flame's field streaming back along the flight (stretched along it: tongues, not lumps) and churning.
  vec2 p = local * vec2(0.9, 2.1) + vec2(t * 3.4 + seed * 29.0, seed * 13.0);
  vec2 warp = vec2(vnoise(p * 0.7 + vec2(0.0, t * 1.4)), vnoise(p * 0.7 + vec2(5.2, -t * 1.2))) - 0.5;
  p += warp * 1.7;
  float n = vnoise(p * 1.5) * 0.55 + vnoise(p * 3.2 + 7.0) * 0.3 + vnoise(p * 6.7 - t * 2.0) * 0.15;
  n = clamp((n - 0.5) * 1.5 + 0.5, 0.0, 1.0);
  float edge = r + (0.5 - n) * 0.85;
  float body = 1.0 - smoothstep(0.5, 0.95, edge);
  float heart = 1.0 - smoothstep(0.0, 0.7, edge);
  float heat = clamp(c.g * mix(0.4, 1.12, heart) * (0.7 + 0.5 * n), 0.0, 1.0);
  vec3 col = fireColor(c.r * (0.7 + 0.45 * heart), heat);
  // Where it has cooled (its rim, and the more so the sootier it is), it is black smoke.
  float soot = c.b * (1.0 - smoothstep(0.1, 0.45, heat)) * smoothstep(0.3, 0.8, edge);
  col = mix(col, vec3(0.04, 0.032, 0.027) * (0.55 + 0.6 * n), clamp(soot * 1.5, 0.0, 1.0));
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
