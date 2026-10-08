/**
 * A body's shadows on the floor (soldier track): the sun shadow cast along
 * the sun's direction (long at golden hour) and a soft contact shadow under
 * it. The body is a handful of capsules (limbs, torso, head, the gun — the
 * CPU picks them, client/rig/pack.ts); a capsule's shadow on the floor is,
 * in a frame squashed by sin(elevation) along the sun's azimuth, exactly a
 * 2D capsule, so the silhouette is analytic, with a penumbra that widens
 * with height. The sun shadow takes away only the sun's share of the floor's
 * light (sun, sky and the lamps, flashlights and flashes there), so it
 * vanishes where the floor is already in a wall's shadow or under a roof,
 * never darkens a flashlight's pool, and the shade it leaves is the sky's
 * colour.
 *
 * A thin ring on the ground round the feet helps find a soldier at play
 * zoom (PLAN §10): in its team look's colour, faint, painted rather than added and lit
 * like the floor so it holds its hue on bright sand; it fades out in close-ups.
 * The local player's is a little stronger and shows at every zoom. At night it
 * is as dim as the ground it is painted on: nothing of it glows — but a marked
 * body's (the local player's, a friend's: uP[1].z) keeps a little, so its side
 * can find it. Smoke over the floor hides both (smoke-veil.ts).
 * Round a crouched soldier the ring tightens (the crouch round): a low
 * profile, read at a glance at play zoom where the kneel itself is small.
 *
 * uP[0]: base x, y, contact radius, ring (0 none, 1 team, 2 local player)
 * uP[1]: capsule count (≤ 8), alpha, how much of its old glow the ring keeps at night (0 none .. 1: client/rig/draw.ts RING_GLOW), crouch (0 standing .. 1 crouched)
 * uP[2]: the ring's paint (linear: its team look's `ring`, client/looks/team-looks.ts), and how much of the shadow
 *        alone is hidden (0 none .. 1: a cloak its wearer sees — its shadow faded with its body, its ring whole)
 * uExtra[2i] = (A.xyz, radius), uExtra[2i + 1] = (B.xyz, 0)
 */
import { SOLDIER_PRELUDE } from "./entity-soldier-common";

export const SHADOW_FS = /* glsl */ `${SOLDIER_PRELUDE}
const float RING_RADIUS = 0.52;
/** A crouched soldier's ring is this much tighter (the crouch round). */
const float RING_CROUCHED = 0.2;
const float RING_ALPHA = 0.6;
const float RING_ALPHA_LOCAL = 0.8;
float luma(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }

void main() {
  setupRay();
  vec2 P = rO.xy;
  vec2 base = uP[0].xy;
  int count = int(uP[1].x + 0.5);
  vec3 L = uSunDir.xyz;
  vec3 fp = vec3(P, 0.0);
  vec3 up = vec3(0.0, 0.0, 1.0);
  // The floor's sun and sky here, computed once and only where a shadow or the ring needs them
  // (the quad is long at golden hour: a sun march on every pixel of it was most of its cost).
  float sunVis = -1.0;
  vec3 amb = vec3(0.0);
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
      sunVis = sunShadow(fp, up);
      amb = ambientLight(fp, up);
      vec3 pd = vec3(0.0);
      vec3 ps = vec3(0.0);
      pointLights(fp, up, 8.0, pd, ps);
      float ls = luma(uSunCol.rgb) * L.z * sunVis;
      float la = luma(amb * wallAO(fp));
      float lp = luma(pd);
      sunA *= ls / max(ls + la + lp, 1e-4);
    }
  }
  float r = uP[0].z;
  float dc = length(P - base);
  float contact = (1.0 - smoothstep(r * 0.2, r, dc)) * 0.5;
  float a = (1.0 - (1.0 - sunA * 0.94) * (1.0 - contact)) * uP[1].y * (1.0 - uP[2].w);
  // The ring: about a pixel and a half wide whatever the zoom.
  float kind = uP[0].w;
  float px = pxSize();
  float w = max(px * 0.85, 0.006);
  float line = exp(-pow((dc - RING_RADIUS * (1.0 - RING_CROUCHED * uP[1].w)) / w, 2.0));
  float night = darkness();
  bool local = kind > 1.5;
  float zoom = local ? 1.0 : smoothstep(0.007, 0.018, px);
  float o = line * zoom * step(0.5, kind) * uP[1].y * (local ? RING_ALPHA_LOCAL : RING_ALPHA);
  // Painted on the floor and lit like it (so it holds its hue in any light), plus a little glow in the shade of a
  // roof by day — and at night what a marked body's keeps of it (anyone else's: none).
  vec3 ringCol = vec3(0.0);
  if (o > 0.0) {
    if (sunVis < 0.0) {
      sunVis = sunShadow(fp, up);
      amb = ambientLight(fp, up);
    }
    vec3 irr = uSunCol.rgb * max(L.z, 0.0) * sunVis + amb;
    vec3 paint = uP[2].xyz;
    ringCol = paint * irr + paint * 0.06 * max(night * uP[1].z, coveredAt(base) * SHADE_DIM * (1.0 - night));
  }
  // Under the weather's mist, like the floor they lie on (weather-mist.ts: the shadow darkens the floor, not the mist).
  outColor = mistOver(vec4(ringCol * o, o + a * (1.0 - o)), fp);
  // Smoke over the floor here hides the shadow and the ring (smoke-veil.ts; the local player's stays a ghost).
  if (SMOKE_COUNT > 0) outColor *= max(smokeVeil(fp), local ? VEIL_LOCAL : 0.0);
}
`;
