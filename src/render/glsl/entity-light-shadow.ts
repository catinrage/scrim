/**
 * A body's shadow on the floor from a light close by (light and shadow: a column of sunlight, a spirit's orb — the
 * lights' own rows carry the walls' and the props' shadows, never a body's): the body's capsules (the same the sun
 * shadow is cast from: client/rig/pack.ts) thrown away from the light onto the floor. A capsule's end `z` up under a
 * light `zl` up lands zl / (zl − z) times as far from the light and as wide — so the shadow starts at the feet and
 * widens as it runs out, long from a low light, endless (capped) from one no higher than the head —, and a capsule's
 * shadow is the hull of its two ends' discs: analytic, with a penumbra that widens along the throw.
 *
 * It takes away only that light's share of the floor's light — its own fall-off there against the sun's and the
 * sky's (glsl/lighting.ts pointLights) —, so it fades out with the light's pool, hardly shows by day and never
 * darkens what the light does not reach.
 *
 * Its own small program: on the entities' prelude as every entity look is, but it lights nothing — the frame block's
 * sun and sky and its own fall-off are all it reads, and the smoke's veil over the floor (as the sun shadow).
 *
 * uP[0]: the light: x, y, its height over the floor (m), its reach (m)
 * uP[1]: capsule count (≤ 8), alpha (the body's fade), the light's brightness (luma, HDR), its fall-off coefficient
 * uP[2]: the body's foot x, y, the penumbra a metre of throw (m), how dark at most (0..1)
 * uExtra[2i] = (A.xyz, radius), uExtra[2i + 1] = (B.xyz, 0): world, heights over the floor
 */
import { ENTITY_PRELUDE } from "./entity-common";

/** The longest a capsule's end is thrown (× its distance from the light), and the widest its disc grows (m). */
export const LIGHT_SHADOW_THROW = 14;
export const LIGHT_SHADOW_WIDE = 1.6;

export const LIGHT_SHADOW_FS = /* glsl */ `${ENTITY_PRELUDE}
float lsLuma(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }

/** A capsule's end \`q\` (xyz, radius) thrown onto the floor from the light: where it lands (xy) and how wide (z). */
vec3 thrown(vec4 q, vec3 L) {
  float s = min(L.z / max(L.z - q.z, 1e-3), ${LIGHT_SHADOW_THROW.toFixed(1)});
  if (q.z >= L.z) s = ${LIGHT_SHADOW_THROW.toFixed(1)};
  return vec3(L.xy + (q.xy - L.xy) * s, min(q.w * s, ${LIGHT_SHADOW_WIDE.toFixed(1)}));
}

/** Distance from p to the hull of two discs (a, ra) and (b, rb): a tapered capsule. */
float hullDist(vec2 p, vec2 a, float ra, vec2 b, float rb) {
  vec2 ab = b - a;
  float h = dot(ab, ab);
  float d = ra - rb;
  // One disc inside the other (the capsule points at the light): the bigger one alone.
  if (h <= d * d + 1e-6) return ra > rb ? length(p - a) - ra : length(p - b) - rb;
  vec2 pa = p - a;
  vec2 q = vec2(abs(pa.x * ab.y - pa.y * ab.x), dot(pa, ab)) / h;
  vec2 c = vec2(sqrt(h - d * d), d);
  float k = c.x * q.y - c.y * q.x;
  float n = dot(q, q);
  if (k < 0.0) return sqrt(h * n) - ra;
  if (k > c.x) return sqrt(h * (n + 1.0 - 2.0 * q.y)) - rb;
  return dot(c, q) - ra;
}

void main() {
  vec2 P = vWorld;
  vec3 L = uP[0].xyz;
  float reach = uP[0].w;
  vec3 toL = vec3(L.xy - P, L.z);
  float dl = length(toL);
  float u = dl / max(reach, 1e-3);
  if (u >= 1.0) discard;
  int count = int(uP[1].x + 0.5);
  float pen = uP[2].z;
  float blur = 0.012 + pen * length(P - uP[2].xy);
  float a = 0.0;
  for (int i = 0; i < 8 + LOOP_ZERO; i++) {
    if (i >= count) break;
    vec3 A = thrown(uExtra[i * 2], L);
    vec3 B = thrown(vec4(uExtra[i * 2 + 1].xyz, uExtra[i * 2].w), L);
    float d = hullDist(P, A.xy, A.z, B.xy, B.z);
    a = max(a, 1.0 - smoothstep(-blur, blur, d));
  }
  if (a <= 0.002) discard;
  // The light's share of the floor's light here: its own fall-off (glsl/lighting.ts) against the sun and the sky.
  float fall = (1.0 - u * u) * (1.0 - u * u) / (1.0 + dl * dl * uP[1].w) * (L.z / max(dl, 1e-3));
  float mine = uP[1].z * fall;
  float rest = lsLuma(uSky.rgb) + lsLuma(uSunCol.rgb) * max(uSunDir.z, 0.0);
  float share = mine / max(mine + rest, 1e-4);
  outColor = vec4(0.0, 0.0, 0.0, a * share * uP[2].w * uP[1].y);
  // Smoke over the floor here hides it (smoke-veil.ts), as it hides the sun's.
  if (SMOKE_COUNT > 0) outColor *= smokeVeil(vec3(P, 0.0));
}
`;
