/**
 * The wall-face decal layer (effects track): the stamps drawn into the face
 * atlas (render/face-decals.ts) and the scene's read of it (FACE_DECALS, in
 * the scene shader where it shades a wall face).
 *
 * A stamp is an instanced quad over the part of one face it marks, in face
 * metres (u across the face from its tile's edge, z up), placed in that
 * face's slot. Per instance: aA = slot origin (texels), kind, seed · aB = the
 * quad (u0, z0, u1, z1) · aC = colour, alpha · aD, aE, aF = the shape's twelve
 * parameters, by kind:
 *  - FaceSpatter: centre (u, z) · foot of the source on the face (u, z) ·
 *    the source's distance to the face, the pattern's radius, droplets,
 *    droplet size · mist, core, lowest z reached (−1: all), droop (m of fall
 *    per m² of flight). Droplets sit round the centre, the pattern stretched
 *    along the incidence; each is an ellipse stretched by its own impact angle
 *    with a tail pointing away from the foot (as real spatter does), falling a
 *    little on its way.
 *  - FaceDrip: u, top z, length, half width · the bottom of the face, wander.
 *  - FaceHole: centre (u, z), size.
 *  - FaceScorch: centre (u, z), radius, strength.
 *  - FaceBurnLine: a segment of a laser's burn stroke (glsl/burn-mark.ts):
 *    its ends (u, z) · the previous segment's start (u, z), this one's
 *    strength, the previous one's (0: the stroke's first) · where the face
 *    starts along its run (the stroke's noise runs on across faces), how
 *    mineral the wall is (1: stone and metal fuse to glass).
 * Drying (uDry 1) draws the same shape as a multiply by its colour: blood
 * darkens where it lies, and nothing else changes.
 */
import { BURN_SIZE, DECAL_KIND } from "../decal-layout";
import { FACE_ATLAS_H, FACE_ATLAS_W, FACE_COLS, FACE_RES_U, FACE_RES_Z, FACE_SLOT_H, FACE_SLOT_W } from "../face-layout";
import { BURN_LINE } from "./burn-mark";
import { HEADER, NOISE } from "./common";

/** Floats of shape parameters per face stamp (aD, aE, aF). */
export const FACE_PARAMS = 12;
/** Droplets a spatter draws at most. */
export const MAX_DROPLETS = 200;

const f = (v: number): string => v.toFixed(1);

export const FACE_STAMP_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aB;
layout(location = 3) in vec4 aC;
layout(location = 4) in vec4 aD;
layout(location = 5) in vec4 aE;
layout(location = 6) in vec4 aF;
out vec2 vQ;
flat out vec4 vA;
flat out vec4 vC;
flat out vec4 vP0;
flat out vec4 vP1;
flat out vec4 vP2;
void main() {
  vec2 q = mix(aB.xy, aB.zw, aCorner);
  vec2 texel = aA.xy + q * vec2(${f(FACE_RES_U)}, ${f(FACE_RES_Z)});
  vQ = q;
  vA = aA;
  vC = aC;
  vP0 = aD;
  vP1 = aE;
  vP2 = aF;
  gl_Position = vec4(texel / vec2(${f(FACE_ATLAS_W)}, ${f(FACE_ATLAS_H)}) * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FACE_STAMP_FS = /* glsl */ `${HEADER}
${NOISE}
#define K_SPATTER ${DECAL_KIND.FaceSpatter}
#define K_DRIP ${DECAL_KIND.FaceDrip}
#define K_HOLE ${DECAL_KIND.FaceHole}
#define K_SCORCH ${DECAL_KIND.FaceScorch}
#define K_BURN ${DECAL_KIND.FaceBurnLine}
#define MAX_DROPLETS ${MAX_DROPLETS}
/** About a texel (m): edges are softened over it. */
#define TEXEL ${(1.1 / FACE_RES_U).toFixed(5)}
in vec2 vQ;
flat in vec4 vA;
flat in vec4 vC;
flat in vec4 vP0;
flat in vec4 vP1;
flat in vec4 vP2;
uniform float uDry;
out vec4 outColor;

${BURN_LINE}

int seedI() { return int(vA.w * 65536.0); }
float rnd(int i, int k) { return hash1(ivec2(i * 7 + k, seedI())); }

/** 1 inside a shape whose signed distance is d (m), softened over a texel. */
float fill(float d) { return 1.0 - smoothstep(-TEXEL * 0.5, TEXEL * 0.7, d); }

/** A spatter: x coverage of the drops and the core, y of the fine mist. */
vec2 spatter(vec2 p) {
  vec2 C = vP0.xy;
  vec2 F = vP0.zw;
  float D = max(vP1.x, 0.05);
  float R = max(vP1.y, 0.02);
  int count = int(vP1.z + 0.5);
  float S = vP1.w;
  float mist = vP2.x;
  float core = vP2.y;
  float zMin = vP2.z;
  float droop = vP2.w;
  vec2 axis = C - F;
  float off = length(axis);
  vec2 along = off > 1e-4 ? axis / off : vec2(1.0, 0.0);
  vec2 across = vec2(-along.y, along.x);
  // The spray meets the wall at a slant: its pattern stretches along the slant.
  float E = clamp(sqrt(D * D + off * off) / D, 1.0, 3.0);
  vec2 q = p - C;
  vec2 l = vec2(dot(q, along) / E, dot(q, across)) / R;
  float drops = 0.0;
  float fine = 0.0;
  // The core: where the spray is thickest (close, heavy hits), an irregular blotch.
  if (core > 0.0 && p.y >= zMin) {
    float r = length(l);
    float ang = atan(l.y, l.x);
    float edge = 0.42 * core * (0.8 + 0.14 * sin(ang * 3.0 + vA.w * 40.0) + 0.09 * sin(ang * 7.0 + vA.w * 13.0) + 0.3 * (vnoise(l * 4.0 + vA.w * 30.0) - 0.5));
    drops = fill((r - edge) * R) * 0.94;
  }
  // The mist: a speckle of fine dots, thick in the middle, thinning out, over a faint film where it is thickest.
  if (mist > 0.0 && p.y >= zMin) {
    float dens = exp(-dot(l, l) * 1.4) * mist;
    fine = dens * dens * 0.3 * (0.55 + 0.9 * vnoise(p * 26.0 + vA.w * 70.0));
    const float cell = 0.017;
    vec2 g = p / cell;
    ivec2 c = ivec2(floor(g));
    for (int j = 0; j < 4 + LOOP_ZERO; j++) {
      ivec2 k = c + ivec2(j & 1, j >> 1) - ivec2(1, 1) + ivec2(step(0.5, fract(g)));
      uint h = hashI2(k + ivec2(seedI(), seedI() * 3));
      float h0 = float(h & 255u) / 255.0;
      if (h0 >= dens) continue;
      vec2 at = (vec2(k) + 0.2 + 0.6 * vec2(float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0) * cell;
      float r = cell * (0.16 + 0.22 * float(h >> 24u) / 255.0);
      fine = max(fine, fill(length(p - at) - r) * 0.8);
    }
  }
  // The drops: each flew from the source in a straight line, falling a little.
  for (int i = 0; i < MAX_DROPLETS + LOOP_ZERO; i++) {
    if (i >= count) break;
    float h0 = rnd(i, 0);
    float h1 = rnd(i, 1);
    float h2 = rnd(i, 2);
    float h3 = rnd(i, 3);
    float h4 = rnd(i, 4);
    float rr = sqrt(-2.0 * log(max(h0, 1e-4))) * 0.5;
    float th = h1 * TAU;
    vec2 P = C + along * (cos(th) * rr * R * E) + across * (sin(th) * rr * R);
    vec2 fp = P - F;
    float travel = sqrt(D * D + dot(fp, fp));
    P.y -= droop * (0.4 + 1.2 * h3) * travel * travel;
    if (P.y < zMin) continue;
    // Many small drops, a few big ones (bigger in the thick of it).
    float s = S * (0.45 + 1.7 * h2 * h2 * h2) * (1.2 - 0.35 * min(rr, 1.6));
    // Stretched by the angle it struck at; about half the drops trail a tail, of their own length.
    float e = clamp(travel / D, 1.0, 2.6);
    float tail = s * (e - 1.0) * 2.4 * step(0.45, h4) * (0.4 + h4);
    vec2 d2 = p - P;
    float reach = s * e + tail + TEXEL * 2.0;
    if (dot(d2, d2) > reach * reach) continue;
    // Its tail points away from the foot: the way it flew.
    vec2 t = dot(fp, fp) > 1e-8 ? normalize(fp) : along;
    float x = dot(d2, t);
    float y = t.x * d2.y - t.y * d2.x;
    float d = length(vec2(x / e, y)) - s;
    if (tail > 1e-4) {
      float tx = clamp(x, 0.0, s * e + tail);
      float w = s * 0.42 * (1.0 - tx / (s * e + tail));
      d = min(d, length(vec2(x - tx, y)) - w);
    }
    drops = max(drops, fill(d) * (0.8 + 0.18 * h2));
  }
  return vec2(drops, fine);
}

/** A run of blood down the face: it wanders a little, thins as it goes and gathers in a drop at its end. */
float drip(vec2 p) {
  float u = vP0.x;
  float top = vP0.y;
  float w = max(vP0.w, 0.002);
  float bottom = max(top - vP0.z, vP1.x + w);
  float wander = vP1.y;
  float run = max(top - bottom, 1e-3);
  float depth = clamp(top - p.y, 0.0, run);
  float cx = u + (vnoise(vec2(depth * 6.0, vA.w * 91.0)) - 0.5) * wander * smoothstep(0.0, 0.08, depth);
  float width = w * mix(1.0, 0.55, depth / run);
  float d = max(abs(p.x - cx) - width, max(p.y - top, bottom - p.y));
  float ex = u + (vnoise(vec2(run * 6.0, vA.w * 91.0)) - 0.5) * wander * smoothstep(0.0, 0.08, run);
  d = min(d, length((p - vec2(ex, bottom + w * 0.3)) * vec2(1.0, 0.8)) - w * 1.35);
  d = min(d, length(p - vec2(u, top)) - w * 1.3);
  return fill(d) * 0.92;
}

/** A bullet hole: a dark pit, a pale chipped ring, a few cracks (the colour is the chips'). Premultiplied. */
vec4 hole(vec2 p) {
  float size = max(vP0.z, 0.02);
  vec2 l = (p - vP0.xy) / size;
  float r = length(l);
  float ang = atan(l.y, l.x);
  float jag = 0.06 * sin(ang * 5.0 + vA.w * 30.0) + 0.04 * sin(ang * 9.0 + vA.w * 13.0);
  float soft = TEXEL / size;
  float pit = 1.0 - smoothstep(0.3 - soft, 0.3 + soft, r + jag * 0.5);
  float ring = (1.0 - smoothstep(0.62 - soft, 0.62 + soft, r + jag)) * (1.0 - pit);
  float crack = 0.0;
  for (int i = 0; i < 3 + LOOP_ZERO; i++) {
    float ca = vA.w * 17.0 + float(i) * 2.1;
    vec2 dir = vec2(cos(ca), sin(ca));
    float along = dot(l, dir);
    float off = abs(l.x * dir.y - l.y * dir.x);
    crack = max(crack, (1.0 - smoothstep(0.02, 0.02 + soft, off)) * step(0.25, along) * (1.0 - smoothstep(0.55, 0.95, along)));
  }
  float a = max(pit, max(ring * 0.7, crack * 0.75)) * (1.0 - smoothstep(0.9, 1.0, r));
  vec3 alb = mix(vC.rgb * 1.3, vC.rgb * 0.12, max(pit, crack * 0.6));
  return vec4(alb * a, a);
}

/** Soot from a blast: a black heart that climbs the wall in streaks, greying at its edge. Premultiplied. */
vec4 scorch(vec2 p) {
  vec2 q = (p - vP0.xy) / max(vP0.z, 0.05);
  q.y = q.y > 0.0 ? q.y * 0.5 : q.y * 1.6;
  float r = length(q);
  float streak = vnoise(vec2(p.x * 9.0 + vA.w * 40.0, p.y * 1.3)) * 0.6 + vnoise(vec2(p.x * 23.0, p.y * 3.0 + vA.w * 9.0)) * 0.4;
  float k = r + (streak - 0.5) * 0.5 + (vnoise(p * 6.0 + vA.w * 20.0) - 0.5) * 0.25;
  float a = (1.0 - smoothstep(0.3, 1.0, k)) * pow(clamp(vP0.w, 0.0, 1.0), 0.4);
  vec3 col = mix(vC.rgb, vC.rgb * 2.0 + vec3(0.05, 0.043, 0.035), smoothstep(0.4, 0.95, k));
  return vec4(col * a, a);
}

void main() {
  int kind = int(vA.z + 0.5);
  vec2 p = vQ;
  vec4 col = vec4(0.0);
  if (kind == K_SPATTER) {
    vec2 c = spatter(p);
    float a = max(c.x, c.y);
    // Thick drops are darker than the thin film of the mist.
    vec3 blood = vC.rgb * (c.x >= c.y ? 0.92 : 1.12);
    col = vec4(blood * a, a);
  } else if (kind == K_DRIP) {
    float a = drip(p);
    col = vec4(vC.rgb * 0.9 * a, a);
  } else if (kind == K_HOLE) {
    col = hole(p);
  } else if (kind == K_SCORCH) {
    col = scorch(p);
  } else if (kind == K_BURN) {
    // A segment of a laser's burn, the union with the one before it; its noise read along the wall's run.
    vec3 size = vec3(${BURN_SIZE.face.map((v) => v.toFixed(3)).join(", ")});
    vec2 w = p + vec2(vP2.x, 0.0);
    float spot = length(vP0.zw - vP0.xy) < 1e-4 ? 1.0 : 0.0;
    vec4 now = burnLook(burnDepth(p, vP0.xy, vP0.zw, vP1.z, w, vA.w, size, TEXEL, spot), vP2.y);
    vec4 was = vP1.w > 0.0 ? burnLook(burnDepth(p, vP1.xy, vP0.xy, vP1.w, w, vA.w, size, TEXEL, 0.0), vP2.y) : vec4(0.0);
    col = burnOver(now, was);
  }
  col *= vC.a;
  if (col.a < 0.002) discard;
  // Drying: the same shape, multiplying what is there by the stamp's colour.
  if (uDry > 0.5) outColor = vec4(mix(vec3(1.0), vC.rgb, col.a), 1.0);
  else outColor = col;
}
`;

/**
 * The scene's read (needs Mat and MAP_SIZE): where a ray meets a wall face,
 * its tile's lookup texel says whether that face holds a slot; only then is
 * the atlas sampled. Faces without marks cost one texel fetch.
 */
export const FACE_DECALS = /* glsl */ `
uniform sampler2D uFaceSlots;
uniform sampler2D uFaceAtlas;

/** Marks on the wall face through pos (normal n, pointing out of solid tile t): premultiplied over the albedo. */
void applyFaceDecals(inout Mat m, vec3 pos, vec3 n, ivec2 t) {
  if (t.x < 0 || t.y < 0 || t.x >= int(MAP_SIZE.x) || t.y >= int(MAP_SIZE.y)) return;
  vec4 slots = texelFetch(uFaceSlots, t, 0);
  bool alongY = abs(n.x) > 0.5;
  float s = alongY ? (n.x < 0.0 ? slots.r : slots.g) : (n.y < 0.0 ? slots.b : slots.a);
  if (s < 0.5 / 255.0) return;
  int slot = int(s * 255.0 + 0.5) - 1;
  float u = alongY ? pos.y - float(t.y) : pos.x - float(t.x);
  vec2 origin = vec2(float(slot % ${FACE_COLS}), float(slot / ${FACE_COLS})) * vec2(${f(FACE_SLOT_W)}, ${f(FACE_SLOT_H)});
  vec2 texel = origin + clamp(vec2(u * ${f(FACE_RES_U)}, pos.z * ${f(FACE_RES_Z)}), vec2(0.5), vec2(${f(FACE_SLOT_W - 0.5)}, ${f(FACE_SLOT_H - 0.5)}));
  vec4 d = textureLod(uFaceAtlas, texel / vec2(${f(FACE_ATLAS_W)}, ${f(FACE_ATLAS_H)}), 0.0) * gPlayMask;
  m.albedo = m.albedo * (1.0 - d.a) + d.rgb;
}
`;
