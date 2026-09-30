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
 * One texel of a row: how lit (seen) a point \`dist\` from the origin (at height pz; the origin at hl) is. A
 * light's reach softens with distance; the eye's (row 0) is a crisp edge just past it, so a wall's face and the
 * floor at its foot stay seen.
 */
float rowShadow(vec4 o, float dist, float hl, float pz, bool eye) {
  float soft = 0.05 + dist * 0.025;
  float vis = 1.0 - (eye ? smoothstep(o.r - 0.04, o.r + 0.3, dist) : smoothstep(o.r - soft * 0.4, o.r + soft, dist));
  if (o.a > 0.0 && dist > o.g + 0.05) {
    if (dist <= o.b) {
      // Within the run (this texel's ray may leave it a little later than the point's own ray): the solid's top
      // and anything above it are lit; anything lower is its far face or the floor at its foot, in its shadow.
      vis *= smoothstep(o.a - 0.12, o.a - 0.02, pz);
    } else {
      // The ray from the light to this point, where it leaves the low run: below its top, it is blocked.
      float zRay = hl + (pz - hl) * (o.b / dist);
      vis *= smoothstep(-0.05, 0.05 + dist * 0.01, zRay - o.a);
    }
  }
  return vis;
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
  float a = rowShadow(texelFetch(uOcclusion, ivec2(int(mod(u0, OCC_ANGLES)), y), 0), dist, hl, pos.z, eye);
  float b = rowShadow(texelFetch(uOcclusion, ivec2(int(mod(u0 + 1.0, OCC_ANGLES)), y), 0), dist, hl, pos.z, eye);
  return mix(a, b, u - u0);
}

/** Shadow term of light i toward a point (its occlusion row; 1 for a light without one). */
float lightShadow(int i, vec3 pos) {
  float row = uLightB[i].w;
  if (row < 0.0) return 1.0;
  return rowLight(row, uLightA[i].xy, uLightA[i].z, pos);
}
`;
