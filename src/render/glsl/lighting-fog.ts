/**
 * Fog of war (part of LIGHTING, world+light track; PLAN §3 "Line of sight").
 *
 * visibility(p) reads occlusion row 0: how far the local eye sees toward p.
 * Past that reach the world is still drawn, but darker, desaturated and
 * cooler (uFog.xyz). A soft 150° forward focus cone (uFog.w, uFog2.xy) dims
 * what lies behind the aim a little, without hiding it.
 *
 * What counts as "seen" for a surface:
 *  - floors: the point itself, against the row's floor reach (R);
 *  - wall faces: the open tile just in front of the face (applyFogSurface);
 *  - tops of low solids (crates, sandbags): seen from above — against the
 *    row's low-top reach (G), which runs to the far edge of the low solids
 *    that block the eye;
 *  - roofs and wall tops at wall height and above: always seen (CS2D draws
 *    the walls; only what stands on the floor behind them is hidden).
 * Requires the helpers at the top of LIGHTING (occRow, tileAt).
 */
export const FOG = /* glsl */ `
/** 1 where the eye sees the point p, 0 where it cannot (soft edge); top: p is on a low solid's top. */
float visibilityOf(vec2 p, bool top) {
  if (uEye.w <= 0.0) return 1.0;
  vec2 d = p - uEye.xy;
  float dist = length(d);
  if (dist < 0.35) return 1.0;
  vec4 o = occRow(0.0, d / dist);
  float reach = top ? o.g : o.r;
  return 1.0 - smoothstep(reach - 0.04, reach + 0.3, dist);
}

/** 1 where the eye sees the floor point p, 0 where it cannot (soft edge). */
float visibility(vec2 p) { return visibilityOf(p, false); }

/** 1 ahead of the aim, down to 1 - focusDim behind it (the 150° focus cone). */
float focusAt(vec2 p) {
  vec2 d = p - uEye.xy;
  float dist = length(d);
  if (dist < 0.5) return 1.0;
  vec2 aim = vec2(cos(uFog2.x), sin(uFog2.x));
  float c = dot(d / dist, aim);
  float behind = 1.0 - smoothstep(uFog.w - 0.3, uFog.w + 0.08, c);
  return 1.0 - behind * uFog2.y * smoothstep(0.5, 2.5, dist);
}

/** How seen a point standing on the tile under p is (see the rules above): roofs always, low tops by the low-top reach. */
float seenAt(vec2 p) {
  float h = heightAt(ivec2(floor(p)));
  if (h >= WALL_H - 0.01) return 1.0;
  return visibilityOf(p, h > 0.0);
}

vec3 fogColor(vec3 col, float vis, float focus) {
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 unseen = mix(col, vec3(luma), uFog.y) * (1.0 - uFog.x);
  unseen *= mix(vec3(1.0), vec3(0.74, 0.86, 1.2), uFog.z);
  return mix(unseen, col, vis) * focus;
}

/** Darken, desaturate and cool what the eye cannot see (entities, particles: p is where they stand). */
vec3 applyFog(vec3 col, vec2 p) {
  if (uEye.w <= 0.0) return col;
  return fogColor(col, mix(1.0, seenAt(p), uEye.w), mix(1.0, focusAt(p), uEye.w));
}

/** The scene's surfaces: a wall face is judged from the open tile just in front of it. */
vec3 applyFogSurface(vec3 col, vec3 pos, vec3 n) {
  if (uEye.w <= 0.0) return col;
  vec2 p = pos.xy;
  float vis;
  if (abs(n.z) < 0.5) {
    p += n.xy * 0.06;
    vis = visibility(p);
  } else {
    vis = seenAt(p);
  }
  return fogColor(col, mix(1.0, vis, uEye.w), mix(1.0, focusAt(p), uEye.w));
}
`;
