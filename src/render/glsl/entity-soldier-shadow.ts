/**
 * A body's shadows on the floor (soldier track): the sun shadow cast along
 * the sun's direction (long at golden hour) and a soft contact shadow under
 * it. The body is a handful of capsules (limbs, torso, head, the gun — the
 * CPU picks them, client/rig/pack.ts); a capsule's shadow on the floor is,
 * in a frame squashed by sin(elevation) along the sun's azimuth, exactly a
 * 2D capsule, so the silhouette is analytic, with a penumbra that widens
 * with height. The sun shadow takes away only the sun's share of the floor's
 * light, so it vanishes where the floor is already in a wall's shadow or
 * under a roof, and the shade it leaves is the sky's colour.
 *
 * uP[0]: base x, y, contact radius, local player (0/1: a faint ring)
 * uP[1]: capsule count (≤ 8), alpha, 0, 0
 * uExtra[2i] = (A.xyz, radius), uExtra[2i + 1] = (B.xyz, 0)
 */
import { SOLDIER_PRELUDE } from "./entity-soldier-common";

export const SHADOW_FS = /* glsl */ `${SOLDIER_PRELUDE}
float luma(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }

void main() {
  setupRay();
  vec2 P = rO.xy;
  vec2 base = uP[0].xy;
  int count = int(uP[1].x + 0.5);
  vec3 L = uSunDir.xyz;
  float sunA = 0.0;
  if (L.z > 0.03 && length(L.xy) > 1e-3) {
    vec2 d = normalize(L.xy);
    vec2 side = vec2(-d.y, d.x);
    float slope = length(L.xy) / L.z;
    vec2 Pp = vec2(dot(P - base, d) * L.z, dot(P - base, side));
    float pen = max(uSunCol.w, 0.005);
    for (int i = 0; i < 8 + LOOP_ZERO; i++) {
      if (i >= count) break;
      vec4 A = uExtra[i * 2];
      vec4 B = uExtra[i * 2 + 1];
      vec2 a = A.xy - d * slope * A.z - base;
      vec2 b = B.xy - d * slope * B.z - base;
      vec2 st = sdSegmentT(Pp, vec2(dot(a, d) * L.z, dot(a, side)), vec2(dot(b, d) * L.z, dot(b, side)));
      float h = mix(A.z, B.z, st.y);
      float blur = 0.01 + h * pen * 1.5;
      sunA = max(sunA, 1.0 - smoothstep(-blur, blur, st.x - A.w));
    }
    if (sunA > 0.002) {
      vec3 fp = vec3(P, 0.0);
      vec3 up = vec3(0.0, 0.0, 1.0);
      float ls = luma(uSunCol.rgb) * L.z * sunShadow(fp, up);
      float la = luma(ambientLight(fp, up) * wallAO(fp));
      sunA *= ls / max(ls + la, 1e-4);
    }
  }
  float r = uP[0].z;
  float dc = length(P - base);
  float contact = (1.0 - smoothstep(r * 0.25, r, dc)) * 0.42;
  float a = (1.0 - (1.0 - sunA * 0.94) * (1.0 - contact)) * uP[1].y;
  // The local player's faint ring, so you find yourself in a crowd.
  float ring = exp(-pow((dc - 0.5) / 0.008, 2.0)) * uP[0].w * uP[1].y;
  vec3 glowCol = vec3(1.0, 0.85, 0.55) * ring * 0.12;
  outColor = vec4(glowCol, a);
}
`;
