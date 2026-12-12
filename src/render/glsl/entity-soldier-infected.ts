/** Nightfall and Deadwatch. The shoulders and head use the middle pass which has
 * room for the additional geometric detail. Everything remains in body space. */
export const INFECTED_PARTS = /* glsl */ `
#if SEG(0) || SEG(3)
const vec3 SORE = vec3(0.19, 0.024, 0.019);
const vec3 IVORY = vec3(0.73, 0.62, 0.4);

// Branching capillaries and patches of bruised skin. All coordinates move with
// the joint. The grain and narrowest veins disappear at normal play scale.
vec3 mottled(vec3 base, vec2 uv) {
  vec2 p = uv * 32.0 + uP[1].z * 17.0;
  float spot = vnoise(p) * 0.93 + 0.035 + 0.055 * sin(p.x * 17.0 + p.y * 11.0) * cos(p.y * 15.0);
  float near = 1.0 - smoothstep(0.003, 0.014, bodyPx());
  float veins = sin(3.0 * p.y + 2.4 * sin(p.x + p.y) + 4.0 * spot) + 0.62 * cos(p.x * 2.3);
  float thread = 1.0 - smoothstep(0.018, 0.16, abs(veins));
  vec3 skin = mix(base, SORE * 0.58, smoothstep(0.58, 0.75, spot));
  return skin * (0.63 + 0.58 * spot + near * ((hashF(p * 15.0) - 0.5) * 0.42 - thread * 0.49));
}
#endif

#if SEG(0)
vec3 infectedLimb(inout Hit h, vec3 axis, vec3 across, float seed, bool arm, bool lower) {
  float along = h.s * length(axis);
  float u = dot(h.q, across);
  float tendon = sin(143.0 * u + 2.1 * sin(19.0 * along));
  float torn = 0.56 + 0.12 * sin(u * 120.0 + seed) + 0.074 * cos(u * 275.0);
  bool sleeve = arm && !lower && TORSO_STYLE != TORSO_RIBS;
  float rag = arm ? (sleeve ? 1.0 - smoothstep(torn, torn + 0.025, h.s) : 0.0) : 1.0;
  if (!arm) rag *= 1.0 - smoothstep(0.46, 0.49, along - 0.11 * torn);
  vec3 c = mix(FACE, arm ? CLOTH : PANTS, rag);
  h.n = normalize(h.n + across * tendon * 0.31);
  return mottled(c, vec2(u, along)) * (0.94 + 0.21 * tendon);
}

vec3 infectedTorso(inout Hit h, vec3 F, vec3 R, vec3 U) {
  vec3 q = h.q;
  vec2 p = vec2(q.y, 0.74 * q.x + 0.64 * q.z);
  float middle = abs(q.y);
  float phase = p.y * 24.0 + 2.7 * middle - 2.3 * q.y * q.y;
  float arc = sin(phase);
  float column = 1.0 - smoothstep(0.052, 0.135, middle);
  float ridge = max(0.0, arc);
  float tears = sin(q.y * 27.0 + q.x * 7.0) + 0.4 * sin(q.y * 61.0);
  float bare = TORSO_STYLE == TORSO_RIBS ? 1.0 : smoothstep(0.5, 0.57, middle + 0.16 * tears);
  bool plated = ROT_STYLE == ROT_PLATED;
  if (plated) bare *= 0.16;
  vec3 skin = mix(FACE, CLOTH, 0.35);
  vec3 c = mix(CLOTH * (0.78 + 0.22 * tears), skin * (0.57 + 0.53 * ridge), bare);
  c = mix(c, SORE, bare * smoothstep(0.39, 0.84, -arc) * 0.64);
  c = mix(c, IVORY, bare * (0.29 * ridge + 0.45 * column));
  if (plated) c *= 0.85 + 0.34 * step(0.55, fract(p.y * 5.0));
  h.n = normalize(h.n + (F * 0.79 + U * 0.4) * cos(phase) * 0.45 * bare + R * column * q.y * 6.0);
  return mottled(c, p * TORSO_R.y) * (0.56 + 0.44 * smoothstep(0.11, 0.61, length(p)));
}

// Splayed palms. Individual distal fingers have smaller pads and a dark nail.
void infectedHands(inout Surf s, vec3 l, vec3 r, vec3 el, vec3 er, vec3 up, vec3 right, float px, float fallen) {
  for (int i = 0; i < 10 + LOOP_ZERO; ++i) {
    bool left = i < 5;
    int j = i % 5;
    vec3 hand = left ? l : r;
    vec3 x = normalize(hand - (left ? el : er) + right * 1e-5);
    vec3 y = normalize(cross(up, x) + right * 1e-4);
    vec3 z = cross(x, y);
    float k = clamp(THIN, 0.8, 1.18);
    float f = float(j) - 2.5;
    vec3 off = x * (0.061 - abs(f) * 0.007) + y * f * 0.021;
    vec3 size = j == 0 ? vec3(0.054, 0.044, 0.041) : vec3(0.035 - abs(f) * 0.005, 0.0105, 0.017);
    Hit g = ellipsoid(hand + (j == 0 ? vec3(0.0) : off * k), x, y, z, size * k, px);
    float nail = j == 0 ? 0.0 : smoothstep(0.35, 0.5, g.q.x);
    vec3 c = mix(FACE * (0.68 + 0.27 * cos(11.0 * g.q.y)), SORE * 0.58, nail);
    layHit(s, g, c * bodyAO(g.z, fallen), vec3(0.0), 0.12, 24.0);
  }
}
#endif

#if SEG(3)
// The first pair follows the shoulder joints. Bone spurs and fluid sacs rise
// from the back in an uneven fan around the spine, with the largest at the nape.
void infectedShoulders(inout Surf s, vec3 chest, vec3 l, vec3 r, mat3 frame, float px, float fallen) {
  bool sacs = ROT_STYLE == ROT_COLONY;
  bool crest = ROT_STYLE == ROT_CREST;
  bool spurs = ROT_STYLE == ROT_SPINES;
  bool plated = ROT_STYLE == ROT_PLATED;
  int count = sacs || crest ? 13 : spurs ? 9 : 4;
  for (int i = 0; i < count + LOOP_ZERO; ++i) {
    float side = (i & 1) == 0 ? -1.0 : 1.0;
    float t = float(i - 2) / float(count - 2);
    float phase = t * TAU + 0.16;
    float k = clamp(THIN, 0.73, 1.49);
    vec3 size = vec3(0.091, 0.079, 0.099) * k;
    vec3 centre = (i == 0 ? l : r) + frame[1] * side * (TORSO_R.y - 0.215) * 0.41;
    mat3 axes = frame;
    if (i >= 2) {
      float a = sin(phase);
      float b = cos(phase);
      vec3 at = vec3(-0.49 - 0.36 * b, 0.72 * a, 0.64 - 0.17 * b);
      float radius = 0.048 + 0.018 * sin(4.0 * phase + uP[1].z * 2.0);
      if (sacs) size = vec3(1.0, 0.95, 1.12) * radius * k;
      else if (spurs || crest) {
        vec3 axis = normalize(vec3(-0.79 - 0.6 * b, 1.12 * a, 0.78));
        vec3 crosswise = normalize(cross(vec3(0,0,1), axis));
        axes = frame * mat3(crosswise, cross(axis, crosswise), axis);
        size = vec3(0.027, crest ? 0.016 : 0.025, (crest ? 0.08 : 0.118) + radius * 0.49) * k;
      } else {
        at = vec3(-0.46, side * 0.57, 0.67);
        size = vec3(0.09, 0.043, 0.083) * k;
      }
      centre = chest + frame * (at * TORSO_R);
    }
    Hit h = ellipsoid(centre, axes[0], axes[1], axes[2], size, px);
    if (h.a < 0.002) continue;
    vec3 q = h.q;
    vec3 c;
    if (i >= 2 && (sacs || spurs || crest)) {
      float tip = sacs ? q.z + 0.14 * q.y : q.z;
      c = mix(SORE * 0.42, GEAR, smoothstep(-0.2, 0.65, tip));
      c *= 0.92 + 0.18 * cos(13.0 * q.x + 2.0 * q.z);
      if (sacs) c += vec3(0.29, 0.21, 0.077) * smoothstep(0.88, 0.98, tip);
    } else {
      float fibres = sin(12.0 * q.x + side * q.y * 3.0 + sin(9.0 * q.y));
      float tear = smoothstep(0.1, 0.2, q.x + 0.24 * fibres);
      c = mix(CLOTH, FACE, TORSO_STYLE == TORSO_RIBS ? 0.74 : tear);
      c *= 0.76 + 0.24 * fibres;
      if (plated) c = mix(CLOTH * (0.8 + 0.42 * step(0.4, fibres)), GEAR, 1.0 - smoothstep(0.04, 0.1, abs(q.x + 0.27)));
      h.n = normalize(h.n + frame[0] * fibres * 0.26);
    }
    c = mottled(c, q.xy * size.xy + float(i) * 0.11);
    layHit(s, h, c * bodyAO(h.z, fallen), vec3(0.0), sacs ? 0.38 : 0.09, 36.0);
  }
}

// The brow tilts up against the stoop. The face is foreshortened from above,
// with a projecting jaw, separate superciliary arches and recessed sockets.
void infectedHead(inout Surf s, vec3 head, vec3 f, vec3 r, vec3 up, float px, float fallen, float bob) {
  float k = clamp(0.82 + 0.21 * THIN, 0.92, 1.17) * (1.0 + bob);
  vec3 x = normalize(f * 0.89 + up * 0.456);
  vec3 z = cross(x, r);
  mat3 frame = mat3(x, r, z);
  bool covered = HEADGEAR != HEAD_SKULL;
  bool shell = ROT_STYLE == ROT_PLATED;
  if (s.a > 0.002) s.alb *= 0.49 + 0.51 * smoothstep(0.11, 0.227, length(rayAt(s.h) - head));
  float strain = sin(17.0 * THIN + uP[1].z * 11.0);
  // Scalp, jaw, nose, ears, cheekbones and hood. The eye sockets and teeth
  // are laid out on the local surface so they follow the body when it falls.
  for (int i = 0; i < (covered ? 8 : 7) + LOOP_ZERO; ++i) {
    float side = (i & 1) == 1 ? -1.0 : 1.0;
    vec3 at = vec3(-0.022, 0, 0.015);
    vec3 size = vec3(0.122, 0.102, 0.115);
    if (i == 1) {
      at = vec3(0.09 + strain * 0.006, strain * 0.006, 0.014);
      size = vec3(0.067, 0.069, 0.077);
    } else if (i == 2) {
      at = vec3(0.081, 0, 0.097);
      size = vec3(0.029, 0.015, 0.021);
    } else if (i == 3 || i == 4) {
      at = vec3(0.006, side * 0.096, 0.014);
      size = vec3(0.032, 0.018, 0.039);
    } else if (i == 5 || i == 6) {
      at = vec3(0.075, side * 0.058, 0.043);
      size = vec3(0.038, 0.026, 0.039);
    } else if (i == 7) {
      at = vec3(-0.052, 0.0, 0.007);
      size = vec3(0.123, 0.127, 0.137);
    }
    Hit h = ellipsoid(head + frame * at * k, x, r, z, size * k, px);
    if (h.a < 0.002) continue;
    vec3 q = h.q;
    vec3 p = at + size * q;
    vec2 uv = p.xy;
    float y = abs(p.y);
    vec3 c = mottled(FACE, uv);
    float spec = 0.11;
    if (i == 0) {
      float cut = p.y + 0.031 + 0.42 * p.x + 0.003 * sin(217.0 * p.x);
      float scar = (1.0 - smoothstep(0.001, 0.006, abs(cut))) * (1.0 - smoothstep(-0.025, 0.022, p.x));
      c = mix(c, SORE * 0.4, scar);
      float temple = smoothstep(0.051, 0.096, y);
      c *= 1.0 - 0.58 * temple;
      float brow = p.x - 0.034 + 0.25 * y;
      float ridge = exp(-abs(brow) * 112.0);
      c *= 1.0 + 0.39 * ridge;
      h.n = normalize(h.n + x * sign(brow) * ridge * 0.42);
      vec2 eye = vec2(p.x - 0.051 + 0.44 * (y - 0.038) + 0.053 * p.y * strain, y - 0.038);
      float d = length(eye * vec2(1.42, 1.0));
      c = mix(c, vec3(0.019, 0.009, 0.007), 1.0 - smoothstep(0.024, 0.039, d));
      float iris = cover(length(eye * vec2(1.39, 0.91)) - 0.0105 - strain * p.y * 0.036, px);
      c = mix(c, mix(vec3(0.94, 0.64, 0.17), vec3(0.62, 0.74, 0.66), step(0.35, strain)), iris);
      c *= 1.0 - 0.91 * cover(length(eye - vec2(0.002, 0.0)) - 0.0045, px);
      spec += iris * 0.56;
    } else if (i == 1) {
      float row = p.x + 1.4 * p.y * p.y + 0.09 * p.y * strain - 0.117 - strain * 0.005;
      float mouth = length(vec2(row * (2.24 + 0.53 * strain), p.y));
      float lip = 1.0 - smoothstep(0.052, 0.068, mouth);
      c = mix(c, SORE, lip);
      c = mix(c, vec3(0.018, 0.005, 0.003), 1.0 - smoothstep(0.046, 0.052, mouth));
      float index = 78.0 * p.y + step(0.0, row) * 0.45 + 0.11 * sin(203.0 * p.y);
      float tooth = abs(fract(index) - 0.5);
      float chip = hashF(vec2(floor(index), sign(row) + strain));
      float enamel = smoothstep(0.004, 0.010, abs(row) - 0.017 * chip * chip + 0.002 * cos(352.0 * p.y));
      c = mix(c, IVORY, enamel * (1.0 - smoothstep(0.29, 0.48, tooth)) * (1.0 - smoothstep(0.043, 0.05, mouth)));
    } else if (i == 2) {
      c *= 0.19 + 0.82 * smoothstep(0.004, 0.008, length(vec2(p.x - 0.095, y - 0.006)));
    } else if (i == 7) {
      float hem = p.x - 3.9 * y * y + 0.014 + 0.004 * sin(p.y * 155.0);
      h.a *= cover(hem, px);
      float fold = sin(p.y * (114.0 - 312.0 * p.x) + 1.7 * sin(p.x * 41.0 + p.y * 32.0));
      c = mix(CLOTH, c, 0.18) * (0.84 + 0.18 * fold + 0.12 * (hashF(uv * 322.0) - 0.5));
      c *= 1.0 - 0.7 * exp(-abs(hem + 0.009) * 285.0);
      if (shell) {
        float tape = 1.0 - smoothstep(0.006, 0.012, abs(y - 0.051));
        c = mix(c, GEAR, tape * step(-0.142, p.x));
        spec = 0.33;
      } else h.n = normalize(h.n + r * fold * 0.32);
    } else c *= 0.72 + 0.25 * q.z;
    layHit(s, h, c, vec3(0.0), spec, 28.0);
  }
}
#endif
`;
