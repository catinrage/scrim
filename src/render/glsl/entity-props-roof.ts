/**
 * Roof props and awnings (world+light track).
 *
 * ROOF_FS: a dome (lime-washed, or glazed turquoise, with a finial) or a vent
 * (a louvred box with a cap) on a tall roof. uP[0]: x, y, kind (0 dome,
 * 1 vent), facing. uP[1]: seed, scale. The quad lies on the roof (z = 3).
 *
 * AWNING_FS: a striped canvas awning over an arcade opening, sloping down
 * toward the open side and overhanging it, with a scalloped valance that
 * flutters in the wind. uP[0]: tile centre xy, slope direction xy (unit).
 * uP[1]: seed, opacity (it fades while a soldier stands under it), 0, 0.
 * The quad lies at the awning's height. The fog of war sees it as the roof it
 * hangs from (roofOut: always seen), not the floor tile under it. Part of the
 * overhead layer (the overhead round): drawn over what flies under it, beaded
 * by the rain, lit through by the lamps under it (canvas lets light through).
 */
import { PROP_PRELUDE } from "./entity-props";
import { OVERHEAD_GLSL } from "./overhead";

export const ROOF_FS = /* glsl */ `${PROP_PRELUDE}
vec4 domeProp(vec2 c, float seed, float s, out float zOut) {
  float roof = uEnt.z;
  float r = 0.74 * s;
  vec3 ctr = vec3(c, roof - 0.18 * r);
  vec3 n;
  vec4 col = vec4(0.0);
  zOut = 0.0;
  bool glazed = seed > 0.68;
  // The finial: a small ball and spike on the crown.
  float zf = hitCylinder(c, 0.02, ctr.z + r, ctr.z + r + 0.32, n);
  if (zf > 0.0) { col = litLayer(vec3(0.5, 0.4, 0.2), n, vec3(0.0), 1.0, 60.0, 1.0, rayPoint(zf)); zOut = zf; }
  float zb = hitSphere(vec3(c, ctr.z + r + 0.08), 0.055, n);
  if (zb > 0.0 && col.a < 0.99) { col = under(col, litLayer(vec3(0.55, 0.42, 0.2), n, vec3(0.0), 1.0, 60.0, 1.0, rayPoint(zb))); zOut = max(zOut, zb); }
  float zd = hitSphere(ctr, r, n);
  if (zd > roof && col.a < 0.99) {
    vec3 p = rayPoint(zd);
    vec3 q = p - ctr;
    float lat = asin(clamp(q.z / r, -1.0, 1.0));
    float lon = atan(q.y, q.x);
    vec3 alb;
    float spec;
    float gloss;
    if (glazed) {
      // Glazed tiles in ribs, with a pale band at the base.
      float rib = smoothstep(0.35, 0.5, abs(fract(lon / TAU * 16.0) - 0.5));
      float course = smoothstep(0.4, 0.5, abs(fract(lat * 9.0) - 0.5));
      alb = mix(vec3(0.05, 0.42, 0.45), vec3(0.12, 0.5, 0.52), hash1(ivec2(int(lon * 4.0), int(lat * 12.0))));
      alb *= 1.0 - max(rib, course) * 0.35;
      alb = mix(alb, vec3(0.85, 0.8, 0.68), 1.0 - smoothstep(0.1, 0.16, lat));
      spec = 0.9;
      gloss = 70.0;
    } else {
      alb = vec3(0.88, 0.84, 0.76) * (0.9 + 0.1 * vnoise(q.xy * 6.0 + seed * 9.0));
      alb = mix(alb, vec3(0.72, 0.6, 0.45), (1.0 - smoothstep(0.0, 0.45, lat)) * 0.35);
      spec = 0.06;
      gloss = 14.0;
    }
    col = under(col, litLayer(alb, n, vec3(0.0), spec, gloss, 1.0, p));
    zOut = max(zOut, zd);
  }
  // A drum ring where the dome meets the roof.
  float zr = hitCylinder(c, r * 1.06, roof, roof + 0.07, n);
  if (zr > 0.0 && col.a < 0.99) { col = under(col, litLayer(vec3(0.8, 0.72, 0.6), n, vec3(0.0), 0.05, 12.0, 1.0, rayPoint(zr))); zOut = max(zOut, zr); }
  return under(col, contactShadow(c, r * 1.1, 0.35));
}

vec4 ventProp(vec2 c, float rot, float seed, float s, out float zOut) {
  float roof = uEnt.z;
  vec3 n;
  vec3 l;
  vec4 col = vec4(0.0);
  zOut = 0.0;
  float zc = hitBox(c, rot, vec2(0.34, 0.34) * s, roof + 0.4, roof + 0.47, n, l);
  if (zc > 0.0) {
    vec3 p = rayPoint(zc);
    col = litLayer(vec3(0.46, 0.45, 0.42) * (0.85 + 0.25 * vnoise(l.xy * 14.0)), n, vec3(0.0), 0.3, 30.0, 1.0, p);
    zOut = zc;
  }
  if (col.a < 0.99) {
    float zv = hitBox(c, rot, vec2(0.27, 0.27) * s, roof, roof + 0.4, n, l);
    if (zv > 0.0) {
      vec3 p = rayPoint(zv);
      float slat = smoothstep(0.3, 0.5, abs(fract((p.z - roof) / 0.06) - 0.5));
      vec3 alb = mix(vec3(0.3, 0.3, 0.29), vec3(0.08), slat * step(0.05, p.z - roof) * step(p.z - roof, 0.36));
      col = under(col, litLayer(alb, n + vec3(0.0, 0.0, -0.4 * slat), vec3(0.0), 0.2, 20.0, 1.0, p));
      zOut = max(zOut, zv);
    }
  }
  return under(col, contactShadow(c, 0.3 * s, 0.4));
}

void main() {
  setupRay();
  vec2 c = uP[0].xy;
  float seed = uP[1].x;
  float s = uP[1].y;
  gSkipCaster = c;
  float zOut;
  vec4 col = uP[0].z < 0.5 ? domeProp(c, seed, s, zOut) : ventProp(c, uP[0].w, seed, s, zOut);
  propOut(col, c, zOut);
}
`;

export const AWNING_FS = /* glsl */ `${PROP_PRELUDE}
${OVERHEAD_GLSL}
void main() {
  setupRay();
  vec2 c = uP[0].xy;
  vec2 dir = uP[0].zw;
  vec2 perp = vec2(-dir.y, dir.x);
  float seed = uP[1].x;
  float fade = uP[1].y;
  // seed: the whole run of awnings shares it, so a bay is one colour.
  // The canvas runs from the back of the tile, high under the roof line, down past the front edge.
  const float Z_BACK = 2.55;
  const float Z_FRONT = 2.1;
  const float RUN = 1.38;
  vec2 back = c - dir * 0.5;
  float slope = (Z_BACK - Z_FRONT) / RUN;
  // Solve for where the ray meets the sloping plane, then once more with the sag.
  float s0 = dot(rayO - back, dir);
  float sd = dot(rayD, dir);
  float z = (Z_BACK - slope * s0) / (1.0 + slope * sd);
  vec2 xy = rayO + rayD * z;
  float s = dot(xy - back, dir);
  float lat = dot(xy - c, perp);
  float sag = sin(clamp(lat + 0.5, 0.0, 1.0) * PI) * 0.07 * clamp(s / RUN, 0.0, 1.0);
  z = (Z_BACK - sag - slope * s0) / (1.0 + slope * sd);
  xy = rayO + rayD * z;
  s = dot(xy - back, dir);
  lat = dot(xy - c, perp);
  float gust = uEnv.z;
  float flutter = sin(TIME * (5.0 + gust * 5.0) + lat * 7.0 + seed * 20.0) * 0.012 * (0.4 + gust);
  float valance = RUN + 0.1 + (sin((lat + 0.5) * TAU * 4.0) * 0.5 + 0.5) * 0.06 + flutter;
  float px = pxSize();
  float a = (1.0 - smoothstep(0.5 - px, 0.5 + px, abs(lat))) * smoothstep(-px, px, s) * (1.0 - smoothstep(valance - px, valance + px, s));
  vec4 col = vec4(0.0);
  if (a > 0.0) {
    float sf = fract((lat + 0.5) * 2.0 + 0.25);
    float stripe = smoothstep(0.47 - px * 2.0, 0.53 + px * 2.0, sf) * (1.0 - smoothstep(0.97 - px * 2.0, 1.0, sf));
    int pal = int(seed * 3.0);
    vec3 cloth = pal == 0 ? vec3(0.58, 0.22, 0.14) : (pal == 1 ? vec3(0.2, 0.37, 0.39) : vec3(0.64, 0.45, 0.17));
    vec3 alb = mix(vec3(0.84, 0.78, 0.64), cloth, stripe * 0.85);
    // Sun-bleached toward the front, weave and folds.
    alb = mix(alb, vec3(0.9, 0.84, 0.72), smoothstep(0.4, RUN, s) * 0.25);
    alb *= 0.92 + 0.08 * vnoise(vec2(s * 9.0, lat * 12.0));
    float edge = step(RUN, s);
    alb *= 1.0 - edge * 0.15;
    vec3 n = normalize(vec3(dir * slope + perp * (cos(clamp(lat + 0.5, 0.0, 1.0) * PI) * 0.25), 1.0));
    n = normalize(mix(n, vec3(dir, 0.3), edge));
    // Canvas lets a little of the sun through: it glows where lit from above.
    vec3 p = vec3(xy, z);
    col = litLayer(alb, n, vec3(0.0), 0.03, 8.0, a * fade, p);
    // ...and the lamps under it through it (the overhead round): it glows over a lantern at night.
    col.rgb += alb * lightBelow(p - vec3(0.0, 0.0, 0.06)) * 0.45 * col.a;
#ifndef NO_WEATHER
    // Rain beads on the canvas, holding the sky.
    float wet = uWeather2.x;
    if (wet > 0.0) col.rgb += uSky.rgb * 0.5 * rainBeads(xy, px, wet) * col.a;
#endif
    // The shadowed rope line where the canvas is tied to the beam.
    col.rgb *= 1.0 - (1.0 - smoothstep(0.0, 0.05, s)) * 0.4;
  }
  // A roof piece: seen as the roof it hangs from is (never fogged by the pillars beside it).
  roofOut(col, c, a > 0.0 ? z : 0.0);
}
`;
