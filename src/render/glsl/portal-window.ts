/**
 * A portal's window (the portal gun; render/portal-views.ts): the live view
 * round the other end of its pair, laid on the floor in front of this end as
 * a half ellipse — `reach` out from the face, `wide` either side — and ringed
 * by a swirling rim of energy in its colour.
 *
 * The quad covers the window on the floor (z 0), depth-tested against the
 * frame's scene (a wall's top in front hides it; the floor lets it show) and
 * drawn before the entities, so soldiers, grenades and sparks stand on it.
 * Each pixel is a floor point `u` along and `w` out from this end; it shows
 * the other end's view where that end's floor point `u` along and `w` out
 * lies (the view was rendered with its camera over it: `uSub`), turned a
 * little about the portal's foot toward the rim, tinted to the portal's deep
 * colour at the edge, where streaks of energy flow round. The frame's own fog
 * of war darkens it where the eye does not see this floor (`warFogAt`).
 *
 * Uniforms: uWin (this end: centre xy, outward normal xy), uFrom (the other
 * end's), uSize (reach, wide, open 0..1, shows 0..1), uSub (the view's camera
 * xy, its half size, seed), uRim (rim colour rgb, a flare 0..1), uCore (deep
 * colour rgb, 0); uView the view's texture.
 */
import { HEADER, NOISE, SDF, WORLD } from "./common";
import { LIGHTING } from "./lighting";

export const WINDOW_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
uniform vec4 uWin;
uniform vec4 uSize;
out vec2 vLocal;
out vec2 vWorld;
void main() {
  vec2 n = uWin.zw;
  vec2 t = vec2(-n.y, n.x);
  // The half ellipse and its halo: across the face, and from just behind its line to past the window's reach.
  float m = 0.45;
  vec2 local = vec2(aCorner.x * (uSize.y + m), mix(-0.05, uSize.x + m, aCorner.y * 0.5 + 0.5));
  vec2 w = uWin.xy + t * local.x + n * local.y;
  vLocal = local;
  vWorld = w;
  gl_Position = projectWorld(w, 0.0);
}
`;

export const WINDOW_FS = /* glsl */ `${HEADER}
${NOISE}
${SDF}
${WORLD}
${LIGHTING}
uniform sampler2D uView;
uniform vec4 uWin;
uniform vec4 uFrom;
uniform vec4 uSize;
uniform vec4 uSub;
uniform vec4 uRim;
uniform vec4 uCore;
in vec2 vLocal;
in vec2 vWorld;
out vec4 outColor;

/** The other end's floor point u along and w out from it, as a coordinate in its view's texture. */
vec2 viewUv(vec2 q) {
  vec2 n = uFrom.zw;
  vec2 t = vec2(-n.y, n.x);
  vec2 p = uFrom.xy + t * q.x + n * q.y;
  return vec2(0.5 + (p.x - uSub.x) / (2.0 * uSub.z), 0.5 - (p.y - uSub.y) / (2.0 * uSub.z));
}

void main() {
  float open = clamp(uSize.z, 0.0, 1.0);
  float reach = max(uSize.x * open, 1e-3);
  float wide = max(uSize.y * open, 1e-3);
  vec2 q = vLocal;
  if (q.y < 0.0) discard;
  // 0 at the portal's foot, 1 on the rim.
  float r = length(vec2(q.x / wide, q.y / reach));
  if (r > 1.55) discard;
  float t = TIME + uSub.w * 17.0;
  float ang = atan(q.y, q.x);
  // The view, turned a little about the foot toward the rim, rippling.
  float twist = smoothstep(0.45, 1.0, r) * (0.22 + 0.08 * sin(t * 1.3 + r * 7.0));
  float c = cos(twist);
  float s = sin(twist);
  vec2 sq = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  sq *= 1.0 + 0.035 * sin(r * 22.0 - t * 4.0) * smoothstep(0.6, 1.0, r);
  float show = clamp(uSize.w, 0.0, 1.0);
  vec3 view = texture(uView, viewUv(sq)).rgb;
  // Where the view does not show (a lone portal's whole window): energy spiralling out of the portal's foot.
  float spiral = fbm(vec2(ang * 2.0 + log(max(r, 0.04)) * 3.2 - t * 1.1, t * 0.25 + r * 1.3), 4);
  float sw = clamp(spiral * 0.65 + 0.5, 0.0, 1.0);
  vec3 swirl = uCore.rgb * (0.2 + 0.95 * sw * sw) + uRim.rgb * pow(sw, 6.0) * 0.55;
  vec3 base = mix(swirl, view, show);
  // Toward the rim the view sinks into the portal's deep colour; energy flows round it.
  float edge = smoothstep(0.62, 1.0, r);
  float flow = fbm(vec2(ang * 2.6 - t * 1.4, r * 7.0 - t * 0.9), 3);
  float streak = pow(clamp(flow * 0.5 + 0.5, 0.0, 1.0), 3.0);
  vec3 col = mix(base, uCore.rgb * (0.55 + 0.6 * streak), edge * edge * 0.7);
  col += uRim.rgb * streak * edge * edge * 0.35;
  // The rim: a hot ring with a shimmer along it; a faint halo on the floor outside, gone well inside the quad.
  float flicker = 0.85 + 0.15 * sin(t * 9.0 + ang * 5.0) + 0.25 * uRim.w;
  float ring = exp(-pow((r - 1.0) / 0.035, 2.0)) * flicker;
  float halo = r > 1.0 ? exp(-(r - 1.0) * 16.0) * 0.2 * (1.0 - smoothstep(1.05, 1.11, r)) : 0.0;
  float inside = (1.0 - smoothstep(0.985, 1.005, r)) * open;
  vec3 glow = uRim.rgb * (ring * 1.6 + halo) * open;
  // The frame's own fog of war on the floor where it lies.
  col = warFogAt(col, vWorld, 0.0);
  glow *= mix(0.55, 1.0, visibilityAt(vWorld, 0.0));
  outColor = vec4(col * inside + glow, inside);
}
`;
