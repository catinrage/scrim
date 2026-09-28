/**
 * A blood pool while it still spreads (effects track): drawn every frame at
 * its current size, flat on the floor under everything else there, until it
 * stops and is baked into the world decal map once (DECAL_KIND.BloodPool).
 * So that hand-off shows nothing, it draws exactly what the decal map will
 * hold: the same shape (glsl/pool.ts) evaluated at the map's texel centres,
 * dropped where the ground is not the pool's (as a stamp is), blended as the
 * scene samples them, lit like the floor and fogged like it.
 *
 * uP[0] = centre x, y, radius, seed · uP[1] = rotation, alpha, the floor's
 * height, 0 · uP[2] = colour (albedo).
 */
import { DECAL_RES } from "../decal-layout";
import { ENTITY_PRELUDE } from "./entity-common";
import { POOL_SHAPE } from "./pool";

export const POOL_FS = /* glsl */ `${ENTITY_PRELUDE}
${POOL_SHAPE}
#define DECAL_RES ${DECAL_RES.toFixed(1)}

void main() {
  vec2 c = uP[0].xy;
  float R = uP[0].z;
  float seed = uP[0].w;
  float cr = cos(uP[1].x);
  float sr = sin(uP[1].x);
  float ground = uP[1].z;
  // The four texels of the decal map round this point, weighted as the scene's bilinear read weighs them.
  vec2 t = vWorld * DECAL_RES - 0.5;
  vec2 i0 = floor(t);
  vec2 f = t - i0;
  vec4 acc = vec4(0.0);
  for (int k = 0; k < 4 + LOOP_ZERO; k++) {
    vec2 o = vec2(float(k & 1), float(k >> 1));
    vec2 w = (i0 + o + 0.5) / DECAL_RES;
    if (abs(groundAt(w) - ground) > 0.12) continue;
    vec2 d = w - c;
    vec2 pool = poolShape(vec2(cr * d.x + sr * d.y, -sr * d.x + cr * d.y), R, seed, 1.0 / DECAL_RES);
    float a = pool.x * uP[1].y;
    float weight = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y);
    acc += vec4(uP[2].rgb * pool.y * a, a) * weight;
  }
  if (acc.a < 0.002) discard;
  // Lit as the floor it lies on (the scene's floor: its normal up, the walls' occlusion), fogged as the floor.
  vec3 pos = vec3(vWorld, ground);
  vec3 col = shade(pos, vec3(0.0, 0.0, 1.0), acc.rgb / acc.a, 0.04, 14.0, wallAO(pos));
  col = applyFogAt(col, vWorld, ground);
  outColor = vec4(col * acc.a, acc.a);
}
`;
