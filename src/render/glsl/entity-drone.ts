/**
 * The drone's own entity shader (docs/tracks/drone.md; its airframe is the model shader's, client/looks/drone/):
 *
 * - mode 0, **its shadow**: the quad's silhouette — its body and arms solid, its rotors' blur a faint disc — cast by
 *   the sun onto the ground under it: each floor point looks up along the sun's direction to the drone's height, so the
 *   shadow slides off with the sun's angle (long at golden hour) and softens with the height (the sun's penumbra). Only
 *   where the ground is the plane it is drawn on, only where the sun reaches (not in another shadow), as dark as the
 *   sun's share of the light there: none at night.
 * - mode 1, **a light's glow**: a soft halo with a hot core (additive), for its nav lights and its strobe — the model's
 *   emissive parts are a pixel or two at play zoom; the halo is what reads, and blooms, at night.
 * - mode 2, **a powered field**: a thin segmented ring rotating around an emitter, additive at its own height.
 *
 * uP[0]: the drone's x, y, height (its airframe), yaw (mode 0); uP[1]: mode, the drawn scale (mode 0), the ground's
 * height (mode 0), strength; uP[2]: the glow's colour, core share (mode 1) or segment count (mode 2).
 * In shadow mode uP[2].w > 0 selects that many uExtra ellipses (x/y centre, half extents); zero keeps the quad.
 */
import { ENTITY_PRELUDE } from "./entity-common";
import { DRONE_ARM as ARM, DRONE_ROTOR_R as ROTOR_R } from "../render-constants";

export const DRONE_FS = /* glsl */ `${ENTITY_PRELUDE}
#define ARM ${ARM.toFixed(4)}
#define ROTOR_R ${ROTOR_R.toFixed(4)}

float luma3(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }

/** The quad's silhouette at q (its frame, m): x solid (body, arms, motors), y its rotors' discs. Negative inside. */
vec2 quadShape(vec2 q) {
  float body = sdRoundBox(q - vec2(0.006, 0.0), vec2(0.11, 0.05), 0.02);
  vec2 a = abs(q);
  // The arms (diagonals out to the motors) and the motors' bells.
  float arm = abs(a.x - a.y) * 0.7071 - 0.011;
  arm = max(arm, max(a.x, a.y) - ARM);
  float motor = length(a - vec2(ARM)) - 0.026;
  float rotor = length(a - vec2(ARM)) - ROTOR_R;
  return vec2(min(min(body, arm), motor), rotor);
}

void main() {
  if (uP[1].x < 0.5) {
    vec3 L = uSunDir.xyz;
    if (L.z < 0.04) discard;
    float g = uP[1].z;
    float h = uP[0].z - g;
    // Up along the sun from this floor point to the drone's height: where the drone would have to be to shade it.
    vec2 Q = vWorld + L.xy / L.z * h - uP[0].xy;
    float c = cos(uP[0].w);
    float s = sin(uP[0].w);
    float sc = max(uP[1].y, 1e-3);
    vec2 q = vec2(c * Q.x + s * Q.y, -s * Q.x + c * Q.y) / sc;
    // The sun's penumbra at its height, a little tighter than a true sun's (so a small drone's shadow keeps its shape).
    float blur = (0.012 + h / L.z * max(uSunCol.w, 0.004) * 0.5) / sc;
    float cov;
    if (uP[2].w > 0.5) {
      float d = 10.0;
      for (int i = 0; i < 8 + LOOP_ZERO; i++) {
        if (i >= int(uP[2].w)) break;
        vec4 part = uExtra[i];
        vec2 radii = max(part.zw, vec2(0.001));
        d = min(d, (length((q - part.xy) / radii) - 1.0) * min(radii.x, radii.y));
      }
      cov = 1.0 - smoothstep(-blur, blur, d);
    } else {
      vec2 d = quadShape(q);
      cov = max(1.0 - smoothstep(-blur, blur, d.x), (1.0 - smoothstep(-blur, blur, d.y)) * 0.38);
    }
    if (cov < 0.004) discard;
    if (abs(groundAt(vWorld) - g) > 0.2) discard;
    vec3 fp = vec3(vWorld, g);
    vec3 up = vec3(0.0, 0.0, 1.0);
    float sunVis = sunShadow(fp, up);
    if (sunVis < 0.01) discard;
    float ls = luma3(uSunCol.rgb) * L.z * sunVis;
    float la = luma3(ambientLight(fp, up) * wallAO(fp));
    float a = cov * uP[1].w * ls / max(ls + la, 1e-4);
    outColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  // A light's glow: a wide soft halo and a hot core.
  float r = length(vLocal) / max(uHalf.x, 1e-4);
  if (r > 1.0) discard;
  if (uP[1].x > 1.5) {
    float band = (r - 0.78) * 75.0;
    float angle = atan(vLocal.y, vLocal.x) / TAU;
    float phase = fract(angle * uP[2].w - TIME * 0.28);
    float segments = smoothstep(0.04, 0.12, phase) * (1.0 - smoothstep(0.78, 0.94, phase));
    float ring = exp(-band * band) * segments;
    outColor = vec4(uP[2].rgb * ring * uP[1].w, 0.0);
    return;
  }
  float halo = exp(-r * r * 6.0) * (1.0 - r);
  float core = exp(-r * r * 90.0);
  vec3 col = uP[2].rgb * (halo + core * uP[2].w) * uP[1].w;
  outColor = vec4(col, 0.0);
}
`;
