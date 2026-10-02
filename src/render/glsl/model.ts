/**
 * drawModel (foundation §3.10, P7b): one GLSL loop draws any model of the
 * atlas (render/model-atlas.ts) — the gun in a soldier's hands (the soldier
 * shader), a weapon on the floor, and later projectiles, emplacements, drones
 * and vehicles (the `model` entity shader). It needs SOLDIER_PRELUDE (the
 * camera ray, lay(), edge(), cover()) and, for custom parts, WEAPON_LEGACY
 * and MODEL_CUSTOM before it.
 *
 * The camera ray is taken into the model's frame once (its origin, yaw,
 * pitch and roll); the whole model is skipped where the ray misses its bound
 * sphere, then each part where the ray misses the part's (one texel read),
 * and parts smaller than a third of a pixel. A part that remains is read
 * (four more texels), moved by its animation, taken into its own frame (its
 * turn), met flat or solid, given its material and pattern, and laid into
 * the surface at its height like every other part of a body.
 */
import { MODEL_DEFS } from "./model-defs";
import { MODEL_MATERIALS } from "./model-materials";
import { MODEL_SHAPES } from "./model-shapes";

export const MODEL_GLSL = /* glsl */ `
${MODEL_DEFS}
/** The atlas row a part's texels are read from: its page's (a program built with MODEL_PAGES), else the model's own. */
#ifdef MODEL_PAGES
#define M_ROW prow
#else
#define M_ROW row
#endif
/** A vehicle's hull draw (Phase 8; set by the model shader from uExtra for a model flagged a vehicle): its front
 * wheels' steering (rad), the embers glowing through a burning wreck (0..1), its livery's colour, its scorch. */
float gSteer = 0.0;
float gEmbers = 0.0;
vec3 gLivery = vec3(1.0);
float gScorch = 0.0;
/** A building's draw (Buildings; the same flag): how many of its parts are up (0: all of them — a site shows the
 * first ones), and a plan held up (1: it may stand there, 2: it may not; 0: a thing that is). */
int gParts = 0;
float gGhost = 0.0;
${MODEL_SHAPES}
${MODEL_MATERIALS}

/** Is the line o + d·t farther than r from c? (id: 1 / d·d) */
bool mMisses(vec3 o, vec3 d, float id, vec3 c, float r) {
  vec3 w = c - o;
  vec3 off = w - d * (dot(w, d) * id);
  return dot(off, off) > r * r;
}

/** Rotate v by the unit quaternion q (a part's turn: part → model; its conjugate, model → part). */
vec3 mRotate(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

/** Turn a point about the z axis through pivot p by −a (the inverse of a part turned by a). */
vec3 mUnturnZ(vec3 v, vec3 p, float a) {
  vec3 w = v - p;
  float c = cos(a);
  float s = sin(a);
  return p + vec3(c * w.x + s * w.y, -s * w.x + c * w.y, w.z);
}

/** Pitch a point about the y axis through pivot p back down by a (the inverse of a part pitched up by a). */
vec3 mUnpitch(vec3 v, vec3 p, float a) {
  vec3 w = v - p;
  float c = cos(a);
  float s = sin(a);
  return p + vec3(c * w.x + s * w.z, w.y, -s * w.x + c * w.z);
}

/** Roll a point about the x axis through pivot p back by a (the inverse of a part rolled by a: its +y side up). */
vec3 mUnroll(vec3 v, vec3 p, float a) {
  vec3 w = v - p;
  float c = cos(a);
  float s = sin(a);
  return p + vec3(w.x, c * w.y + s * w.z, -s * w.y + c * w.z);
}

/**
 * The part-frame ray met by part shape \`shape\` (flat or solid). Each primitive is called from one place (FXC, ANGLE's
 * D3D compiler, inlines every call site): every solid's impostor through the one mSolidLod call at the end, and a
 * solid disc as a solid tube standing on its end through the one mTubeSolid call (its axes swapped, and back).
 */
MHit mShape(int shape, int flags, vec3 pr, vec3 pd, vec4 p1, vec4 p2, float px) {
  // (WebGL allows no ?: on structs.)
  // A solid part is met as an impostor (mSolidLod: its footprint along the axis facing the camera) when that loses
  // under ¾ px: when it is a pixel or so thick, or when the camera looks so nearly along one of its axes that its
  // sides would show as a sliver — a gun in the hands, seen from above. The same look for a fraction of the work.
  // In the soldiers' hands (MODEL_HELD) every solid part is: the full solids' code would cost the whole soldier
  // program registers, and from above a held gun's parts are their footprints.
  bool solid = (flags & FLAG_SOLID) != 0;
  float lod = px * 1.5;
  vec3 dir = abs(pd) / length(pd);
  // The impostor's arguments (a disc: its axes swapped, and back).
  vec3 le;
  float lw1;
  float lh1;
  bool ltube = true;
  bool swap = false;
  // A solid tube (or disc) met in full: its half length and end radii.
  bool full = false;
  vec3 tube = vec3(p1.x, p1.y, p1.z);
  if (shape == SHAPE_BOX) {
    if (!solid) return mBoxFlat(pr, pd, p1, p2.z, (flags & FLAG_CURVE) != 0, px);
#ifndef MODEL_HELD
    float ak = max(dir.x, max(dir.y, dir.z));
    float ek = dir.x >= ak ? p1.x : (dir.y >= ak ? max(p1.y, p1.z) : max(p2.x, p2.y));
    float sliver = 2.0 * ek * sqrt(max(1.0 - ak * ak, 0.0)) / ak;
    if (sliver >= px * 0.75 && min(max(p1.y, p1.z), max(p2.x, p2.y)) >= lod) return mBoxSolid(pr, pd, p1, p2, px);
#endif
    le = vec3(p1.x, p1.y, p2.x);
    lw1 = p1.z;
    lh1 = p2.y;
    ltube = false;
  } else if (shape == SHAPE_TUBE) {
    if (!solid) return mTubeFlat(pr, pd, p1, (flags & FLAG_ROUND) != 0, px);
#ifndef MODEL_HELD
    // Across its axis a tube's outline is the same from any side: only its caps, tipped toward the camera, differ.
    float r = max(p1.y, p1.z);
    full = r >= lod && !(dir.x < 0.7 && 2.0 * r * dir.x < px * 0.75);
#endif
    le = vec3(p1.x, p1.y, p1.y);
    lw1 = p1.z;
    lh1 = p1.z;
  } else if (shape == SHAPE_BALL) {
#ifndef MODEL_HELD
    if (solid) return mBallSolid(pr, pd, vec3(p1.x, p1.y, p2.x), px);
#endif
    return mBallFlat(pr, pd, p1, px);
  } else if (shape == SHAPE_DISC) {
    if (!solid) return mDiscFlat(pr, pd, p1, 0.0, p2.z, px);
#ifndef MODEL_HELD
    // A solid disc: a tube standing on its end (radius w0, half height h0).
    full = min(p1.y, p2.x) >= lod;
    tube = vec3(p2.x, p1.y, p1.y);
#endif
    le = vec3(p2.x, p1.y, p1.y);
    lw1 = p1.y;
    lh1 = p1.y;
    swap = true;
  } else {
    return mRing(pr, pd, p1, px);
  }
  vec3 sr = swap ? pr.zyx : pr;
  vec3 sd = swap ? pd.zyx : pd;
  MHit h;
#ifndef MODEL_HELD
  if (full) h = mTubeSolid(sr, sd, tube.x, tube.y, tube.z, p2.z, px);
  else
#endif
  h = mSolidLod(sr, sd, le, lw1, lh1, ltube, p2.z, px);
  if (swap) {
    h.n = h.n.zyx;
    h.q = h.q.zyx;
  }
  return h;
}

/**
 * The custom part the last drawModel met (its number, 0: none), and where to draw it (its model's origin, turn,
 * bore and animation): a custom part is its model's only part (render/model-atlas.ts check), drawn by drawCustom()
 * after the loop — outside every loop, so its code is in the program once (FXC inlines every call, and code inside a
 * loop costs it several times more).
 */
int gCustom = 0;
vec3 gCustomAt = vec3(0.0);
vec4 gCustomTurn = vec4(0.0);
vec4 gCustomAnim = vec4(0.0);

/**
 * Draw model \`row\` of the atlas with its origin (grip) at o, turned by yaw, pitched by pitch (its muzzle up) and
 * rolled by roll (its right side up). anim: action (0 home .. 1 back), light (0/1), spin (rad), heat (0..1); anim2:
 * the magazine's MAG_STATE, turret yaw (a revolver's crane: its swing 0..1), barrel pitch, wheel turn.
 */
void drawModel(inout Surf s, int row, vec3 o, float yaw, float pitch, float roll, vec4 anim, vec4 anim2, float px) {
  if (row <= 0) return;
  // What the anti-aliasing and the play-zoom outline can reach past a part: its pixel, the outline's width.
  float pad = px * 1.5 + gEdgeW;
  // The cheapest test first: the ray near the origin's height misses the sphere round the origin that holds every
  // part (H2.w; turned by any yaw, pitch and roll), grown by how far the ray leans across its height.
  vec4 b2r = mdl(row, 2);
  vec2 off = rayAt(o.z).xy - o.xy;
  float reach = b2r.w + pad;
  if (dot(off, off) > reach * reach * (1.0 + dot(rD.xy, rD.xy))) return;
  vec4 head = mdl(row, 0);
  // The model's frame in the drawing space, and the camera ray in it.
  float cy = cos(yaw);
  float sy = sin(yaw);
  float cp = cos(pitch);
  float sp = sin(pitch);
  vec3 F = vec3(cy * cp, sy * cp, sp);
  vec3 R0 = vec3(-sy, cy, 0.0);
  vec3 U0 = cross(F, R0);
  float cr = cos(roll);
  float sr = sin(roll);
  vec3 R = R0 * cr + U0 * sr;
  vec3 U = U0 * cr - R0 * sr;
  vec3 w = rO - o;
  vec3 ro = vec3(dot(w, F), dot(w, R), dot(w, U));
  vec3 rd = vec3(dot(rD, F), dot(rD, R), dot(rD, U));
  float ird = 1.0 / dot(rd, rd);
  // Where the ray crosses the model's box (grown by the pad), if it does.
  vec3 b1 = mdl(row, 1).xyz;
  vec3 b2 = b2r.xyz;
  vec3 safe = mix(rd, vec3(1e-8), step(abs(rd), vec3(1e-8)));
  vec3 ta = (b1 - pad - ro) / safe;
  vec3 tb = (b2 + pad - ro) / safe;
  vec3 tn = min(ta, tb);
  vec3 tf = max(ta, tb);
  float tIn = max(max(tn.x, tn.y), tn.z);
  float tOut = min(min(tf.x, tf.y), tf.z);
  if (tIn > tOut) return;
  // The parts in the slices along x that the ray's span there reaches (the atlas's bins).
  float xa = ro.x + rd.x * tIn;
  float xb = ro.x + rd.x * tOut;
  float bw = max((b2.x - b1.x) / float(MODEL_BINS), 1e-6);
  int k0 = clamp(int(floor((min(xa, xb) - pad - b1.x) / bw)), 0, MODEL_BINS - 1);
  int k1 = clamp(int(floor((max(xa, xb) + pad - b1.x) / bw)), 0, MODEL_BINS - 1);
  ivec4 mask = ivec4(0);
  for (int k = k0; k <= k1; k++) mask |= ivec4(mdl(row, BIN_TEXEL + k) + 0.5);
#ifdef MODEL_PAGES
  int n = int(head.x + 0.5);
#else
  // (This program reads one page — PAGE_PARTS parts —, as every model had before the atlas had pages: a model of
  // more is drawn by the program built with MODEL_PAGES, client/looks/model-custom.ts.)
  int n = min(int(head.x + 0.5), PAGE_PARTS);
#endif
#ifndef MODEL_HELD
  // A site: only what is built of it, in the order its parts are written.
  if (gParts > 0) n = min(n, gParts);
#endif
  // Every part in order, a cluster's tubes one after another, in one loop: a step a part, or a tube of a cluster
  // (FXC, ANGLE's D3D compiler, took a third longer over the tubes' loop nested in the parts'). \`part\`, \`tube\`:
  // what the next step draws; H0.w: the steps a model takes at most (render/model-atlas.ts).
  int steps = int(head.w + 0.5);
  int part = 0;
  int tube = 0;
#ifdef MODEL_PAGES
  // The page the loop is in (PAGE_PARTS parts a row: the model's own row, then the rows from H5.w): its row, the
  // part the next page begins at, and where part 0's texels would be in its row (part i's: pbase + i × PART_TEXELS).
  int prow = row;
  int pend = PAGE_PARTS;
  int pbase = MODEL_HEADER;
#endif
  for (int iter = 0; iter < steps; iter++) {
    if (part >= n) break;
    // This step's part and tube; the next step's: the next part, unless this cluster has tubes left (below).
    int i = part;
    int t = tube;
    part++;
    tube = 0;
#ifdef MODEL_PAGES
    // The next page begins at this part: its row, its own bins. (A cluster comes back to its part for each tube: the
    // page is turned by then, and the next one begins PAGE_PARTS parts on.)
    if (i == pend) {
      prow = int(mdl(row, 5).w + 0.5) + (i >> PAGE_SHIFT) - 1;
      pend += PAGE_PARTS;
      pbase -= PAGE_PARTS * PART_TEXELS;
      mask = ivec4(0);
      for (int k = k0; k <= k1; k++) mask |= ivec4(mdl(prow, BIN_TEXEL + k) + 0.5);
    }
    if (((mask[(i >> 4) & 3] >> (i & 15)) & 1) == 0) continue;
    int base = pbase + i * PART_TEXELS;
#else
    if (((mask[i >> 4] >> (i & 15)) & 1) == 0) continue;
    int base = MODEL_HEADER + i * PART_TEXELS;
#endif
    vec4 p0 = mdl(M_ROW, base);
    if (p0.w < px * 0.35) continue;
    vec4 p4 = mdl(M_ROW, base + 4);
    // Its code's first word (P4.x): how it moves and how it is met.
    int code = int(p4.x + 0.5);
    int anm = P_ANIM(code);
    // Its animation moves the ray the other way.
    vec3 mo = ro;
    vec3 md = rd;
    if (anm == ANIM_ACTION) mo.x += p4.z * anim.x;
    else if (anm == ANIM_MAG && anim2.x > 0.5 && anim2.x < 2.5) continue;
    else if (anm == ANIM_LID && anim.x > 0.0) {
      // A feed cover: hinged along its +x end's foot, its −x end raised by travel × action.
      vec4 lp1 = mdl(M_ROW, base + 1);
      vec4 lp2 = mdl(M_ROW, base + 2);
      vec3 hinge = p0.xyz + vec3(lp1.x, 0.0, -max(lp2.x, lp2.y));
      mo = mUnpitch(mo, hinge, -p4.z * anim.x);
      md = mUnpitch(md, vec3(0.0), -p4.z * anim.x);
    }
    else if (anm == ANIM_CRANE && anim2.y > 0.0) {
      // A revolver's cylinder on its crane: swung out about the hinge (H5, along x) by travel × the swing.
      float a = p4.z * anim2.y;
      mo = mUnroll(mo, mdl(row, 5).xyz, a);
      md = mUnroll(md, vec3(0.0), a);
    }
#ifndef MODEL_HELD
    else if (anm == ANIM_TURRET || anm == ANIM_BARREL) {
      // Turned with the turret about its pivot (H5); a gun's parts pitched about theirs (H6) first.
      mo = mUnturnZ(mo, mdl(row, 5).xyz, anim2.y);
      md = mUnturnZ(md, vec3(0.0), anim2.y);
      if (anm == ANIM_BARREL) {
        mo = mUnpitch(mo, mdl(row, 6).xyz, anim2.z);
        md = mUnpitch(md, vec3(0.0), anim2.z);
      }
    } else if (anm == ANIM_STEER) {
      // A steered wheel (a vehicle): turned about its own centre by the steering.
      mo = mUnturnZ(mo, p0.xyz, gSteer);
      md = mUnturnZ(md, vec3(0.0), gSteer);
    }
    // A burnt-out hull has lost its tyres (rubber on its wheels): only the rims are left.
    if (gScorch > 0.5 && (anm == ANIM_WHEEL || anm == ANIM_STEER) && mFinish(P_MATERIAL(int(p4.w + 0.5))) == FINISH_RUBBER) continue;
#endif
    int flags = P_FLAGS(code);
    bool turned = (flags & FLAG_TURNED) != 0;
    if (turned || anm == ANIM_TURRET || anm == ANIM_BARREL || anm == ANIM_LID) {
      if (mMisses(mo, md, ird, p0.xyz, p0.w + pad)) continue;
    } else {
      // A part with no turn: its own box (P3), grown by the pad, against the ray.
      vec3 e = mdl(M_ROW, base + 3).xyz + pad;
      vec3 sd = mix(md, vec3(1e-8), step(abs(md), vec3(1e-8)));
      vec3 pa = (p0.xyz - e - mo) / sd;
      vec3 pb = (p0.xyz + e - mo) / sd;
      vec3 pn = min(pa, pb);
      vec3 pf = max(pa, pb);
      float top = min(min(pf.x, pf.y), pf.z);
      if (max(max(pn.x, pn.y), pn.z) > top) continue;
      // Wholly under a surface already opaque here (a magazine under its receiver, written after it): hidden. (Judged
      // before a cluster's first tube, for all of them.)
      if (t == 0 && s.a > 0.999 && top < s.h - 0.004) continue;
    }
    int shape = P_SHAPE(code);
    if (shape == SHAPE_CUSTOM) {
      // Drawn after the loop (drawCustom): it is the model's only part.
      gCustom = P_CUSTOM(int(p4.w + 0.5));
      gCustomAt = o;
      gCustomTurn = vec4(yaw, pitch, head.y, 0.0);
      gCustomAnim = anim;
      continue;
    }
    vec4 p1 = mdl(M_ROW, base + 1);
    vec4 p2 = mdl(M_ROW, base + 2);
    vec3 pr = mo - p0.xyz;
    vec3 pd = md;
    // Its turn (a unit quaternion, part → model): the ray into the part's frame by its inverse.
    vec4 qt = turned ? mdl(M_ROW, base + 3) : vec4(0.0, 0.0, 0.0, 1.0);
    if (turned) {
      pr = mRotate(vec4(-qt.xyz, qt.w), pr);
      pd = mRotate(vec4(-qt.xyz, qt.w), pd);
    }
    if ((anm == ANIM_SPIN && shape != SHAPE_CLUSTER) || anm == ANIM_WHEEL || anm == ANIM_STEER) {
      // Turned about its own x: rotary barrels by the spin, a wheel (a vehicle's) by the wheel turn.
      float a = anm == ANIM_SPIN ? anim.z : anim2.w;
      float c = cos(a);
      float sn = sin(a);
      pr.yz = vec2(c * pr.y + sn * pr.z, -sn * pr.y + c * pr.z);
      pd.yz = vec2(c * pd.y + sn * pd.z, -sn * pd.y + c * pd.z);
    }
    // Its code's second word (P4.w): its material and its pattern — read here, before the part is met, as the first
    // atlas's loop read them (read once it is hit, they cost the models' draws 6 % at play zoom on Vulkan).
    int codeB = int(p4.w + 0.5);
    int mtl = P_MATERIAL(codeB);
    int detail = P_DETAIL(codeB);
    int count = shape == SHAPE_CLUSTER ? int(p4.y + 0.5) : 1;
    if (t >= count) continue;
    if (t + 1 < count) {
      part = i;
      tube = t + 1;
    }
    {
      vec3 cr0 = pr;
      int sub = shape;
      if (shape == SHAPE_CLUSTER) {
        // Tube t of the cluster, turned round its axis by the spin.
        float a = anim.z + 6.2832 * float(t) / float(count);
        cr0 -= vec3(0.0, cos(a), sin(a)) * p2.w;
        sub = SHAPE_TUBE;
      }
      MHit h = mShape(sub, flags, cr0, pd, p1, p2, px);
      edge(h.d);
      if (h.a <= 0.002) continue;
      vec3 nq = h.n;
      vec3 nm = mRotate(qt, nq);
      vec3 nw = normalize(F * nm.x + R * nm.y + U * nm.z);
      MLook l = mMaterial(mtl, h, nw, anm, anim, px);
      if (detail != DETAIL_NONE) {
        MHit hd = h;
        vec3 bare = l.alb;
        // A running chain (anim "chain"): its pattern slides along the part by the spin value (m) × its travel's way.
        if (anm == ANIM_CHAIN) hd.q.x = mod(h.q.x + p1.x + anim.z * p4.z, 2.0 * max(p1.x, 1e-4)) - p1.x;
        mDetail(l, nq, hd, detail, p4.y, sub, p1.x, max(p1.y, p1.z), p2.w, px);
        // At speed its links blur into a grey band that glints.
        if (anm == ANIM_CHAIN) {
          l.alb = mix(l.alb, bare * 0.75, anim.w * 0.8);
          nq = mix(nq, h.n, anim.w * 0.8);
        }
        nm = mRotate(qt, normalize(nq));
        nw = normalize(F * nm.x + R * nm.y + U * nm.z);
      }
      lay(s, h.a * l.a, h.t, nw, l.alb, l.emi, l.spec, l.gloss);
    }
  }
}

/**
 * Draw the custom part the last drawModel met, if any (gCustom), as it would have drawn it. Only the programs built
 * with MODEL_CUSTOM_PARTS (\`soldier-custom\`, \`model-custom\`) have the custom parts' code; the renderers draw a
 * model with a custom part with those (client/looks/model-custom.ts).
 */
void drawCustom(inout Surf s, float px) {
#ifdef MODEL_CUSTOM_PARTS
  if (gCustom > 0) customPart(s, gCustom, gCustomAt, gCustomTurn.x, gCustomTurn.y, gCustomTurn.z, gCustomAnim, px);
#endif
  gCustom = 0;
}

/**
 * What the off hand holds for model \`row\` (what: MAG_STATE): a grenade's pin (4), a shell (3), or the model's
 * magazine (its half length and colour: atlas header H4; none when 0).
 */
void drawHeldModel(inout Surf s, int row, float what, vec3 hand, float yaw, float px) {
  vec3 f = yawFwd(yaw);
  if (what > 3.5) {
    float ring = cover(abs(length(flatAt(hand.z + 0.03, hand.xy, yaw) - vec2(0.02, -0.03)) - 0.013) - 0.003, px);
    lay(s, ring, hand.z + 0.03, vec3(0.0, 0.0, 1.0), W_STEEL, vec3(0.0), 1.2, 80.0);
  } else if (what > 2.5) {
    Hit sh = tube(hand + vec3(0.0, 0.0, 0.03) - f * 0.03, hand + vec3(0.0, 0.0, 0.03) + f * 0.03, 0.011, 0.011, px);
    layHit(s, sh, mix(vec3(0.55, 0.06, 0.04), vec3(0.6, 0.45, 0.15), step(0.8, sh.s)), vec3(0.0), 0.6, 40.0);
  } else if (what > 0.5 && row > 0) {
    vec4 held = mdl(row, 4);
    if (held.x <= 0.0) return;
    float l = held.x;
    Hit m = tube(hand + vec3(0.0, 0.0, 0.035) - f * l, hand + vec3(0.0, 0.0, 0.035) + f * l * 0.3, 0.016, 0.014, px);
    layHit(s, m, held.yzw, vec3(0.0), 0.5, 40.0);
  }
}
`;
