/**
 * Props as 3D entities (world+light track). A prop is drawn on a flat quad
 * (usually on the floor, z = uEnt.z), but its fragment shader follows the
 * camera ray through that fragment — xy(z) = rayO + rayD·z — and intersects
 * it analytically with the prop's parts (vertical cylinders, spheres, boxes,
 * a palm crown), so a 4 m palm leans away from the centre of the screen like
 * the walls do. The hit height sets gl_FragDepth, and the hit point is lit
 * by LIGHTING at its true position (sun shadows, lamps, fog of war).
 *
 * PROP_PRELUDE = ENTITY_PRELUDE + these helpers. This file also holds the
 * palm (PALM_FS).
 */
import { ENTITY_PRELUDE } from "./entity-common";

export const PROP_PRELUDE = /* glsl */ `${ENTITY_PRELUDE}
/** The camera ray through this fragment: xy at height z = rayO + rayD * z. */
vec2 rayO;
vec2 rayD;

void setupRay() {
  vec2 w = vWorld - uCam.xy;
  rayO = uCam.xy + w * (CAM_H / (CAM_H - uEnt.z));
  rayD = -w / (CAM_H - uEnt.z);
}

vec3 rayPoint(float z) { return vec3(rayO + rayD * z, z); }

/** A vertical cylinder (axis at c, radius r, from z0 to z1), seen from above: the hit height, or -1. */
float hitCylinder(vec2 c, float r, float z0, float z1, out vec3 n) {
  n = vec3(0.0, 0.0, 1.0);
  vec2 o = rayO - c;
  vec2 q = o + rayD * z1;
  if (dot(q, q) <= r * r) return z1;
  float a = dot(rayD, rayD);
  float b = 2.0 * dot(o, rayD);
  float cc = dot(o, o) - r * r;
  float disc = b * b - 4.0 * a * cc;
  if (a < 1e-9 || disc < 0.0) return -1.0;
  float z = (-b + sqrt(disc)) / (2.0 * a);
  if (z < z0 || z > z1) return -1.0;
  n = vec3((o + rayD * z) / r, 0.0);
  return z;
}

/** A sphere (centre c, radius r): the hit height from above, or -1. */
float hitSphere(vec3 c, float r, out vec3 n) {
  n = vec3(0.0, 0.0, 1.0);
  vec2 o = rayO - c.xy;
  float a = dot(rayD, rayD) + 1.0;
  float b = 2.0 * (dot(o, rayD) - c.z);
  float cc = dot(o, o) + c.z * c.z - r * r;
  float disc = b * b - 4.0 * a * cc;
  if (disc < 0.0) return -1.0;
  float z = (-b + sqrt(disc)) / (2.0 * a);
  n = (rayPoint(z) - c) / r;
  return z;
}

vec2 rotV(vec2 v, float a) { float c = cos(a); float s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

/**
 * A box turned by \`rot\` about the vertical (centre c, half extents he, from
 * z0 to z1): the hit height from above, or -1. local: the hit in the box's
 * frame (x along rot).
 */
float hitBox(vec2 c, float rot, vec2 he, float z0, float z1, out vec3 n, out vec3 local) {
  n = vec3(0.0, 0.0, 1.0);
  local = vec3(0.0);
  vec2 o = rotV(rayO - c, -rot);
  vec2 d = rotV(rayD, -rot);
  float lo = z0;
  float hi = z1;
  int face = 2;
  for (int k = 0; k < 2; k++) {
    float ok = k == 0 ? o.x : o.y;
    float dk = k == 0 ? d.x : d.y;
    float hk = k == 0 ? he.x : he.y;
    if (abs(dk) < 1e-7) {
      if (abs(ok) > hk) return -1.0;
      continue;
    }
    float za = (-hk - ok) / dk;
    float zb = (hk - ok) / dk;
    lo = max(lo, min(za, zb));
    float top = max(za, zb);
    if (top < hi) { hi = top; face = k; }
  }
  if (lo > hi) return -1.0;
  vec2 l = o + d * hi;
  local = vec3(l, hi);
  if (face == 0) n = vec3(rotV(vec2(sign(l.x), 0.0), rot), 0.0);
  else if (face == 1) n = vec3(rotV(vec2(0.0, sign(l.y)), rot), 0.0);
  return hi;
}

/** Light one layer of a prop at a world point with a world normal (premultiplied). */
vec4 litLayer(vec3 alb, vec3 n, vec3 emi, float spec, float gloss, float a, vec3 pos) {
  vec3 N = normalize(n);
  // The weather on props in the open (weather round): rain darkens them and makes them shine; snow settles on
  // whatever faces the sky (the well's rim, a drum's lid, the palms' fronds, the awnings).
#ifndef NO_WEATHER
  if (uWeather2.x > 0.0 || uWeather2.z > 0.0) {
    float open = 1.0 - roofAt(pos, vec3(0.0, 0.0, 1.0));
    float wet = uWeather2.x * open;
    alb *= 1.0 - 0.3 * wet;
    spec = mix(spec, 0.35, wet * 0.6);
    gloss = mix(gloss, 50.0, wet * 0.6);
    float snow = uWeather2.z * open * smoothstep(0.35, 0.85, N.z);
    alb = mix(alb, vec3(0.85, 0.87, 0.91), snow * 0.9);
  }
#endif
  vec3 col = shade(pos, N, alb, spec, gloss, 1.0) + emi;
  return vec4(col * a, a);
}

/** Composite b under a (both premultiplied). */
vec4 under(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }

/**
 * Finish a prop fragment: fog of war judged over its base at its height (a
 * palm's crown over a low wall is seen), the weather's mist where the
 * fragment itself is (rayPoint(z): a crown above a low bank clearer than its
 * trunk), the halo on top, depth at its height. Inside a smoke cloud it fades
 * with the smoke over it, as a body does (smoke-veil.ts; smoke-lights round:
 * a lantern's glass goes with it, its halo is veiled where the lamp hangs),
 * and once mostly hidden it writes the floor's depth, so the cloud's puffs
 * cover it as they cover the floor round it.
 */
void propOut(vec4 c, vec2 base, float z) {
  gHalo *= 1.0 - smoothstep(0.55, 1.0, length(vLocal / uHalf));
  vec3 col = c.a > 0.0 ? applyMist(warFogAt(c.rgb / c.a, base, z), rayPoint(max(z, 0.0))) * c.a : vec3(0.0);
  gl_FragDepth = depthOf(max(z, 0.0));
  if (SMOKE_COUNT > 0 && c.a > 0.0) {
    float t = smokeVeil(rayPoint(max(z, 0.0)));
    col *= t;
    c.a *= t;
    if (t < VEIL_DEPTH_CUT) gl_FragDepth = depthOf(0.0);
  }
  outColor = vec4(col + gHalo, c.a);
}

/** How much of a lamp's own glow at p (its halo) reaches the camera: through the weather's mist and a smoke cloud's veil. */
float haloThrough(vec3 p) { return mistTransmit(p) * (SMOKE_COUNT > 0 ? smokeVeil(p) : 1.0); }

/**
 * Finish a roof piece (an awning on the arcade's roof line, 2.1–2.55 m): like
 * the roofs and wall tops it hangs from, always seen by the fog of war — never
 * greyed by a pillar between the eye and it, so it cannot flip as the player
 * walks — only dimmed by the focus cone behind the aim; in the weather's mist
 * where it hangs, as the roof is. Depth at its height.
 */
void roofOut(vec4 c, vec2 base, float z) {
  gHalo *= 1.0 - smoothstep(0.55, 1.0, length(vLocal / uHalf));
  vec3 col = c.a > 0.0 ? fogColor(c.rgb / c.a, 1.0, mix(1.0, focusAt(base), max(uEye.w, 0.0))) * c.a : vec3(0.0);
  // In the weather's mist like the roof it hangs from (weather round).
  if (c.a > 0.0) col = applyMist(col / c.a, rayPoint(max(z, 0.0))) * c.a;
  outColor = vec4(col + gHalo, c.a);
  gl_FragDepth = depthOf(max(z, 0.0));
}

/** A soft contact shadow on the floor around a base of radius r (premultiplied black). */
vec4 contactShadow(vec2 base, float r, float strength) {
  float d = length(rayO - base);
  float a = (1.0 - smoothstep(r * 0.7, r * 1.6, d)) * strength;
  return vec4(0.0, 0.0, 0.0, a);
}
`;

/**
 * A prop's parts lit together (load performance): PROP_PRELUDE plus a stack of `layers` layers. Each part the ray
 * meets is laid behind the ones before it as it is met (layLit, layRaw: `col` keeps the coverage so far, exactly as
 * under() leaves it, for the parts' tests), and litLayers() lights and composites them all at the end, front to back,
 * as under() would have as each was met: the same colours, with one shade() call in the program. ANGLE's D3D
 * compiler (FXC) inlines every call site, and a prop lit where each part is met held the whole lighting once per part
 * — the yard props eleven times, minutes of compile on Windows.
 */
export function propLayers(layers: number): string {
  return /* glsl */ `${PROP_PRELUDE}
#define PROP_LAYERS ${layers}
/** The layers laid so far, front to back: albedo, normal, emission (a raw layer: its premultiplied colour), point. */
vec3 gLayerAlb[PROP_LAYERS];
vec3 gLayerN[PROP_LAYERS];
vec3 gLayerEmi[PROP_LAYERS];
vec3 gLayerPos[PROP_LAYERS];
/** Specular, gloss, coverage, and 1 for a lit layer (0: raw). */
vec4 gLayerMat[PROP_LAYERS];
int gLayerCount = 0;

/** Lay a part lit by the world behind what is laid (litLayer's arguments); col.a: the coverage so far. */
void layLit(inout vec4 col, vec3 alb, vec3 n, vec3 emi, float spec, float gloss, float a, vec3 pos) {
  int i = gLayerCount;
  gLayerAlb[i] = alb;
  gLayerN[i] = n;
  gLayerEmi[i] = emi;
  gLayerPos[i] = pos;
  gLayerMat[i] = vec4(spec, gloss, a, 1.0);
  gLayerCount = i + 1;
  col.a = col.a + a * (1.0 - col.a);
}

/** Lay a premultiplied colour (a contact shadow) behind what is laid. */
void layRaw(inout vec4 col, vec4 c) {
  int i = gLayerCount;
  gLayerEmi[i] = c.rgb;
  gLayerMat[i] = vec4(0.0, 0.0, c.a, 0.0);
  gLayerCount = i + 1;
  col.a = col.a + c.a * (1.0 - col.a);
}

/** Every layer laid, lit and composited front to back (premultiplied). */
vec4 litLayers() {
  vec4 col = vec4(0.0);
  for (int i = 0; i < gLayerCount; i++) {
    vec4 m = gLayerMat[i];
    col = under(col, m.w > 0.5 ? litLayer(gLayerAlb[i], gLayerN[i], gLayerEmi[i], m.x, m.y, m.z, gLayerPos[i]) : vec4(gLayerEmi[i], m.z));
  }
  return col;
}
`;
}

/**
 * Palm tree. uP[0]: base xy, crown height (m), trunk radius (m).
 * uP[1]: seed, crown radius (m), sway (rad), part: 0 the whole palm, 1 the
 * trunk and its roots, 2 the crown (overhead round: the crown is drawn after
 * the particles under it — a tracer passes under the fronds — the trunk with
 * the ground props).
 * The crown is PALM's palmFrond(), the same function the sun shadow uses.
 */
export const PALM_FS = /* glsl */ `${propLayers(4)}
void main() {
  setupRay();
  vec2 B = uP[0].xy;
  float top = uP[0].z;
  float tr = uP[0].w;
  float seed = uP[1].x;
  float R = uP[1].y;
  float sway = uP[1].z;
  float part = uP[1].w;
  gSkipCaster = B;
  vec2 crown = palmCrownAt(B, seed, sway);
  float px = pxSize() * 0.9;
  vec4 col = vec4(0.0);
  float zOut = 0.0;

  // The crown: fronds droop from the heart, so the surface sits lower toward the tips.
  float z = top;
  vec2 q = vec2(0.0);
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    q = rayO + rayD * z - crown;
    float t = length(q) / R;
    z = top + 0.2 - 0.8 * t * t;
  }
  vec4 fr = part > 0.5 && part < 1.5 ? vec4(0.0) : palmFrond(q, R, seed, sway, px);
  if (fr.x > 0.004) {
    float along = fr.y;
    float across = fr.z;
    vec3 green = mix(vec3(0.16, 0.27, 0.09), vec3(0.3, 0.4, 0.14), smoothstep(0.0, 1.0, along));
    vec3 dry = vec3(0.52, 0.42, 0.22);
    vec3 alb = mix(green, dry, smoothstep(0.75, 1.0, along) * 0.6);
    alb *= 0.8 + 0.3 * fract(fr.w);
    alb = mix(alb, vec3(0.58, 0.5, 0.3), (1.0 - smoothstep(0.0, 0.12, abs(across))) * 0.6);
    // Leaflets fold along the spine (a V), and the frond droops toward its tip.
    vec2 radial = q / max(length(q), 1e-4);
    vec2 perp = vec2(-radial.y, radial.x);
    vec3 n = normalize(vec3(radial * along * 1.2 + perp * sign(across) * 0.55, 1.0));
    layLit(col, alb, n, vec3(0.0), 0.12, 20.0, fr.x, rayPoint(z));
    zOut = z;
  }
  // The heart, where the fronds meet: dark fibrous bases.
  float core = part > 0.5 && part < 1.5 ? 0.0 : 1.0 - smoothstep(0.1, 0.2, length(q));
  if (core > 0.0 && col.a < 0.99) {
    layLit(col, vec3(0.3, 0.22, 0.12), vec3(0.0, 0.0, 1.0), vec3(0.0), 0.05, 8.0, core, rayPoint(top + 0.15));
    zOut = max(zOut, top + 0.15);
  }
  // The trunk (not for the crown alone): a leaning, tapering cylinder with leaf-scar rings (closest approach of the
  // ray to its axis).
  if (part <= 1.5 && col.a < 0.99) {
    vec2 lean = (crown - B) / top;
    vec2 o = rayO - B;
    vec2 v = rayD - lean;
    float zt = clamp(-dot(o, v) / max(dot(v, v), 1e-6), 0.0, top);
    vec2 off = o + v * zt;
    float rad = tr * (1.0 - 0.38 * zt / top);
    float dist = length(off);
    float a = 1.0 - smoothstep(rad - px, rad + px, dist);
    if (a > 0.0) {
      vec2 side = off / max(dist, 1e-4);
      float across = clamp(dist / rad, 0.0, 1.0);
      vec3 n = normalize(vec3(side * across, sqrt(max(1.0 - across * across, 0.0)) * 0.6 + 0.2));
      float ring = smoothstep(0.35, 0.5, abs(fract(zt / 0.13) - 0.5));
      vec3 alb = mix(vec3(0.4, 0.32, 0.23), vec3(0.28, 0.22, 0.16), ring) * (0.85 + 0.25 * vnoise(vec2(zt * 9.0, atan(side.y, side.x) * 3.0)));
      layLit(col, alb, n, vec3(0.0), 0.04, 10.0, a, rayPoint(zt) + vec3(side * rad, 0.0));
      if (zOut <= 0.0) zOut = zt;
    }
  }
  // Roots and sand heaped at the foot.
  if (part <= 1.5) layRaw(col, contactShadow(B, tr * 2.2, 0.35));
  propOut(litLayers(), B, zOut);
}
`;
