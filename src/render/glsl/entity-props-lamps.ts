/**
 * Lamps (world+light track): the arcade's hanging lanterns and the yard's
 * floodlight. The light itself is a point / cone light from
 * client/systems/map-lights.ts; this draws the lamp and its glow.
 *
 * LAMP_FS. uP[0]: x, y, lamp height (m), kind (0 lantern, 1 floodlight).
 * uP[1]: seed, glow 0..1 (flicker × on), facing (rad), scale.
 * uP[2]: light colour rgb (normalised), 0.
 * A lantern's quad sits at its own height; a floodlight's on the floor.
 */
import { PROP_PRELUDE } from "./entity-props";

export const LAMP_FS = /* glsl */ `${PROP_PRELUDE}
vec4 lantern(vec2 c, float zl, float glowAmt, vec3 lc, float scale, out float zOut) {
  vec4 col = vec4(0.0);
  zOut = 0.0;
  float px = pxSize();
  vec3 n;
  vec3 flame = lc * vec3(1.0, 0.85, 0.6) * glowAmt;
  // The chain, up to the (unseen) roof.
  vec2 a = rayO + rayD * (zl + 0.18) - c;
  vec2 b = rayO + rayD * max(ROOF_H, zl + 0.3) - c;
  float chain = sdSegment(vec2(0.0), a, b);
  float link = 1.0 - smoothstep(0.012, 0.012 + px, chain);
  // Cap, cage and glass: a squat hexagonal lantern, about 0.3 m across. From
  // above, the hot glass shows as a ring round the small cap, between the ribs.
  float r = 0.17 * scale;
  float zCap = hitCylinder(c, r * 0.56, zl + 0.1, zl + 0.18, n);
  if (zCap > 0.0) {
    vec3 p = rayPoint(zCap);
    float ridge = 0.5 + 0.5 * cos(atan(p.y - c.y, p.x - c.x) * 6.0);
    float rim = smoothstep(0.6, 1.0, length(p.xy - c) / (r * 0.56));
    col = litLayer(vec3(0.24, 0.19, 0.12) * (0.8 + 0.3 * ridge), n + vec3(0.0, 0.0, 0.3), flame * rim * 0.35, 0.8, 50.0, 1.0, p);
    zOut = zCap;
  } else {
    float zBody = hitCylinder(c, r, zl - 0.2, zl + 0.1, n);
    if (zBody > 0.0) {
      vec3 p = rayPoint(zBody);
      float ang = atan(p.y - c.y, p.x - c.x);
      float bar = 1.0 - smoothstep(0.06, 0.12, abs(fract(ang / TAU * 6.0) - 0.5) * 2.0 - 0.8);
      float band = n.z > 0.5 ? 0.0 : 1.0 - smoothstep(0.014, 0.024, min(abs(p.z - zl - 0.085), abs(p.z - zl + 0.185)));
      float metal = max(bar * 0.85, band);
      vec3 glass = flame * 1.25 * (0.75 + 0.35 * vnoise(p.xy * 40.0 + p.z * 20.0));
      col = litLayer(mix(vec3(0.1), vec3(0.3, 0.23, 0.13), metal), n, glass * (1.0 - metal), mix(0.3, 0.9, metal), 40.0, 1.0, p);
      zOut = zBody;
    }
  }
  if (link > 0.0 && col.a < 0.99) {
    col = under(col, litLayer(vec3(0.12, 0.1, 0.08), vec3(0.0, 0.0, 1.0), vec3(0.0), 0.8, 40.0, link, rayPoint(zl + 0.3)));
    zOut = max(zOut, zl + 0.3);
  }
  // Glow around it: a hot core that blooms, and a wide soft haze.
  float d = length(rayO + rayD * zl - c);
  gHalo += flame * (exp(-d * 9.0) * 0.9 + exp(-d * 3.0) * 0.2) * mistTransmit(vec3(c, zl));
  return col;
}

vec4 floodlight(vec2 c, float zl, float glowAmt, vec3 lc, float face, out float zOut) {
  vec4 col = vec4(0.0);
  zOut = 0.0;
  vec3 n;
  vec3 l;
  vec2 fwd = vec2(cos(face), sin(face));
  // The head: a box tilted toward the yard, the lens on its face.
  vec2 hc = c + fwd * 0.28;
  float zHead = hitBox(hc, face, vec2(0.2, 0.26), zl - 0.14, zl + 0.12, n, l);
  if (zHead > 0.0) {
    vec3 p = rayPoint(zHead);
    bool front = dot(n.xy, fwd) > 0.5;
    float lens = front ? (1.0 - smoothstep(0.19, 0.22, abs(l.y))) * (1.0 - smoothstep(0.09, 0.11, abs(p.z - zl + 0.01))) : 0.0;
    float fins = n.z > 0.5 ? smoothstep(0.3, 0.5, abs(fract(l.x / 0.05) - 0.5) * 2.0) : 0.0;
    vec3 body = vec3(0.24, 0.26, 0.24) * (1.0 - fins * 0.4);
    vec3 emi = lc * glowAmt * lens * 3.5;
    col = litLayer(mix(body, vec3(0.9), lens), n, emi, 0.6, 40.0, 1.0, p);
    zOut = zHead;
  }
  // A short cross-arm and the pole.
  if (col.a < 0.99) {
    float zArm = hitBox(c + fwd * 0.08, face, vec2(0.14, 0.05), zl - 0.08, zl - 0.02, n, l);
    if (zArm > 0.0) { col = under(col, litLayer(vec3(0.2), n, vec3(0.0), 0.5, 30.0, 1.0, rayPoint(zArm))); zOut = max(zOut, zArm); }
  }
  if (col.a < 0.99) {
    float zPole = hitCylinder(c, 0.065, 0.0, zl - 0.05, n);
    if (zPole > 0.0) {
      vec3 p = rayPoint(zPole);
      col = under(col, litLayer(vec3(0.3, 0.3, 0.28) * (0.8 + 0.3 * vnoise(p.zz * 6.0)), n, vec3(0.0), 0.6, 30.0, 1.0, p));
      zOut = max(zOut, zPole);
    }
  }
  if (col.a < 0.99) {
    float zFoot = hitBox(c, face, vec2(0.28), 0.0, 0.16, n, l);
    if (zFoot > 0.0) {
      vec3 p = rayPoint(zFoot);
      col = under(col, litLayer(vec3(0.55, 0.52, 0.47) * (0.8 + 0.3 * vnoise(p.xy * 20.0)), n, vec3(0.0), 0.05, 10.0, 1.0, p));
      zOut = max(zOut, zFoot);
    }
  }
  float d = length(rayO + rayD * zl - hc - fwd * 0.2);
  gHalo += lc * glowAmt * (exp(-d * 7.0) * 1.2 + exp(-d * 2.5) * 0.15) * mistTransmit(vec3(hc, zl));
  return under(col, contactShadow(c, 0.3, 0.3));
}

void main() {
  setupRay();
  vec2 c = uP[0].xy;
  float zl = uP[0].z;
  float glowAmt = uP[1].y;
  vec3 lc = uP[2].rgb;
  gSkipCaster = c;
  float zOut;
  vec4 col = uP[0].w < 0.5 ? lantern(c, zl, glowAmt, lc, uP[1].w, zOut) : floodlight(c, zl, glowAmt, lc, uP[1].z, zOut);
  propOut(col, c, zOut);
}
`;
