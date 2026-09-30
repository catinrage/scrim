/**
 * Burn marks (the burn-paths round): the shapes a laser's beam and a flamethrower's fuel leave, shared by the two
 * stamp programs that bake them — the floor's decal map (glsl/decals.ts: DECAL_KIND.BurnLine, FuelSplash) and the
 * wall faces' atlas (glsl/face-decals.ts: FaceBurnLine) — so a line swept off the floor up a wall is one burn.
 *
 *  - A laser's burn is a STROKE: the path its end swept, stamped a segment at a time as the client closes them
 *    (client/burn-strokes.ts). Its depth at a point (`burnDepth`: 1 in the kerf, ~0.72 in the charred band either
 *    side, ~0.34 in the soot haze beyond) wanders with a noise read where the point is on the surface (the world's
 *    x, y on the floor; along the wall and up it on a face), the same for every segment of the stroke, so the
 *    segments join into one organic line. Each segment is drawn as the UNION with the one before it (`burnOver`): it
 *    adds only what the one before did not already burn — no beads where two overlap. A segment of no length is a
 *    spot where the beam was held: a pool of fused glass on stone, blackened grit on sand, charcoal on wood.
 *  - `burnLook`: the depth's colour and coverage, premultiplied; `mineral` (0..1) tells stone and metal, which fuse
 *    to a dark glass, from sand, earth and wood, which blacken and scorch brown round it.
 *  - A flamethrower's fuel (`fuelSplash`): where a blob of burning fuel came down, a splat drawn long the way it
 *    flew, its leading edge flung into fingers, satellite drops beyond; burnt to an oily black-brown heart with a
 *    brown rim where it burned thin, a haze of soot round it.
 *
 * Two chunks, so the face program takes only the line: BURN_LINE and FUEL_SPLASH. Both require NOISE (vnoise).
 */
export const BURN_LINE = /* glsl */ `
/** Distance from p to the segment a–b. */
float bmSeg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-10), 0.0, 1.0);
  return length(p - a - ab * t);
}

/**
 * How deep a laser burned the segment a–b (strength s: 0 none .. 1 held long) at p (the surface's metres): 1 in its
 * kerf, 0.72 in the charred band, up to 0.34 in the soot haze, 0 clear. w: where p is on the surface (its noise);
 * seed: the stroke's; size: the kerf's, the band's and the haze's half widths at full strength (m); px: a texel (m),
 * the kerf's edge is softened over it; spot: 1 for a spot the beam was held on (a wider pool).
 */
float burnDepth(vec2 p, vec2 a, vec2 b, float s, vec2 w, float seed, vec3 size, float px, float spot) {
  if (s <= 0.0) return 0.0;
  float d = bmSeg(p, a, b);
  float k = 0.55 + 0.45 * s;
  if (d > (size.x + size.z) * k * 1.6) return 0.0;
  vec2 q = w + seed * 37.0;
  float n1 = vnoise(q * 5.3);
  float n2 = vnoise(q * 13.1 + 4.1);
  float n3 = vnoise(q * 2.2 + 9.7);
  float core = size.x * k * (1.0 + 0.6 * (n1 - 0.5) + 0.45 * (n2 - 0.5)) * mix(1.0, 2.6, spot);
  float band = size.y * k * (1.0 + 0.8 * (n3 - 0.5) + 0.5 * (n2 - 0.5)) * mix(1.0, 1.5, spot);
  float haze = size.z * k * (1.0 + 0.9 * (n3 - 0.5) + 0.6 * (n1 - 0.5)) * mix(1.0, 1.3, spot);
  float kerf = 1.0 - smoothstep(core - px * 0.5, core + px * 0.8, d);
  float charred = 1.0 - smoothstep(core, core + max(band, px), d);
  float soot = 1.0 - smoothstep(core, core + max(haze, px * 2.0), d);
  // The haze settles in drifts and patches, heavier near the line.
  soot = soot * soot * (0.45 + 1.1 * vnoise(q * 8.3 + 2.3));
  return max(kerf, max(charred * 0.72, min(soot, 1.0) * 0.34));
}

/**
 * The burn's colour at depth b (burnDepth), premultiplied: the haze a faint grey-brown, the band a dark char, the
 * kerf near black — on stone and metal (mineral 1) fused to a dark, faintly blue-grey glass; on sand, earth and wood
 * blackened, the band browner.
 */
vec4 burnLook(float b, float mineral) {
  if (b <= 0.0) return vec4(0.0);
  float h = clamp(b / 0.34, 0.0, 1.0);
  float c = clamp((b - 0.34) / 0.38, 0.0, 1.0);
  float k = clamp((b - 0.72) / 0.28, 0.0, 1.0);
  float a = mix(mix(h * 0.3, 0.8, c), 0.95, k);
  vec3 haze = mix(vec3(0.09, 0.072, 0.055), vec3(0.075, 0.074, 0.078), mineral);
  vec3 band = mix(vec3(0.05, 0.032, 0.02), vec3(0.036, 0.034, 0.036), mineral);
  vec3 kerf = mix(vec3(0.014, 0.011, 0.009), vec3(0.016, 0.02, 0.028), mineral);
  vec3 col = mix(mix(haze, band, c), kerf, k);
  return vec4(col * a, a);
}

/**
 * What a segment adds over the one before it (both burnLook colours, premultiplied): the union of the two, drawn
 * over what the one before left (blend ONE, ONE_MINUS_SRC_ALPHA) — nothing where the one before burned as deep.
 */
vec4 burnOver(vec4 now, vec4 was) {
  if (now.a <= was.a + 0.002) return vec4(0.0);
  float a = (now.a - was.a) / max(1.0 - was.a, 1e-3);
  return vec4(max(now.rgb - was.rgb * (1.0 - a), 0.0), a);
}
`;

export const FUEL_SPLASH = /* glsl */ `
/**
 * A splash of burning fuel at q (m from where it came down, x the way it flew), R its size, elongated by \`stretch\`
 * (1 round .. 2 long), its leading edge flung into \`fingers\` (0..1); w: where q is on the floor (its noise).
 * Premultiplied: burnt fuel, an oily black-brown heart with a browner rim, soot round it.
 */
vec4 fuelSplash(vec2 q, float R, float stretch, float fingers, vec2 w, float seed, float px) {
  vec2 e = vec2(q.x / stretch, q.y);
  float r = length(e);
  float ang = atan(e.y, e.x);
  float n = vnoise(w * 4.1 + seed * 17.0);
  float lane = vnoise(vec2(q.y * 13.0 / max(R, 0.05), seed * 23.0));
  float fwd = smoothstep(0.15, 1.0, cos(ang));
  float reach = R * (0.6 + 0.12 * sin(ang * 3.0 + seed * 20.0) + 0.07 * sin(ang * 7.0 + seed * 9.0) + 0.3 * (n - 0.5));
  reach += R * fingers * 0.6 * fwd * smoothstep(0.4, 0.85, lane);
  float body = 1.0 - smoothstep(-px * 0.5, px * 0.8, r - reach);
  // Drops flung on ahead and to the sides.
  float drops = 0.0;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float h0 = fract(sin(fi * 91.345 + seed * 311.7) * 43758.5453);
    float h1 = fract(sin(fi * 47.13 + seed * 157.9) * 24634.6345);
    float h2 = fract(sin(fi * 12.97 + seed * 71.3) * 17561.2891);
    float side = (h1 - 0.5) * 1.5;
    vec2 at = vec2(cos(side) * stretch, sin(side)) * R * (0.85 + 0.75 * h0);
    float rr = R * (0.04 + 0.09 * h2) * (1.0 - 0.3 * h0);
    drops = max(drops, 1.0 - smoothstep(-px * 0.5, px * 0.8, length(q - at) - rr));
  }
  float fuel = max(body, drops * 0.9);
  float soot = (1.0 - smoothstep(reach, reach * 1.7 + R * 0.25, r)) * (0.5 + 0.8 * vnoise(w * 7.3 + seed * 5.0));
  // Deep in the heart the fuel pooled and burned to an oily black; toward the rim it burned thin and brown.
  float rim = smoothstep(reach * 0.35, reach, r);
  vec3 col = mix(vec3(0.02, 0.014, 0.01), vec3(0.075, 0.045, 0.022), rim * (0.7 + 0.5 * n));
  float a = fuel * mix(0.92, 0.7, rim);
  float sa = min(soot, 1.0) * 0.28 * (1.0 - fuel);
  vec3 sootCol = vec3(0.07, 0.062, 0.055);
  return vec4(col * a + sootCol * sa, a + sa);
}
`;
