/**
 * Fog of war (part of LIGHTING, world+light track; PLAN §3 "Line of sight").
 *
 * visibility(p) reads occlusion row 0: how far the local eye sees toward p.
 * Past that reach the world is still drawn, but darker, desaturated and
 * cooler (uFog.xyz). A soft 150° forward focus cone (uFog.w, uFog2.xy) dims
 * what lies behind the aim a little, without hiding it.
 *
 * What counts as "seen" for a surface:
 *  - floors: the point itself;
 *  - wall faces: the open tile just in front of the face (applyFogSurface);
 *  - tops of low solids (crates, sandbags): seen from above, judged from the
 *    point pulled back toward the eye by up to a tile;
 *  - roofs and wall tops at wall height and above: always seen (CS2D draws
 *    the walls; only what stands on the floor behind them is hidden).
 * Requires the helpers at the top of LIGHTING (occRow, tileAt).
 */
export const FOG = /* glsl */ `
/** 1 where the eye sees the floor point p, 0 where it cannot (soft edge). */
float visibility(vec2 p) {
  if (uEye.w <= 0.0) return 1.0;
  vec2 d = p - uEye.xy;
  float dist = length(d);
  if (dist < 0.35) return 1.0;
  float reach = occRow(0.0, d / dist).r;
  return 1.0 - smoothstep(reach - 0.04, reach + 0.3, dist);
}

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

/** Where to judge how seen a point standing on the tile under p is (see the rules above); w: 1 for roofs (always seen). */
vec3 seenPoint(vec2 p) {
  float h = heightAt(ivec2(floor(p)));
  if (h >= WALL_H - 0.01) return vec3(p, 1.0);
  if (h > 0.0) {
    vec2 toEye = uEye.xy - p;
    float l = length(toEye);
    p += toEye / max(l, 1e-3) * min(l, 1.05);
  }
  return vec3(p, 0.0);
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
  vec3 sp = seenPoint(p);
  float vis = sp.z > 0.5 ? 1.0 : visibility(sp.xy);
  return fogColor(col, mix(1.0, vis, uEye.w), mix(1.0, focusAt(p), uEye.w));
}

/** The scene's surfaces: a wall face is judged from the open tile just in front of it. */
vec3 applyFogSurface(vec3 col, vec3 pos, vec3 n) {
  if (uEye.w <= 0.0) return col;
  vec3 sp = abs(n.z) < 0.5 ? vec3(pos.xy + n.xy * 0.06, 0.0) : seenPoint(pos.xy);
  float vis = sp.z > 0.5 ? 1.0 : visibility(sp.xy);
  return fogColor(col, mix(1.0, vis, uEye.w), mix(1.0, focusAt(sp.xy), uEye.w));
}
`;
