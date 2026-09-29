/**
 * The model atlas's primitives (P7b), in a part's own frame: the camera ray
 * there is pr + pd·t, where t is the ray's height in the drawing space (the
 * soldiers' body space for items: SOLDIER_PRELUDE's rayAt), so a hit's t is
 * the height `lay()` layers it at.
 *
 * Flat parts are met where the ray crosses the part's own plane and shaded
 * as a height field over it: a tube bulges by its radius (it looks round and
 * layers over what it covers), a box's edges round off over its bevel, a ball
 * domes — today's technique for guns, and cheap. Solid parts are met in 3D:
 * a (tapered) box by its six planes, a (conical) tube by its quadric and its
 * caps, a ball exactly, a disc as a tube standing on its end — so they can be
 * seen from any side (a gun lying on its side, a hull's flank).
 *
 * Every primitive returns an MHit with the silhouette's signed distance
 * (anti-aliased coverage, the play-zoom edge) and the distance to the face's
 * nearest edge (wear).
 */
export const MODEL_SHAPES = /* glsl */ `
/**
 * A part met by the ray: coverage, the surface's height (the ray's t), its normal and the point (part frame), how
 * far the point is from its face's nearest edge (m), the silhouette's signed distance (m), and the face (box: its
 * plane 0..5; tube: 0 the side, ±1 a cap).
 */
struct MHit { float a; float t; vec3 n; vec3 q; float edge; float d; int face; };

MHit mMiss() {
  MHit h;
  h.a = 0.0;
  h.t = 0.0;
  h.n = vec3(0.0, 0.0, 1.0);
  h.q = vec3(0.0);
  h.edge = 1.0;
  h.d = 1e3;
  h.face = 0;
  return h;
}

/** Where the ray crosses the part's plane z = zp; false when the plane is seen (nearly) edge on. */
bool mPlane(vec3 pr, vec3 pd, float zp, out float t, out vec3 q) {
  t = 0.0;
  q = vec3(0.0);
  if (abs(pd.z) < 0.05) return false;
  t = (zp - pr.z) / pd.z;
  q = pr + pd * t;
  return true;
}

/** Along a part from −len (0) to +len (1). */
float mAlong(float x, float len) { return clamp((x + len) / max(2.0 * len, 1e-5), 0.0, 1.0); }

/** A flat box: a (tapered, rounded) rectangle laid at its plane, its edge rounding off over the bevel. */
MHit mBoxFlat(vec3 pr, vec3 pd, vec4 p1, float bevel, bool curve, float px) {
  MHit h = mMiss();
  float t;
  vec3 q;
  if (!mPlane(pr, pd, 0.0, t, q)) return h;
  float u = mAlong(q.x, p1.x);
  float w = mix(p1.y, p1.z, curve ? u * u : u);
  float r = min(p1.w, w);
  vec2 dq = abs(q.xy) - vec2(p1.x, w) + r;
  h.d = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - r;
  h.a = cover(h.d, px);
  vec2 g = dq.x > dq.y ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y));
  if (dq.x > 0.0 && dq.y > 0.0) g = normalize(dq) * sign(q.xy);
  float k = 1.0 - clamp(-h.d / max(bevel, 1e-4), 0.0, 1.0);
  h.n = normalize(vec3(g * k * 1.6, 1.0));
  h.t = t;
  h.q = q;
  h.edge = -h.d;
  return h;
}

/** A flat tube: a (tapered) bar in its axis plane, bulging up by its radius: round-looking, layered at its surface. */
MHit mTubeFlat(vec3 pr, vec3 pd, vec4 p1, bool roundCaps, float px) {
  MHit h = mMiss();
  float t;
  vec3 q;
  if (!mPlane(pr, pd, 0.0, t, q)) return h;
  float len = p1.x;
  float r = mix(p1.y, p1.z, mAlong(q.x, len));
  float over = abs(q.x) - len;
  h.d = roundCaps ? length(vec2(max(over, 0.0), q.y)) - r : max(abs(q.y) - r, over);
  h.a = cover(h.d, px);
  vec2 l = vec2(roundCaps ? max(over, 0.0) * sign(q.x) : 0.0, q.y);
  float z = sqrt(max(r * r - dot(l, l), 0.0));
  // A flat cap's rim rounds off over the last part of a radius (a barrel's crown).
  float rim = max(r * 0.5, px);
  float ends = roundCaps ? 0.0 : clamp((over + rim) / rim, 0.0, 1.0) * sign(q.x) * 0.8;
  h.n = normalize(vec3(l.x / max(r, 1e-5) + ends, l.y / max(r, 1e-5), z / max(r, 1e-5) + 0.12));
  h.t = t + z / pd.z;
  h.q = vec3(q.xy, z);
  h.edge = min(-over, r - abs(q.y));
  return h;
}

/** A flat ball: an elliptic dome over its plane. */
MHit mBallFlat(vec3 pr, vec3 pd, vec4 p1, float px) {
  MHit h = mMiss();
  float t;
  vec3 q;
  if (!mPlane(pr, pd, 0.0, t, q)) return h;
  vec2 R = vec2(p1.x, p1.y);
  float H = min(R.x, R.y);
  h.d = sdEllipse(q.xy, R);
  h.a = cover(h.d, px);
  float s = dot(q.xy / R, q.xy / R);
  float k = sqrt(max(1.0 - s, 0.03));
  h.n = normalize(vec3(H * q.x / (R.x * R.x * k), H * q.y / (R.y * R.y * k), 1.0));
  float z = H * sqrt(max(1.0 - s, 0.0));
  h.t = t + z / pd.z;
  h.q = vec3(q.xy, z);
  h.edge = -h.d;
  return h;
}

/** A flat disc: a circle laid at its top (z = h0), its edge rounding off over the bevel (a lens, a dial). */
MHit mDiscFlat(vec3 pr, vec3 pd, vec4 p1, float top, float bevel, float px) {
  MHit h = mMiss();
  float t;
  vec3 q;
  if (!mPlane(pr, pd, top, t, q)) return h;
  float rho = length(q.xy);
  h.d = rho - p1.y;
  h.a = cover(h.d, px);
  float k = 1.0 - clamp(-h.d / max(bevel, 1e-4), 0.0, 1.0);
  h.n = normalize(vec3(q.xy / max(rho, 1e-5) * k * 1.6, 1.0));
  h.t = t;
  h.q = q;
  h.edge = -h.d;
  return h;
}

/** A ring: a torus in its plane (radius len, tube w0), drawn as the height field of its tube. */
MHit mRing(vec3 pr, vec3 pd, vec4 p1, float px) {
  MHit h = mMiss();
  float t;
  vec3 q;
  if (!mPlane(pr, pd, 0.0, t, q)) return h;
  float rho = length(q.xy);
  float off = rho - p1.x;
  h.d = abs(off) - p1.y;
  h.a = cover(h.d, px);
  float z = sqrt(max(p1.y * p1.y - off * off, 0.0));
  h.n = normalize(vec3(q.xy / max(rho, 1e-5) * off, z + 0.1 * p1.y));
  h.t = t + z / pd.z;
  h.q = vec3(q.xy, z);
  h.edge = -h.d;
  return h;
}

/** Plane i of a tapered box, n·p ≤ c inside: the ±x ends, the ±y sides (w0 → w1), the ±z top and bottom (h0 → h1). */
vec4 mBoxPlane(int i, vec4 p1, vec4 p2) {
  float len = max(p1.x, 1e-5);
  if (i == 0) return vec4(1.0, 0.0, 0.0, len);
  if (i == 1) return vec4(-1.0, 0.0, 0.0, len);
  if (i < 4) return vec4(-(p1.z - p1.y) / (2.0 * len), i == 2 ? 1.0 : -1.0, 0.0, 0.5 * (p1.y + p1.z));
  return vec4(-(p2.y - p2.x) / (2.0 * len), 0.0, i == 4 ? 1.0 : -1.0, 0.5 * (p2.x + p2.y));
}

/**
 * A solid (tapered) box by its six planes: the ray is inside between its last entry and its first exit; the visible
 * face is the exit toward the camera. The silhouette's distance: from the edge of the planes that bound that span
 * (how far the ray must move sideways for it to close), and from the hit face's edges to faces turned away.
 */
MHit mBoxSolid(vec3 pr, vec3 pd, vec4 p1, vec4 p2, float px) {
  MHit h = mMiss();
  float lo = -1e9;
  float hi = 1e9;
  float outside = -1e9;
  vec3 gLo = vec3(0.0);
  vec3 gHi = vec3(0.0);
  vec3 nHi = vec3(0.0, 0.0, 1.0);
  int face = 4;
  for (int i = 0; i < 6 + LOOP_ZERO; i++) {
    vec4 pl = mBoxPlane(i, p1, p2);
    float fo = dot(pl.xyz, pr) - pl.w;
    float fd = dot(pl.xyz, pd);
    if (abs(fd) < 1e-7) {
      outside = max(outside, fo / length(pl.xyz));
      continue;
    }
    float tc = -fo / fd;
    if (fd > 0.0) {
      if (tc < hi) {
        hi = tc;
        gHi = pl.xyz / fd;
        nHi = pl.xyz;
        face = i;
      }
    } else if (tc > lo) {
      lo = tc;
      gLo = pl.xyz / fd;
    }
  }
  if (outside > 0.0) {
    h.d = outside;
    return h;
  }
  vec3 g = gLo - gHi;
  vec3 dh = normalize(pd);
  vec3 gp = g - dh * dot(g, dh);
  h.d = -(hi - lo) / max(length(gp), 1e-6);
  if (h.d > px) return h;
  h.t = hi;
  h.q = pr + pd * hi;
  h.face = face;
  // The face's edges: round the ones the light catches over the bevel, measure the wear, and find the silhouette.
  vec3 lean = vec3(0.0);
  float edge = 1e3;
  float sil = 1e3;
  float bevel = max(p2.z, 1e-4);
  for (int i = 0; i < 6 + LOOP_ZERO; i++) {
    if (i == face) continue;
    vec4 pl = mBoxPlane(i, p1, p2);
    float ln = length(pl.xyz);
    float dist = (pl.w - dot(pl.xyz, h.q)) / ln;
    edge = min(edge, dist);
    if (dot(pl.xyz, pd) < 0.0) sil = min(sil, dist);
    float k = 1.0 - clamp(dist / bevel, 0.0, 1.0);
    lean += pl.xyz / ln * k * k;
  }
  // Inside, the nearer of the two silhouettes; outside (the anti-aliased fringe) the span's own measure.
  if (hi >= lo) h.d = max(h.d, -sil);
  h.a = cover(h.d, px);
  h.n = normalize(normalize(nHi) + lean * 0.9);
  h.edge = max(edge, 0.0);
  return h;
}

/**
 * A solid (conical) tube along x, radius r0 at −len to r1 at +len, flat caps: its silhouette from the ray's
 * closest approach to the axis, its surface from the cone's quadric clipped by the caps.
 */
MHit mTubeSolid(vec3 pr, vec3 pd, float len, float r0, float r1, float bevel, float px) {
  MHit h = mMiss();
  float k = (r1 - r0) / max(2.0 * len, 1e-5);
  float dd = dot(pd.yz, pd.yz);
  // The silhouette: across the axis, from the ray's closest approach to it; along it (a disc seen from above, a
  // barrel pointing at the camera), from where the ray crosses the caps' planes and half way between them.
  bool along = abs(pd.x) > 0.7 * length(pd);
  float tc = 0.0;
  if (along) {
    vec2 a = pr.yz + pd.yz * ((-len - pr.x) / pd.x);
    vec2 b = pr.yz + pd.yz * ((len - pr.x) / pd.x);
    h.d = min(min(length(a) - r0, length(b) - r1), length(0.5 * (a + b)) - 0.5 * (r0 + r1));
    tc = -pr.x / pd.x;
  } else {
    tc = -dot(pr.yz, pd.yz) / dd;
    float xc = pr.x + pd.x * tc;
    h.d = max(length(pr.yz + pd.yz * tc) - (r0 + k * (clamp(xc, -len, len) + len)), abs(xc) - len);
  }
  h.a = cover(h.d, px);
  if (h.a <= 0.0) return h;
  float m0 = r0 + k * (pr.x + len);
  float m1 = k * pd.x;
  float A = dd - m1 * m1;
  float B = 2.0 * (dot(pr.yz, pd.yz) - m0 * m1);
  float C = dot(pr.yz, pr.yz) - m0 * m0;
  float disc = B * B - 4.0 * A * C;
  float lo = -1e9;
  float hi = -1e9;
  if (A > 1e-10) {
    if (disc >= 0.0) {
      float sq = sqrt(disc);
      lo = (-B - sq) / (2.0 * A);
      hi = (-B + sq) / (2.0 * A);
    }
  } else if (h.d <= 0.0) {
    // The ray runs (nearly) along the axis, inside it: the caps bound it.
    hi = 1e9;
  }
  float cap = 0.0;
  if (abs(pd.x) > 1e-7) {
    float t1 = (-len - pr.x) / pd.x;
    float t2 = (len - pr.x) / pd.x;
    lo = max(lo, min(t1, t2));
    if (max(t1, t2) < hi) {
      hi = max(t1, t2);
      cap = sign(pd.x);
    }
  }
  if (hi < lo) {
    // The anti-aliased fringe: the closest approach stands in for the surface.
    h.t = tc;
    h.q = pr + pd * tc;
    h.n = normalize(vec3(0.0, h.q.yz) + vec3(0.0, 0.0, 1e-4));
    h.edge = 0.0;
    return h;
  }
  h.t = hi;
  h.q = pr + pd * hi;
  float r = r0 + k * (clamp(h.q.x, -len, len) + len);
  float rho = length(h.q.yz);
  vec3 radial = vec3(0.0, h.q.yz / max(rho, 1e-6));
  float b = max(bevel, 1e-4);
  if (cap != 0.0) {
    h.face = int(cap);
    h.edge = r - rho;
    float lean = 1.0 - clamp(h.edge / b, 0.0, 1.0);
    h.n = normalize(vec3(cap, 0.0, 0.0) + radial * lean * lean * 0.9);
  } else {
    h.edge = len - abs(h.q.x);
    float lean = 1.0 - clamp(h.edge / b, 0.0, 1.0);
    h.n = normalize(vec3(-r * k, h.q.yz) / max(r, 1e-6) + vec3(sign(h.q.x), 0.0, 0.0) * lean * lean * 0.9);
  }
  return h;
}

/** A solid disc: a tube standing on its end (radius w0, half height h0). */
MHit mDiscSolid(vec3 pr, vec3 pd, vec4 p1, float h0, float bevel, float px) {
  MHit h = mTubeSolid(pr.zyx, pd.zyx, h0, p1.y, p1.y, bevel, px);
  h.n = h.n.zyx;
  h.q = h.q.zyx;
  return h;
}

/** A solid ellipsoid with radii R, met exactly. */
MHit mBallSolid(vec3 pr, vec3 pd, vec3 R, float px) {
  MHit h = mMiss();
  vec3 o = pr / R;
  vec3 d = pd / R;
  float a = dot(d, d);
  float b = dot(o, d);
  float c = dot(o, o) - 1.0;
  float t0 = -b / a;
  vec3 v = o + d * t0;
  float dist = length(v);
  float unit = dist > 1e-5 ? length(v * R) / dist : min(R.x, min(R.y, R.z));
  h.d = (dist - 1.0) * unit;
  h.a = cover(h.d, px);
  if (h.a <= 0.0) return h;
  float disc = b * b - a * c;
  h.t = disc > 0.0 ? (-b + sqrt(disc)) / a : t0;
  vec3 p = o + d * h.t;
  h.n = normalize(p / R);
  h.q = p * R;
  h.edge = 1.0;
  return h;
}
`;
