/**
 * Reading a light's occlusion row (PLAN §3 "Light"; the layout in
 * render/occlusion-layout.ts): how lit a point is from a row's origin —
 * walls and tall blocks stop the light, a lower solid shades what lies just
 * beyond it. LIGHTING (lighting.ts) lights every surface, entity and lit
 * particle through it, and every other light loop takes a light's wall
 * shadow from it too — the rain's drops and splashes and the snow's flakes
 * (weather-precip.ts), the mist's shafts, the smoke's glow — so no light
 * shows through a wall anywhere. client/sight.ts rowSeesAt() is its CPU
 * reading.
 *
 * Requires HEADER (the frame block, TAU), WORLD (uOcclusion) and
 * OCC_ANGLES defined before it.
 */
export const LIGHT_ROWS = /* glsl */ `
/**
 * Two texels of a row at once (lane for lane what one texel's reading was; ANGLE's D3D compiler, FXC, pays for every
 * copy of a function, so both texels go through one): how lit (seen) a point \`dist\` from the origin (at height pz;
 * the origin at hl) is by each. A light's reach softens with distance; the eye's (row 0) is a crisp edge just past
 * it, so a wall's face and the floor at its foot stay seen. oa, ob: the texels.
 */
vec2 rowShadow2(vec4 oa, vec4 ob, float dist, float hl, float pz, bool eye) {
  vec2 r = vec2(oa.r, ob.r);
  vec2 g = vec2(oa.g, ob.g);
  vec2 b = vec2(oa.b, ob.b);
  vec2 h = vec2(oa.a, ob.a);
  float soft = 0.05 + dist * 0.025;
  vec2 vis = 1.0 - (eye ? smoothstep(r - 0.04, r + 0.3, vec2(dist)) : smoothstep(r - soft * 0.4, r + soft, vec2(dist)));
  // Within the run (this texel's ray may leave it a little later than the point's own ray): the solid's top and
  // anything above it are lit; anything lower is its far face or the floor at its foot, in its shadow.
  vec2 within = smoothstep(h - 0.12, h - 0.02, vec2(pz));
  // Past it: the ray from the light to this point, where it leaves the low run: below its top, it is blocked.
  vec2 zRay = hl + (pz - hl) * (b / dist);
  vec2 past = smoothstep(vec2(-0.05), vec2(0.05 + dist * 0.01), zRay - h);
  bvec2 run = bvec2(h.x > 0.0 && dist > g.x + 0.05, h.y > 0.0 && dist > g.y + 0.05);
  return mix(vis, vis * mix(past, within, lessThanEqual(vec2(dist), b)), run);
}

/**
 * How lit (seen) the point pos is from row \`row\`'s origin o, hl above the
 * floor (a light, or the eye for row 0): walls stop it, lower solids shade
 * what lies just beyond them. The two nearest texels are read and their
 * verdicts blended: blending the texels themselves would invent a low run
 * that is in neither (a thin phantom shadow along the edge of every crate's
 * shadow). client/sight.ts rowSeesAt() is the CPU reading.
 */
float rowLight(float row, vec2 o, float hl, vec3 pos) {
  vec2 d = pos.xy - o;
  float dist = length(d);
  if (dist < 1e-3) return 1.0;
  float u = (atan(d.y, d.x) / TAU + 0.5) * OCC_ANGLES - 0.5;
  float u0 = floor(u);
  int y = int(row);
  bool eye = y == 0;
  vec4 ta = texelFetch(uOcclusion, ivec2(int(mod(u0, OCC_ANGLES)), y), 0);
  vec4 tb = texelFetch(uOcclusion, ivec2(int(mod(u0 + 1.0, OCC_ANGLES)), y), 0);
  vec2 v = rowShadow2(ta, tb, dist, hl, pos.z, eye);
  return mix(v.x, v.y, u - u0);
}

/** Shadow term of light i toward a point (its occlusion row; 1 for a light without one). */
float lightShadow(int i, vec3 pos) {
  float row = uLightB[i].w;
  if (row < 0.0) return 1.0;
  return rowLight(row, uLightA[i].xy, uLightA[i].z, pos);
}
`;
