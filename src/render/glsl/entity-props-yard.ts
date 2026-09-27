/**
 * Yard props (world+light track), one program for four kinds: an oil drum,
 * the well (stone ring, dark water, a timber frame with a rope and bucket),
 * a weapon rack (a trestle with its gun lying on it) and a range sign (a
 * plate on a post with the distance painted on it).
 *
 * PROP_FS. uP[0]: x, y, kind (0 barrel, 1 well, 2 rack, 3 sign), facing (rad).
 * uP[1]: seed, scale, argument (rack: 0 carbine, 1 longshot, 2 scattergun;
 * sign: the number), 0. The quad lies on the floor.
 */
import { PROP_INFO } from "../../sim/map-types";
import { PROP_PRELUDE } from "./entity-props";

/** GLSL float literal. */
const f = (v: number | undefined): string => (v ?? 0).toFixed(3);

export const PROP_FS = /* glsl */ `${PROP_PRELUDE}
// Tops of the bodies grenades land on (PROP_INFO.top): what is drawn is what the sim collides with.
#define BARREL_TOP ${f(PROP_INFO.barrel.top)}
#define WELL_TOP ${f(PROP_INFO.well.top)}
#define RACK_TOP ${f(PROP_INFO.rack.top)}
#define SIGN_TOP ${f(PROP_INFO.sign.top)}
vec3 drumPaint(float seed) {
  int k = int(seed * 4.0);
  return k == 0 ? vec3(0.56, 0.19, 0.1) : (k == 1 ? vec3(0.36, 0.4, 0.21) : (k == 2 ? vec3(0.22, 0.36, 0.5) : vec3(0.7, 0.5, 0.16)));
}

vec4 barrel(vec2 c, float seed, float s, out float zOut) {
  float r = 0.3 * s;
  float h = BARREL_TOP * s;
  vec3 n;
  float z = hitCylinder(c, r, 0.0, h, n);
  zOut = max(z, 0.0);
  vec4 shadow = contactShadow(c, r, 0.45);
  if (z < 0.0) return shadow;
  vec3 p = rayPoint(z);
  vec3 paint = drumPaint(seed);
  float rust = smoothstep(0.3, 0.7, fbm(p.xy * 3.0 + p.z * 4.0 + seed * 9.0, 3) + (1.0 - smoothstep(0.0, 0.3, p.z)) * 0.3);
  vec3 alb;
  if (n.z > 0.5) {
    // The lid: a rolled rim, a pressed ring and two bungs.
    vec2 q = p.xy - c;
    float rr = length(q) / r;
    float rim = smoothstep(0.86, 0.92, rr);
    float groove = 1.0 - smoothstep(0.0, 0.04, abs(rr - 0.72));
    vec2 bq = rotV(q, -seed * 6.0);
    float bung = min(length(bq - vec2(r * 0.55, 0.0)) - 0.04, length(bq + vec2(r * 0.6, 0.0)) - 0.025);
    float bungA = 1.0 - smoothstep(0.0, 0.006, bung);
    n = normalize(vec3(q / r * (rim * 2.0 - groove * 0.8), 1.0));
    alb = paint * (1.0 - groove * 0.3) * (1.0 + rim * 0.15);
    alb = mix(alb, vec3(0.35, 0.33, 0.3), bungA);
  } else {
    // Two rolling hoops, a seam, rust creeping up from the ground.
    float hoop = 1.0 - smoothstep(0.012, 0.03, min(abs(p.z - h * 0.33), abs(p.z - h * 0.66)));
    n = normalize(n + vec3(0.0, 0.0, (p.z < h * 0.33 ? -1.0 : 1.0) * hoop * 0.0));
    alb = paint * (1.0 + hoop * 0.25) * (0.85 + 0.2 * vnoise(p.xy * 9.0 + p.z * 11.0));
  }
  alb = mix(alb, vec3(0.36, 0.19, 0.09), rust * 0.7);
  return under(litLayer(alb, n, vec3(0.0), mix(0.45, 0.05, rust), 36.0, 1.0, p), shadow);
}

vec4 well(vec2 c, float rot, float seed, float s, out float zOut) {
  float ro = 0.78 * s;
  float ri = 0.56 * s;
  float h = WELL_TOP * s;
  vec2 side = vec2(-sin(rot), cos(rot));
  vec3 n;
  vec3 l;
  zOut = 0.0;
  vec4 col = vec4(0.0);
  vec3 wood = vec3(0.38, 0.26, 0.15);
  // The timber frame: two posts, a beam, a rope and a bucket.
  float zb = hitBox(c, rot + PI * 0.5, vec2(0.86 * s, 0.06), 1.96, 2.08, n, l);
  if (zb > 0.0) { col = litLayer(wood * (0.8 + 0.3 * vnoise(l.xy * vec2(3.0, 30.0))), n, vec3(0.0), 0.05, 12.0, 1.0, rayPoint(zb)); zOut = zb; }
  for (int k = 0; k < 2 + LOOP_ZERO; k++) {
    if (col.a > 0.99) break;
    vec2 pc = c + side * (k == 0 ? -0.74 : 0.74) * s;
    float zp = hitBox(pc, rot, vec2(0.065), 0.0, 2.0, n, l);
    if (zp > 0.0) { col = under(col, litLayer(wood * 0.9, n, vec3(0.0), 0.05, 12.0, 1.0, rayPoint(zp))); zOut = max(zOut, zp); }
  }
  if (col.a < 0.99) {
    float zr = hitCylinder(c, 0.014, 1.32, 1.97, n);
    if (zr > 0.0) { col = under(col, litLayer(vec3(0.5, 0.42, 0.3), n, vec3(0.0), 0.02, 8.0, 1.0, rayPoint(zr))); zOut = max(zOut, zr); }
  }
  if (col.a < 0.99) {
    float zk = hitCylinder(c, 0.13, 1.05, 1.32, n);
    if (zk > 0.0) {
      vec3 p = rayPoint(zk);
      bool inside = n.z > 0.5 && length(p.xy - c) < 0.11;
      vec3 alb = inside ? vec3(0.08, 0.07, 0.06) : mix(wood, vec3(0.2, 0.19, 0.18), 1.0 - smoothstep(0.01, 0.02, abs(p.z - 1.2)));
      col = under(col, litLayer(alb, n, vec3(0.0), 0.1, 16.0, 1.0, p));
      zOut = max(zOut, zk);
    }
  }
  if (col.a > 0.99) return col;
  // The stone ring: coping on top, blocks outside, a dark shaft and water within.
  vec2 qt = rayO + rayD * h - c;
  float rt = length(qt);
  vec3 p;
  vec3 alb;
  if (rt < ri) {
    // Inside: the far inner wall, then the water far below.
    vec2 o = rayO - c;
    float a = dot(rayD, rayD);
    float b = 2.0 * dot(o, rayD);
    float cc = dot(o, o) - ri * ri;
    float zw = (-b - sqrt(max(b * b - 4.0 * a * cc, 0.0))) / (2.0 * max(a, 1e-9));
    float zWater = 0.12;
    if (zw > zWater) {
      p = rayPoint(zw);
      n = vec3(-(p.xy - c) / ri, 0.0);
      alb = vec3(0.35, 0.3, 0.24) * (0.5 + 0.5 * smoothstep(zWater, h, zw)) * (0.8 + 0.3 * vnoise(p.xy * 12.0 + p.z * 9.0));
    } else {
      p = rayPoint(zWater);
      n = normalize(vec3((vnoise(p.xy * 5.0 + TIME * 0.3) - 0.5) * 0.12, (vnoise(p.xy * 5.0 + 5.0 - TIME * 0.2) - 0.5) * 0.12, 1.0));
      alb = vec3(0.03, 0.05, 0.05);
    }
    col = under(col, litLayer(alb, n, vec3(0.0), p.z < 0.13 ? 0.5 : 0.05, 60.0, 1.0, p));
    zOut = max(zOut, p.z);
    return col;
  }
  float zs = hitCylinder(c, ro, 0.0, h, n);
  if (zs > 0.0) {
    p = rayPoint(zs);
    float ang = atan(p.y - c.y, p.x - c.x);
    if (n.z > 0.5) {
      // Coping stones round the rim.
      float seg = fract(ang / TAU * 11.0);
      float joint = min(seg, 1.0 - seg) * TAU * ro / 11.0;
      float rr = (length(p.xy - c) - ri) / (ro - ri);
      n = normalize(vec3((p.xy - c) / ro * (smoothstep(0.7, 1.0, rr) - (1.0 - smoothstep(0.0, 0.3, rr))) * 1.2, 1.0));
      alb = vec3(0.78, 0.64, 0.46) * (0.85 + 0.25 * hash1(ivec2(int(ang / TAU * 11.0 + 11.0), 7))) * mix(0.7, 1.0, smoothstep(0.004, 0.02, joint));
    } else {
      float row = floor(p.z / 0.21);
      float seg = fract(ang / TAU * 14.0 + row * 0.5);
      float joint = min(min(seg, 1.0 - seg) * TAU * ro / 14.0, min(fract(p.z / 0.21), 1.0 - fract(p.z / 0.21)) * 0.21);
      alb = vec3(0.72, 0.56, 0.4) * (0.8 + 0.3 * hash1(ivec2(int(ang / TAU * 14.0 + row * 0.5 + 14.0), int(row)))) * mix(0.62, 1.0, smoothstep(0.004, 0.018, joint));
      alb *= mix(0.72, 1.0, smoothstep(0.0, 0.35, p.z));
    }
    col = under(col, litLayer(alb, n, vec3(0.0), 0.05, 14.0, 1.0, p));
    zOut = max(zOut, zs);
  }
  return under(col, contactShadow(c, ro, 0.4));
}

/** A gun lying flat, seen from above: x along it (muzzle at +x), y across (m). kind: 0 carbine, 1 longshot, 2 scattergun. */
float gunSdf(vec2 q, int kind, out float wood) {
  float d = 1e3;
  wood = 0.0;
  if (kind == 1) {
    float stock = sdRoundBox(q - vec2(-0.43, 0.0), vec2(0.14, 0.04), 0.02);
    d = min(sdBox(q - vec2(-0.15, 0.0), vec2(0.15, 0.028)), sdBox(q - vec2(0.3, 0.0), vec2(0.3, 0.011)));
    d = min(d, sdRoundBox(q - vec2(-0.12, 0.0), vec2(0.13, 0.03), 0.02));
    wood = step(stock, d);
    d = min(d, stock);
  } else if (kind == 2) {
    float stock = sdRoundBox(q - vec2(-0.4, 0.0), vec2(0.13, 0.038), 0.02);
    float pump = sdRoundBox(q - vec2(0.12, 0.0), vec2(0.09, 0.035), 0.012);
    d = min(sdBox(q - vec2(-0.17, 0.0), vec2(0.11, 0.03)), sdBox(q - vec2(0.15, 0.0), vec2(0.24, 0.016)));
    wood = step(min(stock, pump), d);
    d = min(d, min(stock, pump));
  } else {
    d = sdRoundBox(q - vec2(-0.36, 0.0), vec2(0.1, 0.035), 0.012);
    d = min(d, sdBox(q - vec2(-0.1, 0.0), vec2(0.17, 0.03)));
    d = min(d, sdRoundBox(q - vec2(-0.06, 0.07), vec2(0.035, 0.05), 0.012));
    d = min(d, sdBox(q - vec2(0.16, 0.0), vec2(0.1, 0.027)));
    d = min(d, sdBox(q - vec2(0.33, 0.0), vec2(0.08, 0.01)));
  }
  return d;
}

vec4 rack(vec2 c, float rot, float seed, int gun, out float zOut) {
  vec3 n;
  vec3 l;
  zOut = 0.0;
  vec4 col = vec4(0.0);
  float along = rot + PI * 0.5;
  // Sun-bleached planks, so the dark gun on them reads from the camera's height.
  vec3 wood = vec3(0.6, 0.46, 0.3);
  float zt = hitBox(c, along, vec2(0.58, 0.2), RACK_TOP - 0.06, RACK_TOP, n, l);
  if (zt > 0.0) {
    vec3 p = rayPoint(zt);
    vec3 alb = wood * (0.8 + 0.25 * sin(l.x * 40.0 + vnoise(l.xy * vec2(2.0, 20.0)) * 6.0) * 0.3 + 0.1 * hash1(ivec2(floor(l.y / 0.1), 3)));
    alb *= mix(0.6, 1.0, smoothstep(0.0, 0.01, abs(fract(l.y / 0.1) - 0.5) * 0.1));
    float spec = 0.06;
    if (n.z > 0.5) {
      float w;
      float g = gunSdf(l.xy, gun, w);
      float a = 1.0 - smoothstep(-0.002, 0.004, g);
      vec3 metal = vec3(0.1, 0.105, 0.115) * (0.8 + 0.4 * vnoise(l.xy * 30.0));
      vec3 furn = gun == 0 ? vec3(0.16, 0.15, 0.13) : vec3(0.36, 0.2, 0.1);
      alb = mix(alb * (1.0 - (1.0 - smoothstep(0.0, 0.04, g)) * 0.4), mix(metal, furn, w), a);
      // Rounded across the barrel and the stock, so the sun draws a soft highlight down the gun, not a rim.
      n = normalize(n + vec3(rotV(vec2(0.0, clamp(-g * 7.0, -0.35, 0.35)), along), 0.0) * a);
      spec = mix(0.06, 0.3, a * (1.0 - w));
    }
    col = litLayer(alb, n, vec3(0.0), spec, 40.0, 1.0, p);
    zOut = zt;
  }
  for (int k = 0; k < 2 + LOOP_ZERO; k++) {
    if (col.a > 0.99) break;
    vec2 lc = c + rotV(vec2((k == 0 ? -0.46 : 0.46), 0.0), along);
    float zl = hitBox(lc, along, vec2(0.035, 0.17), 0.0, RACK_TOP - 0.06, n, l);
    if (zl > 0.0) { col = under(col, litLayer(wood * 0.85, n, vec3(0.0), 0.05, 12.0, 1.0, rayPoint(zl))); zOut = max(zOut, zl); }
  }
  return under(col, contactShadow(c, 0.45, 0.3));
}

/** One seven-segment digit, p in a 1 × 2 cell centred on 0 (y down), returns distance. */
float digitSdf(vec2 p, int d) {
  int m = d == 0 ? 63 : d == 1 ? 6 : d == 2 ? 91 : d == 3 ? 79 : d == 4 ? 102 : d == 5 ? 109 : d == 6 ? 125 : d == 7 ? 7 : d == 8 ? 127 : 111;
  float s = 1e3;
  if ((m & 1) != 0) s = min(s, sdSegment(p, vec2(-0.32, -0.82), vec2(0.32, -0.82)));
  if ((m & 2) != 0) s = min(s, sdSegment(p, vec2(0.4, -0.74), vec2(0.4, -0.08)));
  if ((m & 4) != 0) s = min(s, sdSegment(p, vec2(0.4, 0.08), vec2(0.4, 0.74)));
  if ((m & 8) != 0) s = min(s, sdSegment(p, vec2(-0.32, 0.82), vec2(0.32, 0.82)));
  if ((m & 16) != 0) s = min(s, sdSegment(p, vec2(-0.4, 0.08), vec2(-0.4, 0.74)));
  if ((m & 32) != 0) s = min(s, sdSegment(p, vec2(-0.4, -0.74), vec2(-0.4, -0.08)));
  if ((m & 64) != 0) s = min(s, sdSegment(p, vec2(-0.32, 0.0), vec2(0.32, 0.0)));
  return s - 0.13;
}

vec4 rangeSign(vec2 c, float num, out float zOut) {
  vec3 n;
  vec3 l;
  zOut = 0.0;
  vec4 col = vec4(0.0);
  float zt = hitBox(c, 0.0, vec2(0.3, 0.19), SIGN_TOP - 0.05, SIGN_TOP, n, l);
  if (zt > 0.0) {
    vec3 p = rayPoint(zt);
    vec3 alb = vec3(0.86, 0.82, 0.72) * (0.85 + 0.2 * vnoise(l.xy * 20.0));
    if (n.z > 0.5) {
      float border = 1.0 - smoothstep(0.02, 0.028, min(0.3 - abs(l.x), 0.19 - abs(l.y)));
      alb = mix(alb, vec3(0.62, 0.14, 0.08), border);
      int value = int(num + 0.5);
      int tens = value / 10;
      int ones = value - tens * 10;
      float d = 1e3;
      float scale = 0.105;
      if (tens > 0) {
        d = min(d, digitSdf((l.xy - vec2(-0.09, 0.0)) / scale, tens) * scale);
        d = min(d, digitSdf((l.xy - vec2(0.09, 0.0)) / scale, ones) * scale);
      } else {
        d = digitSdf(l.xy / scale, ones) * scale;
      }
      float ink = (1.0 - smoothstep(-0.002, 0.004, d)) * (0.75 + 0.25 * smoothstep(0.3, 0.6, vnoise(l.xy * 40.0)));
      alb = mix(alb, vec3(0.08, 0.07, 0.06), ink);
    }
    col = litLayer(alb, n, vec3(0.0), 0.08, 20.0, 1.0, p);
    zOut = zt;
  }
  if (col.a < 0.99) {
    float zp = hitCylinder(c, 0.035, 0.0, SIGN_TOP - 0.05, n);
    if (zp > 0.0) { col = under(col, litLayer(vec3(0.34, 0.24, 0.14), n, vec3(0.0), 0.05, 12.0, 1.0, rayPoint(zp))); zOut = max(zOut, zp); }
  }
  return under(col, contactShadow(c, 0.08, 0.3));
}

void main() {
  setupRay();
  vec2 c = uP[0].xy;
  int kind = int(uP[0].z + 0.5);
  float rot = uP[0].w;
  float seed = uP[1].x;
  float s = uP[1].y;
  gSkipCaster = c;
  float zOut;
  vec4 col;
  if (kind == 0) col = barrel(c, seed, s, zOut);
  else if (kind == 1) col = well(c, rot, seed, s, zOut);
  else if (kind == 2) col = rack(c, rot, seed, int(uP[1].z + 0.5), zOut);
  else col = rangeSign(c, uP[1].z, zOut);
  propOut(col, c, zOut);
}
`;
