/**
 * Holes carved through smoke clouds (feedback round, CS2-style; sim/smoke-carve.ts),
 * as the frame carries them (uCarve, uCarveA, uCarveB: frame-uniforms.ts):
 *
 *  - SMOKE_CARVE_SIGHT, for the eye's occlusion row: `carvedReach` walks a
 *    ray through one cloud's disc less its holes and less the tiles it does
 *    not flood (past a wall: glsl/smoke-flood.ts) and says where the dense
 *    smoke crossed reaches SMOKE_SEE_INTO — the sim's line of sight
 *    (`smokeSeeReach` in sim/los.ts). client/sight-carve.ts is its CPU
 *    reference; keep the two in step.
 *  - SMOKE_CARVE_LOOK, for the smoke particles (glsl/particles.ts, lit kind
 *    CarvedSmoke): `carveMask` (vertex: which holes can touch a particle's
 *    quad; `carveRootMask`: which of them stay shut round their root there)
 *    and `carveOpen` (fragment: how clear the holes leave the smoke at a
 *    world point, their edges ragged and swirling shut as they refill).
 *
 * Requires HEADER (the frame block); SMOKE_CARVE_LOOK also NOISE and
 * SMOKE_VEIL (carveRooted / carveRootAt: a tunnel dug from inside a cloud
 * opens a little way from its shooter, glsl/smoke-veil.ts).
 */
import { CARVE_AXIS_MIN, SMOKE_SEE_INTO } from "../occlusion-layout";
import { SMOKE_FLOOD } from "./smoke-flood";

const COMMON = /* glsl */ `
#define CARVE_COUNT min(int(uCarve.x), MAX_CARVES)
`;

export const SMOKE_CARVE_SIGHT = /* glsl */ `${COMMON}
${SMOKE_FLOOD}
#define CARVE_SEE_INTO ${SMOKE_SEE_INTO.toFixed(3)}
#define CARVE_AXIS_MIN ${CARVE_AXIS_MIN.toExponential(1)}
/** Stretches of a ray outside a cloud's flood it keeps, and the tiles it walks at most (a chord across the widest flood). */
#define FLOOD_GAPS 16
#define FLOOD_STEPS 36

/** Where the line o + t d (d unit) runs inside hole k's capsule: (lo, hi), lo >= hi when it misses. */
vec2 carveSpan(int k, vec2 o, vec2 d) {
  vec4 A = uCarveA[k];
  float r = uCarveB[k].x;
  float lo = 1e9;
  float hi = -1e9;
  for (int e = 0; e < 2; e++) {
    vec2 f = o - (e == 0 ? A.xy : A.zw);
    float b = dot(f, d);
    float disc = b * b - (dot(f, f) - r * r);
    if (disc > 0.0) {
      float sq = sqrt(disc);
      lo = min(lo, -b - sq);
      hi = max(hi, -b + sq);
    }
  }
  vec2 w = A.zw - A.xy;
  float l = length(w);
  if (l > CARVE_AXIS_MIN) {
    // Along the axis within [0, l], across it within [-r, r].
    vec2 u = w / l;
    vec2 p = o - A.xy;
    vec2 v0 = vec2(dot(p, u), -p.x * u.y + p.y * u.x);
    vec2 dv = vec2(dot(d, u), -d.x * u.y + d.y * u.x);
    vec2 lim0 = vec2(0.0, -r);
    vec2 lim1 = vec2(l, r);
    float t0 = -1e9;
    float t1 = 1e9;
    for (int a = 0; a < 2; a++) {
      if (abs(dv[a]) < 1e-12) {
        if (v0[a] < lim0[a] || v0[a] > lim1[a]) t0 = 1e9;
      } else {
        float s0 = (lim0[a] - v0[a]) / dv[a];
        float s1 = (lim1[a] - v0[a]) / dv[a];
        t0 = max(t0, min(s0, s1));
        t1 = min(t1, max(s0, s1));
      }
    }
    if (t0 < t1) {
      lo = min(lo, t0);
      hi = max(hi, t1);
    }
  }
  return vec2(lo, hi);
}

/**
 * How far along the ray from o (unit d) the eye sees through cloud \`cloud\`
 * (its index in uSmoke), whose disc it crosses over [enter, end], its holes
 * and the tiles it does not flood left out: where the dense smoke crossed
 * adds up to CARVE_SEE_INTO; 1e9 when it never does.
 */
float carvedReach(int cloud, vec2 o, vec2 d, float enter, float end) {
  float cs[MAX_CARVES + FLOOD_GAPS];
  float ce[MAX_CARVES + FLOOD_GAPS];
  int cuts = 0;
  // Where the ray leaves the cloud's flood (past a wall): the tiles it crosses from enter to end (sim/areas/flood.ts floodGaps).
  if (uSmokeFloodA[cloud].z > 0.5) {
    vec2 p = o + d * enter;
    ivec2 t = ivec2(floor(p));
    ivec2 stp = ivec2(d.x > 0.0 ? 1 : -1, d.y > 0.0 ? 1 : -1);
    vec2 ad = abs(d);
    vec2 tDelta = vec2(ad.x > 1e-7 ? 1.0 / ad.x : 1e9, ad.y > 1e-7 ? 1.0 / ad.y : 1e9);
    vec2 tMax = vec2(
      ad.x > 1e-7 ? (d.x > 0.0 ? float(t.x) + 1.0 - p.x : p.x - float(t.x)) * tDelta.x : 1e9,
      ad.y > 1e-7 ? (d.y > 0.0 ? float(t.y) + 1.0 - p.y : p.y - float(t.y)) * tDelta.y : 1e9
    );
    float s = enter;
    for (int i = 0; i < FLOOD_STEPS + LOOP_ZERO; i++) {
      float exitS = min(enter + min(tMax.x, tMax.y), end);
      if (!floodTile(cloud, t)) {
        if (cuts > 0 && ce[cuts - 1] == s) ce[cuts - 1] = exitS;
        else if (cuts < FLOOD_GAPS) { cs[cuts] = s; ce[cuts] = exitS; cuts++; }
      }
      if (exitS >= end) break;
      s = exitS;
      if (tMax.x < tMax.y) { tMax.x += tDelta.x; t.x += stp.x; }
      else { tMax.y += tDelta.y; t.y += stp.y; }
    }
  }
  for (int k = 0; k < CARVE_COUNT; k++) {
    vec4 B = uCarveB[k];
    if (int(B.y + 0.5) != cloud || B.x <= 0.0) continue;
    vec2 sp = carveSpan(k, o, d);
    float s = max(sp.x, enter);
    float e = min(sp.y, end);
    if (sp.x >= sp.y || e <= s) continue;
    // Insertion by start.
    int i = cuts;
    for (int j = cuts; j > 0; j--) {
      if (cs[j - 1] <= s) break;
      cs[j] = cs[j - 1];
      ce[j] = ce[j - 1];
      i = j - 1;
    }
    cs[i] = s;
    ce[i] = e;
    cuts++;
  }
  float at = enter;
  float seen = 0.0;
  for (int i = 0; i < cuts; i++) {
    if (cs[i] > at) {
      if (seen + (cs[i] - at) > CARVE_SEE_INTO) return at + (CARVE_SEE_INTO - seen);
      seen += cs[i] - at;
    }
    at = max(at, ce[i]);
  }
  if (end > at && seen + (end - at) > CARVE_SEE_INTO) return at + (CARVE_SEE_INTO - seen);
  return 1e9;
}
`;

export const SMOKE_CARVE_LOOK = /* glsl */ `${COMMON}
/** Distance from p to hole k's axis, and where along it (0 at a .. 1 at b). */
vec2 carveDistance(int k, vec2 p) {
  vec4 A = uCarveA[k];
  vec2 w = A.zw - A.xy;
  float t = clamp(dot(p - A.xy, w) / max(dot(w, w), 1e-10), 0.0, 1.0);
  return vec2(length(p - (A.xy + w * t)), t);
}

/** Which holes can reach a particle at c whose quad reaches \`reach\` m from it (bit k: hole k). */
uint carveMask(vec2 c, float reach) {
  uint mask = 0u;
  for (int k = 0; k < CARVE_COUNT; k++) {
    float r = uCarveB[k].x;
    if (r > 0.0 && carveDistance(k, c).x < r * 1.35 + reach + 0.3) mask |= 1u << uint(k);
  }
  return mask;
}

/** Of the holes in \`mask\`, the tunnels dug from inside their cloud whose shut root can reach the quad (carveRooted). */
uint carveRootMask(uint mask, vec2 c, float reach) {
  uint roots = 0u;
  for (int k = 0; k < CARVE_COUNT; k++) {
    if ((mask & (1u << uint(k))) != 0u && length(c - uCarveA[k].xy) < reach + VEIL_ROOT_OUT && carveRooted(k)) roots |= 1u << uint(k);
  }
  return roots;
}

/**
 * How clear the holes in \`mask\` leave the smoke at world point p: 1 in a
 * fresh hole, 0 in untouched smoke. A hole's rim is soft and ragged and
 * drifts with time; as it fills back in (uCarveB.z) the rim grows softer and
 * more ragged and blobs of smoke curl back into it, so a tunnel swirls shut.
 * The holes in \`roots\` stay shut round their root (carveRootMask).
 */
float carveOpen(vec2 p, uint mask, uint roots) {
  if (mask == 0u) return 0.0;
  float open = 0.0;
  for (int k = 0; k < CARVE_COUNT; k++) {
    if ((mask & (1u << uint(k))) == 0u) continue;
    vec4 B = uCarveB[k];
    float d = carveDistance(k, p).x;
    float fill = B.z;
    vec2 q = p * 1.9 + vec2(TIME * 0.5 + float(k) * 1.7, -TIME * 0.38);
    float swirl = vnoise(q) * 0.65 + vnoise(q * 2.3 + 5.1) * 0.35 - 0.5;
    float r = B.x + swirl * (0.12 + 0.4 * fill);
    float edge = 0.08 + 0.25 * fill + 0.06 * B.x;
    float o = 1.0 - smoothstep(r - edge, r + edge * 0.5, d);
    if ((roots & (1u << uint(k))) != 0u) o *= carveRootAt(k, p);
    // Smoke curling back in: soft blobs drifting across the hole, more of them as it fills.
    float n = vnoise(p * 2.6 + vec2(-TIME * 0.7, TIME * 0.5) + float(k) * 2.3) * 0.9 + 0.15;
    o *= smoothstep(fill - 0.3, fill + 0.12, n);
    open = max(open, o);
  }
  return open;
}
`;
