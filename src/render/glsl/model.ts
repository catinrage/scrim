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
${MODEL_SHAPES}
${MODEL_MATERIALS}

/** Is the line o + d·t farther than r from c? (id: 1 / d·d) */
bool mMisses(vec3 o, vec3 d, float id, vec3 c, float r) {
  vec3 w = c - o;
  vec3 off = w - d * (dot(w, d) * id);
  return dot(off, off) > r * r;
}

/** A unit quaternion as the matrix whose columns are a part's axes in its model's frame. */
mat3 mQuat(vec4 q) {
  return mat3(
    1.0 - 2.0 * (q.y * q.y + q.z * q.z), 2.0 * (q.x * q.y + q.w * q.z), 2.0 * (q.x * q.z - q.w * q.y),
    2.0 * (q.x * q.y - q.w * q.z), 1.0 - 2.0 * (q.x * q.x + q.z * q.z), 2.0 * (q.y * q.z + q.w * q.x),
    2.0 * (q.x * q.z + q.w * q.y), 2.0 * (q.y * q.z - q.w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y));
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

/** The part-frame ray met by part shape \`shape\` (flat or solid). */
MHit mShape(int shape, int flags, vec3 pr, vec3 pd, vec4 p1, vec4 p2, float px) {
  // (WebGL allows no ?: on structs.)
  bool solid = (flags & FLAG_SOLID) != 0;
  if (shape == SHAPE_BOX) {
    if (solid) return mBoxSolid(pr, pd, p1, p2, px);
    return mBoxFlat(pr, pd, p1, p2.z, (flags & FLAG_CURVE) != 0, px);
  }
  if (shape == SHAPE_TUBE) {
    if (solid) return mTubeSolid(pr, pd, p1.x, p1.y, p1.z, p2.z, px);
    return mTubeFlat(pr, pd, p1, (flags & FLAG_ROUND) != 0, px);
  }
  if (shape == SHAPE_BALL) {
    if (solid) return mBallSolid(pr, pd, vec3(p1.x, p1.y, p2.x), px);
    return mBallFlat(pr, pd, p1, px);
  }
  if (shape == SHAPE_DISC) {
    if (solid) return mDiscSolid(pr, pd, p1, p2.x, p2.z, px);
    return mDiscFlat(pr, pd, p1, 0.0, p2.z, px);
  }
  return mRing(pr, pd, p1, px);
}

/**
 * Draw model \`row\` of the atlas with its origin (grip) at o, turned by yaw, pitched by pitch (its muzzle up) and
 * rolled by roll (its right side up). anim: action (0 home .. 1 back), light (0/1), spin (rad), heat (0..1); anim2:
 * the magazine's MAG_STATE, turret yaw, barrel pitch, wheel turn.
 */
void drawModel(inout Surf s, int row, vec3 o, float yaw, float pitch, float roll, vec4 anim, vec4 anim2, float px) {
  if (row <= 0) return;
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
  float pad = px * 3.0 + gEdgeW;
  vec4 b1 = mdl(row, 1);
  if (mMisses(ro, rd, ird, 0.5 * (b1.xyz + mdl(row, 2).xyz), b1.w + pad)) return;
  vec3 turret = mdl(row, 5).xyz;
  vec3 barrel = mdl(row, 6).xyz;
  int n = int(head.x + 0.5);
  for (int i = 0; i < n; i++) {
    int base = MODEL_HEADER + i * PART_TEXELS;
    vec4 p0 = mdl(row, base);
    if (p0.w < px * 0.35) continue;
    vec4 p4 = mdl(row, base + 4);
    int code = int(p4.x + 0.5);
    int anm = (code >> 10) & 15;
    // Its animation moves the ray the other way.
    vec3 mo = ro;
    vec3 md = rd;
    if (anm == ANIM_ACTION) mo.x += p4.z * anim.x;
    else if (anm == ANIM_MAG && anim2.x > 0.5 && anim2.x < 2.5) continue;
    else if (anm == ANIM_TURRET || anm == ANIM_BARREL) {
      mo = mUnturnZ(mo, turret, anim2.y);
      md = mUnturnZ(md, vec3(0.0), anim2.y);
      if (anm == ANIM_BARREL) {
        mo = mUnpitch(mo, barrel, anim2.z);
        md = mUnpitch(md, vec3(0.0), anim2.z);
      }
    }
    if (mMisses(mo, md, ird, p0.xyz, p0.w + pad)) continue;
    int shape = code & 15;
    if (shape == SHAPE_CUSTOM) {
      customPart(s, int(p4.w + 0.5), o, yaw, pitch, head.y, anim, px);
      continue;
    }
    vec4 p1 = mdl(row, base + 1);
    vec4 p2 = mdl(row, base + 2);
    int flags = code >> 18;
    vec3 pr = mo - p0.xyz;
    vec3 pd = md;
    mat3 Q = mat3(1.0);
    if ((flags & FLAG_TURNED) != 0) {
      Q = mQuat(mdl(row, base + 3));
      pr = pr * Q;
      pd = pd * Q;
    }
    if (anm == ANIM_SPIN && shape != SHAPE_CLUSTER) {
      float c = cos(anim.z);
      float sn = sin(anim.z);
      pr.yz = vec2(c * pr.y + sn * pr.z, -sn * pr.y + c * pr.z);
      pd.yz = vec2(c * pd.y + sn * pd.z, -sn * pd.y + c * pd.z);
    }
    int mtl = (code >> 4) & 63;
    int detail = (code >> 14) & 15;
    int count = shape == SHAPE_CLUSTER ? int(p4.y + 0.5) : 1;
    for (int k = 0; k < count; k++) {
      vec3 cr0 = pr;
      int sub = shape;
      if (shape == SHAPE_CLUSTER) {
        // Tube k of the cluster, turned round its axis by the spin.
        float a = anim.z + 6.2832 * float(k) / float(count);
        cr0 -= vec3(0.0, cos(a), sin(a)) * p2.w;
        sub = SHAPE_TUBE;
      }
      MHit h = mShape(sub, flags, cr0, pd, p1, p2, px);
      edge(h.d);
      if (h.a <= 0.002) continue;
      vec3 nq = h.n;
      vec3 nm = Q * nq;
      vec3 nw = normalize(F * nm.x + R * nm.y + U * nm.z);
      MLook l = mMaterial(mtl, h, nw, anm, anim, px);
      if (detail != DETAIL_NONE) {
        mDetail(l, nq, h, detail, p4.y, sub, p1.x, max(p1.y, p1.z), p2.w, px);
        nm = Q * normalize(nq);
        nw = normalize(F * nm.x + R * nm.y + U * nm.z);
      }
      lay(s, h.a, h.t, nw, l.alb, l.emi, l.spec, l.gloss);
    }
  }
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
