import { ENTITY_PRELUDE } from "./entity-common";

/**
 * M0 placeholder soldier: a domed disc in team colours with a facing notch
 * (a bright wedge pointing along +x, the aim direction) and a dark rim.
 * The soldier track replaces it with entity-soldier (M2).
 *
 * uP[0]: team colour rgb, selected (0/1: local player ring)
 * uP[1]: body radius (m), time, 0, 0
 */
export const DISC_FS = /* glsl */ `${ENTITY_PRELUDE}
void main() {
  vec2 p = vLocal;
  float R = uP[1].x;
  float px = pxSize();
  Surf s = surfEmpty();
  float d = length(p) - R;
  vec2 grad = p / max(length(p), 1e-4);
  vec3 team = uP[0].rgb;
  // Body: a shallow dome in team colours with a darker rim.
  float body = cover(d, px);
  vec3 n = domeNormal(grad, d, R, 1.4);
  vec3 alb = mix(team * 0.45, team, smoothstep(0.0, -0.06, d));
  over(s, alb, n, vec3(0.0), 0.25, 24.0, body);
  // Facing notch: a pale wedge from the centre toward +x.
  float tip = R * 0.86;
  float wedge = cover(max(abs(p.y) - (tip - p.x) * 0.42, -p.x + 0.02), px);
  over(s, vec3(0.95, 0.92, 0.84), vec3(0.0, 0.0, 1.0), vec3(0.0), 0.3, 32.0, wedge * body);
  // Barrel stub beyond the rim so the facing reads at a glance.
  float barrel = cover(sdBox(p - vec2(R + 0.12, 0.0), vec2(0.14, 0.035)), px);
  over(s, vec3(0.12, 0.12, 0.13), vec3(0.0, 0.0, 1.0), vec3(0.0), 0.5, 40.0, barrel);
  // Local player: a thin bright ring on the ground plane of the quad.
  float ring = cover(abs(length(p) - (R + 0.07)) - 0.012, px) * uP[0].w;
  glow(s, vec3(1.0, 0.85, 0.5) * ring * 0.6);
  s.a = max(s.a, ring * 0.5);
  outColor = finish(s);
}
`;
