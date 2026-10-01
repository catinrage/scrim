import { ENTITY_PRELUDE } from "./entity-common";

/**
 * Ice on a body (the freeze grenade: client/systems/status-ice.ts draws it, by its status look's `ice` body): its own
 * small entity program, so the soldier's stays as it is.
 *
 *  - shell (uP[1].w = 0): a translucent shell of ice over the body from above — a lumpy outline round the shoulders
 *    and the arms out to the gun, spikes of ice jutting off it, faceted crystals glinting where the light catches
 *    them (each crystal its own tilt), frost speckled white, thicker-looking at its rim — the body showing through it
 *    tinted pale blue. Drawn over the soldier, just above its head (it writes no depth).
 *  - crust (uP[1].w = 1): the ice round its feet, on the floor, its spikes running out along the ground.
 *
 * As it thaws (uP[0].w: 0 whole .. 1 gone) the crystals' edges open white and piece by piece they fall away (the
 * shards that fall are particles: client/systems/cryo-fx.ts).
 *
 * uP[0]: seed, thickness (0..1: a frozen body's whole shell, a chill's sheen), spikes (0..1), crack (0..1)
 * uP[1]: the ice's tint (albedo), mode (0 shell, 1 crust)
 * uP[2]: how far forward the arms and the gun reach (m), 0, 0, 0
 */
export const ICE_FS = /* glsl */ `${ENTITY_PRELUDE}
#define ICE_SPIKES 9

/** The ice's outline at p (local m, x along the aim): a lumpy shell (or a crust round the feet) and its spikes. */
float iceSd(vec2 p, bool crust, float seed, float spikes, float gun) {
  float d;
  if (crust) {
    d = length(p * vec2(1.0, 0.9)) - 0.4;
  } else {
    d = sdEllipse(p - vec2(-0.03, 0.0), vec2(0.26, 0.34));
    d = min(d, sdSegment(p, vec2(0.05, 0.03), vec2(gun, 0.05)) - 0.1);
  }
  // A lumpy, chipped rim.
  float a = atan(p.y, p.x);
  d += (vnoise(vec2(a * 2.6 + seed * 7.0, seed * 13.0)) - 0.5) * 0.07 + (vnoise(p * 18.0 + seed) - 0.5) * 0.025;
  if (spikes <= 0.0) return d;
  // Spikes of ice jutting out of it, each its own length and width.
  for (int k = 0; k < ICE_SPIKES + LOOP_ZERO; k++) {
    float h = fract(sin(float(k) * 12.9898 + seed * 78.233) * 43758.5453);
    float ang = (float(k) + h * 0.8) * (TAU / float(ICE_SPIKES));
    vec2 dir = vec2(cos(ang), sin(ang));
    float r0 = crust ? 0.28 : 0.2;
    float L = (crust ? 0.22 + 0.3 * h : 0.1 + 0.22 * h) * spikes;
    float w = (crust ? 0.07 : 0.055) * (0.7 + 0.6 * fract(h * 7.1));
    float u = dot(p, dir) - r0;
    float v = abs(dot(p, vec2(-dir.y, dir.x)));
    d = min(d, max(v - w * (1.0 - clamp(u / max(L, 1e-3), 0.0, 1.0)), max(-u, u - L)));
  }
  return d;
}

void main() {
  vec2 p = vLocal;
  float seed = uP[0].x;
  float thick = clamp(uP[0].y, 0.0, 1.0);
  float spikes = uP[0].z;
  float crack = clamp(uP[0].w, 0.0, 1.0);
  vec3 tint = uP[1].rgb;
  bool crust = uP[1].w > 0.5;
  float gun = uP[2].x;
  float px = pxSize();
  float d = iceSd(p, crust, seed, spikes, gun);
  float cov = cover(d, px);
  if (cov <= 0.002) discard;
  // Rounded at its rim (the outline's slope), faceted by its crystals, each tilted its own way.
  float e = 0.012;
  vec2 g = vec2(iceSd(p + vec2(e, 0.0), crust, seed, spikes, gun) - d, iceSd(p + vec2(0.0, e), crust, seed, spikes, gun) - d) / e;
  vec3 n = domeNormal(g, d, crust ? 0.08 : 0.14, crust ? 1.2 : 2.2);
  vec3 vc = voronoi(p * (crust ? 9.0 : 11.0) + seed * 3.0);
  vec2 tilt = hash2(ivec2(int(vc.z * 9973.0), 7)) - 0.5;
  n = normalize(n + vec3(tilt * 0.9, 0.0));
  // Thawing: the crystals' edges open white, and piece by piece they fall away.
  float edge = 1.0 - smoothstep(0.0, 0.05 + crack * 0.05, vc.y);
  if (crack > 0.0 && fract(vc.z * 17.31) < crack * 1.15 - 0.15) discard;
  // Translucent over the body, thicker-looking at its rim and in its spikes; frost speckled white over it.
  float rim = 1.0 - smoothstep(0.0, crust ? 0.07 : 0.1, -d);
  float frost = smoothstep(0.55, 0.85, vnoise(p * 34.0 + seed * 5.0)) * (0.4 + 0.6 * rim);
  float a = cov * thick * (crust ? 0.5 + 0.3 * rim : 0.48 + 0.4 * rim);
  a = max(a, cov * edge * crack * 0.85);
  vec3 alb = mix(tint, vec3(0.92, 0.96, 1.0), max(frost * 0.75, edge * (0.2 + 0.8 * crack)));
  Surf s = surfEmpty();
  over(s, alb, n, tint * 0.012, 1.7, 110.0, a);
  outColor = finish(s);
}
`;
