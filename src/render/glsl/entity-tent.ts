/**
 * A tent's canvas (Buildings: client/build/canvas.ts draws it over the tent's frame, a model): a ridge along the
 * tent's facing and the cloth falling from it to the eaves either side — sagging between the ridge pole and the
 * eave poles, waves of wind running over it, its scalloped valance fluttering past the eaves — with its seams, a
 * mark on each slope (a red cross on a white disc), and the weather on it. The camera's ray is met with the two
 * slopes, then once more with the cloth's own shape; its normal carries the waves, so the light moves on it.
 *
 * Part of the overhead layer (drawn over what moves under it; lit through by a lamp under it: canvas lets light
 * through). It is drawn less (uP[0].w) while someone the player sees stands under it, torn where the building is
 * hurt, unrolled along the ridge while it is being put up, and as a plan held up it is light in the plan's colour.
 *
 * uP[0]: centre x, y; facing (rad: the ridge runs along it); how much of it is there (1 whole .. 0 seen through)
 * uP[1]: half length along the ridge, half width (ridge to eave), the eaves' height, the ridge's (m)
 * uP[2]: seed; unrolled (0..1: how far along the ridge the cloth is over the frame); torn (0..1); plan (0: cloth,
 *        1: a plan that may stand — green, 2: one that may not — red)
 * uP[3]: the cloth's colour; how far the valance hangs past the eaves (m)
 * uExtra[0]: the mark's colour, its disc's radius (m; 0: no mark)
 * The quad lies on the floor.
 */
import { PROP_PRELUDE } from "./entity-props";
import { OVERHEAD_GLSL } from "./overhead";

export const TENT_FS = /* glsl */ `${PROP_PRELUDE}
${OVERHEAD_GLSL}
void main() {
  setupRay();
  vec2 c = uP[0].xy;
  float rot = uP[0].z;
  float hl = uP[1].x;
  float hw = uP[1].y;
  float zE = uP[1].z;
  float zR = uP[1].w;
  float seed = uP[2].x;
  float torn = uP[2].z;
  float plan = uP[2].w;
  // The ray in the tent's frame: x along the ridge, y across it.
  vec2 o = rotV(rayO - c, -rot);
  vec2 d = rotV(rayD, -rot);
  float slope = (zR - zE) / hw;
  // Each slope is a plane falling from the ridge: the ray meets the one on its own side, the higher of the two first.
  float zp = (zR - slope * o.y) / (1.0 + slope * d.y);
  float zm = (zR + slope * o.y) / (1.0 - slope * d.y);
  float side = (o.y + d.y * zm <= 0.0 && (zm > zp || o.y + d.y * zp < 0.0)) ? -1.0 : 1.0;
  float z = side > 0.0 ? zp : zm;
  vec2 q = o + d * z;
  // The cloth's own shape: it hangs between the ridge and the eave, and the wind runs waves along it.
  float gust = uEnv.z;
  float amp = 0.018 + 0.035 * gust;
  float s = clamp(abs(q.y) / hw, 0.0, 1.0);
  float bay = sin(s * PI);
  float w1 = q.x * 2.3 + side * 1.7 - TIME * (2.2 + gust * 2.5) + seed * 9.0;
  float w2 = q.x * 5.1 - abs(q.y) * 3.0 + TIME * (3.1 + gust * 3.0) + seed * 4.0;
  float wave = 0.6 * sin(w1) + 0.4 * sin(w2);
  float hang = -0.07 + wave * amp;
  // Once more, with that.
  z = (zR + bay * hang - slope * side * o.y) / (1.0 + slope * side * d.y);
  q = o + d * z;
  float av = abs(q.y);
  s = av / hw;
  // Where it ends: past the eaves in a scalloped valance that flutters, at the ends of the ridge, and — while it is
  // being put up — where it has been drawn over the frame so far.
  float px = pxSize();
  float over = uP[3].w;
  float flutter = sin(TIME * (5.0 + gust * 5.0) + q.x * 7.0 + seed * 20.0) * 0.012 * (0.4 + gust);
  float eave = hw + over + (sin(q.x * TAU * 1.6 + seed * 5.0) * 0.5 + 0.5) * 0.05 + flutter;
  float end = hl + 0.5 * over;
  float drawn = mix(-end, end, uP[2].y);
  float a = (1.0 - smoothstep(eave - px, eave + px, av)) * (1.0 - smoothstep(end - px, end + px, abs(q.x))) * (1.0 - smoothstep(drawn - px, drawn + px, q.x) * step(uP[2].y, 0.999));
  float hole = 1.0;
  if (torn > 0.0) {
    // Hurt: holes torn and burnt through it, more of them the worse it is.
    hole = vnoise(q * 1.5 + seed * 31.0) * 0.75 + vnoise(q * 5.0 - seed * 17.0) * 0.25;
    a *= smoothstep(torn * 0.6, torn * 0.6 + 0.03, hole);
  }
  vec4 col = vec4(0.0);
  if (a > 0.0) {
    // Seen through, its hem, its ends and its ridge seam stay: the eye still reads a roof there.
    float rim = max(max(smoothstep(hw - 0.1, hw + 0.02, av), smoothstep(end - 0.12, end - 0.02, abs(q.x))), 1.0 - smoothstep(0.02, 0.07, av));
    a *= mix(uP[0].w, 1.0, rim * 0.5);
    vec3 p = vec3(rotV(q, rot) + c, z);
    if (plan > 0.5) {
      // A plan held up: light in the plan's colour, its seams brighter.
      vec3 tint = plan > 1.5 ? vec3(1.0, 0.13, 0.08) : vec3(0.16, 1.0, 0.4);
      float seam = 1.0 - smoothstep(0.02, 0.05, min(av, abs(fract(q.x + 0.5) - 0.5)));
      col = vec4(tint * (0.2 + 0.35 * seam + 0.15 * s) * (0.85 + 0.15 * sin(TIME * 4.5)) * a, a * 0.55);
    } else {
      // The normal: the slope's, leaned by the hang and the waves.
      float dwave = 0.6 * 2.3 * cos(w1) + 0.4 * 5.1 * cos(w2);
      // Creases run down the cloth from the ridge, deeper toward the eaves where it hangs loose.
      float fold = cos(q.x * 8.5 + 3.0 * vnoise(q * 1.1 + seed * 13.0)) * 0.11 * (0.35 + 0.65 * s);
      float du = bay * amp * dwave + fold;
      float dv = PI * cos(min(s, 1.0) * PI) / hw * hang - bay * amp * 1.2 * cos(w2);
      vec3 n = normalize(vec3(-du, side * (slope - dv), 1.0));
      n.xy = rotV(n.xy, rot);
      // The cloth: its weave, a seam every metre along it and one down the ridge, the hem at the eaves.
      vec3 alb = uP[3].rgb * (0.9 + 0.1 * vnoise(q * vec2(9.0, 12.0) + seed * 7.0));
      float seam = 1.0 - smoothstep(0.012, 0.03 + px, min(av, abs(fract(q.x + 0.5) - 0.5)));
      alb *= 1.0 - 0.22 * seam;
      alb *= 1.0 - 0.18 * smoothstep(hw - 0.03, hw + 0.02, av);
      // Weathered down the slopes.
      alb = mix(alb, alb * vec3(0.86, 0.84, 0.78), s * (0.3 + 0.4 * vnoise(q * 2.2 + seed * 3.0)));
      vec4 mark = uExtra[0];
      if (mark.w > 0.0) {
        // Its mark on each slope: a white disc and the cross on it (measured along the cloth).
        vec2 m = vec2(q.x, (s - 0.5) * hw * sqrt(1.0 + slope * slope));
        float disc = 1.0 - smoothstep(mark.w - px, mark.w + px, length(m));
        vec2 am = abs(m);
        float arm = mark.w * 0.27;
        float reach = mark.w * 0.72;
        float cross = (1.0 - smoothstep(arm - px, arm + px, min(am.x, am.y))) * (1.0 - smoothstep(reach - px, reach + px, max(am.x, am.y)));
        alb = mix(alb, vec3(0.84, 0.83, 0.79), disc * 0.92);
        alb = mix(alb, mark.rgb, cross);
      }
      // Charred round its holes.
      if (torn > 0.0) alb *= mix(0.2, 1.0, smoothstep(torn * 0.6 + 0.02, torn * 0.6 + 0.2, hole));
      // Lit as a roof is — open to the sky: the tiles under it are roofed (by this very cloth), and a point under
      // a roof's height would be judged in its shade.
      col = litLayer(alb, n, vec3(0.0), 0.03, 8.0, a, vec3(p.xy, max(p.z, ROOF_H)));
      // Canvas lets light through: it glows over a lamp under it by night.
      col.rgb += alb * lightBelow(p - vec3(0.0, 0.0, 0.08)) * 0.32 * col.a;
#ifndef NO_WEATHER
      // Rain beads on it, holding the sky.
      float wet = uWeather2.x;
      if (wet > 0.0) col.rgb += uSky.rgb * 0.5 * rainBeads(p.xy, px, wet) * col.a;
#endif
    }
  }
  propOut(col, c, a > 0.0 ? z : 0.0);
}
`;
