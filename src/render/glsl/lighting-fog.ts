/**
 * Fog of war (part of LIGHTING, world+light track; PLAN §3 "Line of sight").
 *
 * visibilityAt(p, z) reads occlusion row 0 — the eye's, built like a light's
 * row from eye height (glsl/occlusion.ts) — the way a light's shadow is read
 * (rowLight): the one 2.5D line rule from the eye (EYE_HEIGHT) to the point
 * at its height, the sim's lineOfSight — and, while the camera shows far more
 * than the soldier sees in play (a mortar's targeting view), only inside its
 * own view (uEyeView: client/visibility.ts `bound`). Past that the world is still drawn,
 * but darker, desaturated and cooler (uFog.xyz). A soft 150° forward focus
 * cone (uFog.w, uFog2.xy) dims what lies behind the aim a little, without
 * hiding it.
 *
 * What counts as "seen" for a surface:
 *  - floors: the point itself at its height (0): the floor just behind a low
 *    wall is in its shadow, up to about 2.5 × the distance of its far edge,
 *    and seen again beyond;
 *  - wall faces: the open tile just in front of the face, at the face
 *    point's height (applyFogSurface): a wall's upper courses behind a low
 *    wall are seen, its foot is not;
 *  - tops of low solids (crates, sandbags): at their top — seen over any
 *    low run in front of them;
 *  - roofs and wall tops at wall height and above: always seen (CS2D draws
 *    the walls; only what stands on the floor behind them is hidden) — and
 *    so are the arcade's awnings on its roof line (roofOut, entity-props.ts);
 *  - entities and particles: at their own height (applyFogAt): a soldier is
 *    judged at eye height (seen eye to eye, as the systems draw it), a
 *    grenade in the air over a low wall is seen, a spark at its foot is not.
 *    The weather's mist (weather-mist.ts) is always taken where the thing
 *    itself is: a soldier's or a prop's fragment at its own point and height.
 * Requires the helpers of LIGHTING (rowLight, heightAt).
 */
export const FOG = /* glsl */ `
/** 1 where the eye (or any shared ally eye) sees the point p, z above the floor (soft edges), 0 where none can. */
float visibilityAt(vec2 p, float z) {
  if (uEye.w <= 0.0) return 1.0;
  float vis = 0.0;
  for (int i = -1; i < int(uFog2.w); i++) {
    vec4 e = i < 0 ? uEye : uSharedEye[i], v = i < 0 ? uEyeView : uSharedEyeView[i];
    vec2 r = v.zw - abs(p - v.xy);
    float f = v.z > 0.0 ? smoothstep(-0.3, 0.3, min(r.x, r.y)) : 1.0;
    vis = max(vis, length(p - e.xy) < 0.35 ? 1.0 : f * rowLight(i < 0 ? 0.0 : -SHARED_EYE_ROW0 - float(i), e.xy, e.z, vec3(p, z)));
  }
  return vis;
}

/** 1 where the eye sees the floor point p, 0 where it cannot (soft edge). */
float visibility(vec2 p) { return visibilityAt(p, 0.0); }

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

/** How seen a point z above the floor over the tile under p is: roofs always, else at max(z, the ground there). */
float seenAtZ(vec2 p, float z) {
  float h = heightAt(ivec2(floor(p)));
  if (h >= WALL_H - 0.01) return 1.0;
  return visibilityAt(p, max(z, h));
}

/** How seen a point standing on the tile under p is: the floor, a low top, or a roof (always). */
float seenAt(vec2 p) { return seenAtZ(p, 0.0); }

vec3 fogColor(vec3 col, float vis, float focus) {
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 unseen = mix(col, vec3(luma), uFog.y) * (1.0 - uFog.x);
  unseen *= mix(vec3(1.0), vec3(0.74, 0.86, 1.2), uFog.z);
  return mix(unseen, col, vis) * focus;
}

/** The fog of war alone: darken, desaturate and cool what the eye cannot see at p, z above the floor. */
vec3 warFogAt(vec3 col, vec2 p, float z) {
  if (uEye.w <= 0.0) return col;
  return fogColor(col, mix(1.0, seenAtZ(p, z), uEye.w), mix(1.0, focusAt(p), uEye.w));
}

/**
 * The fog of war at p, z above the floor (entities, particles), then the
 * weather's mist at the same point. A thing judged by the fog of war
 * somewhere else than it stands (a soldier at his eyes, a prop over its
 * base) takes warFogAt there and applyMist at its own point instead.
 */
vec3 applyFogAt(vec3 col, vec2 p, float z) { return applyMist(warFogAt(col, p, z), vec3(p, z)); }

/** The same judged on the ground under p (a thing lying there). */
vec3 applyFog(vec3 col, vec2 p) { return applyFogAt(col, p, 0.0); }

/** The scene's surfaces: a wall face is judged from the open tile just in front of it, at its height; then the mist. */
vec3 applyFogSurface(vec3 col, vec3 pos, vec3 n) {
  if (uEye.w > 0.0) {
    // Where it is judged, and how high: a face from the open tile in front of it at its own height, a top as seenAtZ
    // judges it (a roof always seen) — through one visibilityAt (FXC inlines every call site).
    vec2 p = pos.xy;
    float z = pos.z;
    bool roof = false;
    if (abs(n.z) < 0.5) {
      p += n.xy * 0.06;
    } else {
      float h = heightAt(ivec2(floor(p)));
      roof = h >= WALL_H - 0.01;
      z = max(z, h);
    }
    float vis = 1.0;
    if (!roof) vis = visibilityAt(p, z);
    col = fogColor(col, mix(1.0, vis, uEye.w), mix(1.0, focusAt(p), uEye.w));
  }
  return applyMist(col, pos);
}
`;
