/**
 * Frost on the ground (the freeze grenade: render/frost.ts draws it, client/systems/area-frost.ts sends it): feathery
 * ice spreading out over the floor from where the grenade burst and up the foot of the walls round it, sparkling, then
 * melting back to wet ground. Its own small program (built on first use), drawn after the scene and before the bodies
 * (they stand on it), depth-tested and blended over the ground.
 *
 *  - FROST_VS: a floor grid corner (the grid fixed to the world, FROST_CELL m, at the ground's height) or a wall face's
 *    corner (a quad standing a centimetre off the face of a solid beside the frost, from the floor up), lit where it is
 *    — the sun where its shadow does not fall, the sky and the ground's bounce, and every lamp and flashlight (the
 *    smoke's slLight: falloff, cone, wall shadow) — and how seen it is (the fog of war).
 *  - FROST_FS: the frost there — growing out from the heart over its first `creep` s, its front ragged and feathery;
 *    feathers of rime (a spine and barbs leaning back to it, each its own way, at two sizes) over a thin white rime,
 *    a glassy sheet at the heart; climbing a wall from its foot; glinting where the light catches its crystals; only
 *    where it floods (never past a wall). Melting (`left` < 1) the thin parts go first, back to the spines, and what
 *    was frost lies wet and dark a while (`wet`), drying from its rim.
 *
 * Per frost (uniforms): uFrostA its heart x, y, how far it spreads (m), its age (s) · uFrostB the grid's corner x, y,
 * the ground (m), its seed · uFrostC the rime's colour (albedo), how much of it is left (0..1) · uFrostD its creep (s),
 * how high it climbs (m), its sparkle, how wet the ground is (0..1) · uFrostE what is drawn (0 the floor, 1 faces), how
 * much it keeps to its rim (0 all over .. 1 its outer third only: the rime round a sheet of ice) ·
 * uFrostFloodA / uFrostFloodB its flood (glsl/smoke-flood.ts's: window x0, y0, w, h; 16 rows of tile bits).
 */
import { FLOOD_EDGE } from "../../client/smoke-flood";
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHTING } from "./lighting";

/** The floor grid's cells a side and their size (m): its square fixed to the world. */
export const FROST_GRID = 28;
export const FROST_CELL = 0.45;

const f = (v: number): string => v.toFixed(4);

export const FROST_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
layout(location = 0) in vec2 aGrid;
layout(location = 1) in vec4 aFace;
uniform vec4 uFrostB;
uniform vec4 uFrostE;
out vec3 vWorld;
out vec3 vLight;
out vec2 vSeen;
flat out vec2 vNormal;
void main() {
  bool face = uFrostE.x > 0.5;
  vec3 w;
  vec3 n = vec3(0.0, 0.0, 1.0);
  if (face) {
    // A face's corner: x, y, z and its side (0 -x, 1 +x, 2 -y, 3 +y: the way the face looks out).
    w = aFace.xyz;
    int side = int(aFace.w + 0.5);
    n = vec3(side == 0 ? -1.0 : side == 1 ? 1.0 : 0.0, side == 2 ? -1.0 : side == 3 ? 1.0 : 0.0, 0.0);
  } else {
    w = vec3(uFrostB.xy + aGrid * ${f(FROST_GRID * FROST_CELL)}, uFrostB.z + 0.006);
  }
  vWorld = w;
  vNormal = n.xy;
  // Lit a little off its surface (a corner inside a solid would be black).
  vec3 lw = w + n * 0.06 + vec3(0.0, 0.0, 0.02);
  vec3 sun = uSunCol.rgb * sunShadow(lw, n) * max(dot(n, uSunDir.xyz), 0.0);
  vec3 lamps = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(lw.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    lamps += slLight(i, lw);
  }
  vLight = sun + ambientLight(lw, n) * wallAO(lw) + glowKnee(lamps);
  // The fog of war as the floor's (a face's from the tile it looks onto).
  vSeen = uEye.w > 0.0 ? vec2(mix(1.0, face ? visibilityAt(lw.xy, w.z) : seenAtZ(w.xy, w.z), uEye.w), mix(1.0, focusAt(w.xy), uEye.w)) : vec2(1.0);
  gl_Position = projectWorld(w.xy, w.z);
}
`;

export const FROST_FS = /* glsl */ `${HEADER}
${NOISE}
in vec3 vWorld;
in vec3 vLight;
in vec2 vSeen;
flat in vec2 vNormal;
uniform vec4 uFrostA;
uniform vec4 uFrostB;
uniform vec4 uFrostC;
uniform vec4 uFrostD;
uniform vec4 uFrostE;
uniform vec4 uFrostFloodA;
uniform vec4 uFrostFloodB[4];
out vec4 outColor;

/** The frost fills tile t (glsl/gas.ts gasTile, for this frost's flood). */
float frostTile(ivec2 t) {
  vec4 W = uFrostFloodA;
  if (W.z < 0.5) return 1.0;
  ivec2 l = t - ivec2(floor(W.xy + 0.5));
  if (l.x < 0 || l.y < 0 || l.x >= int(W.z + 0.5) || l.y >= int(W.w + 0.5)) return 0.0;
  uint row = uint(uFrostFloodB[l.y >> 2][l.y & 3] + 0.5);
  return float((row >> uint(l.x)) & 1u);
}

/** How much of the frost is at floor point p: its tiles read between their centres, none at a wall's face. */
float frostFlood(vec2 p) {
  vec2 q = p - 0.5;
  ivec2 t = ivec2(floor(q));
  vec2 fr = q - vec2(t);
  float a = mix(frostTile(t), frostTile(t + ivec2(1, 0)), fr.x);
  float b = mix(frostTile(t + ivec2(0, 1)), frostTile(t + ivec2(1, 1)), fr.x);
  return smoothstep(${f(FLOOD_EDGE.from)}, ${f(FLOOD_EDGE.to)}, mix(a, b, fr.y));
}

/**
 * A feather of rime round the nearest seed of a jittered lattice of cells \`s\` m (q: p in cells): a spine growing
 * along \`dir\` turned its own way, barbs leaning back toward its root, shorter toward its tip. 0..1.
 */
float feather(vec2 q, vec2 dir, float k) {
  vec2 n = floor(q);
  vec2 fq = q - n;
  float best = 8.0;
  vec2 d = vec2(0.0);
  float id = 0.0;
  for (int j = -1; j <= 1 + LOOP_ZERO; j++) {
    for (int i = -1; i <= 1 + LOOP_ZERO; i++) {
      ivec2 c = ivec2(n) + ivec2(i, j);
      uvec4 h = hashI2v(ivec4(c.x, c.x + 31, 0, 0), ivec4(c.y, c.y + 17, 0, 0));
      vec2 o = vec2(float(h.x & 0xffffu), float(h.x >> 16u)) * (1.0 / 65535.0) * 0.8 + 0.1;
      vec2 r = fq - vec2(float(i), float(j)) - o;
      float dd = dot(r, r);
      if (dd < best) { best = dd; d = r; id = float(h.y) * (1.0 / 4294967296.0); }
    }
  }
  vec2 t = rot2((id - 0.5) * 1.3 + k) * dir;
  float u = dot(d, t);
  float v = dot(d, vec2(-t.y, t.x));
  float len = 0.6 + 0.5 * fract(id * 7.31);
  float s = u / len;
  float body = smoothstep(-0.2, 0.05, s) * (1.0 - smoothstep(0.8, 1.05, s));
  float aw = fwidth(v);
  float spine = 1.0 - smoothstep(0.03, 0.03 + max(aw, 0.02), abs(v));
  float bu = (u - abs(v) * 0.62) * (7.0 + 5.0 * fract(id * 3.7));
  float dl = abs(fract(bu + 0.5) - 0.5);
  float barb = 1.0 - smoothstep(0.1, 0.1 + max(fwidth(bu), 0.06), dl);
  float reach = 0.48 * (1.0 - smoothstep(0.0, 1.0, s)) + 0.06;
  barb *= 1.0 - smoothstep(reach * 0.6, reach, abs(v));
  return max(spine, barb * 0.7) * body;
}

void main() {
  bool face = uFrostE.x > 0.5;
  vec2 c = uFrostA.xy;
  vec2 p = vWorld.xy;
  float R = max(uFrostA.z, 0.1);
  float age = uFrostA.w;
  float seed = uFrostB.w;
  float r = length(p - c);
  if (r > R * 1.25) discard;
  vec2 out0 = r > 1e-4 ? (p - c) / r : vec2(1.0, 0.0);
  // How far it has spread: fast from the burst, slowing; the front ragged with fingers of frost.
  float grown = 1.0 - exp(-2.6 * age / max(uFrostD.x, 0.05));
  float front = R * grown;
  float rag = gnoise(p * 1.3 + seed * 11.0) * 0.55 + gnoise(p * 3.7 - seed * 5.0) * 0.22;
  // Its pattern: big feathers growing outward (up a wall: upward), small ones over them, in their own lattices.
  vec2 dir = face ? vec2(0.0, 1.0) : out0;
  vec2 pp = face ? vec2(dot(p, vec2(-vNormal.y, vNormal.x)), vWorld.z - uFrostB.z) : p;
  float big = feather(pp / 0.75 + seed * 7.0, dir, 0.0);
  float small = feather(pp / 0.3 + seed * 13.0, dir, 1.7);
  float pat = max(big, small * 0.8);
  float cover = 1.0 - smoothstep(front - 0.35, front + 0.25, r + rag);
  // Where it floods (the floor's tiles; a face stands only beside them).
  float fl = face ? 1.0 : frostFlood(p);
  // Fingers of frost reaching past the front.
  float fingers = pat * (1.0 - smoothstep(front, front + 0.9, r + rag * 0.5)) * smoothstep(0.0, 0.3, grown);
  float ice = max(cover * (0.3 + 0.7 * pat), fingers);
  if (face) {
    // Up a wall from its foot: as high as it has climbed there (less far from the heart), its top ragged with feathers.
    float h = vWorld.z - uFrostB.z;
    float climb = uFrostD.y * cover * (0.55 + 0.45 * (1.0 - r / R));
    ice = max(cover * (0.4 + 0.6 * pat), 0.0) * (1.0 - smoothstep(climb * 0.6, climb + 0.08 * pat, h + rag * 0.08));
  } else {
    // A glassy sheet at its heart; all of it only where it floods (never past a wall).
    ice = max(ice, (1.0 - smoothstep(0.4, 1.3, r + rag * 0.4)) * cover * 0.95) * fl;
    // Kept to its rim (a sheet of ice lies at its heart: the scene's own): its feathers round its outer third only.
    ice *= mix(1.0, smoothstep(R * 0.5, R * 0.86, r + rag * 0.5), uFrostE.y);
  }
  // Melting: the thin parts go first, back to the spines; then it lies wet where it was, drying from its rim.
  float left = clamp(uFrostC.w, 0.0, 1.0);
  float shows = smoothstep(1.0 - left, 1.0 - left + 0.22, ice * 0.9 + 0.08);
  float a = min(1.0, ice * shows * 1.05);
  float wasIce = max(cover, fingers) * (face ? 0.6 : fl);
  float wet = uFrostD.w * wasIce * smoothstep(0.0, 0.25, uFrostD.w + rag * 0.3) * (1.0 - a);
  if (a + wet <= 0.003) discard;
  // Rime: white-blue, its feathers brightest, the thin rime between them cooler; lit whiter than what lights it (frost
  // scatters every colour alike); glints where a crystal faces the light.
  vec3 light = mix(vLight, vec3(dot(vLight, vec3(0.3, 0.55, 0.15))), 0.35);
  vec3 rime = uFrostC.rgb * mix(vec3(0.72, 0.84, 1.08), vec3(1.12), pat);
  vec3 col = rime * light;
  ivec2 g = ivec2(floor(pp * 26.0));
  float hg = hash1(g + ivec2(int(seed * 977.0), 0));
  float tw = pow(max(0.0, sin(TIME * (2.0 + 5.0 * hg) + hg * 61.0)), 12.0);
  float glint = step(0.93, hg) * tw * uFrostD.z * (0.25 + 0.75 * pat);
  col += light * glint * 5.0;
  // Wet ground: a dark film with a faint sheen of the light.
  vec3 film = light * 0.05;
  vec3 premul = col * a + film * wet;
  float alpha = a + wet * 0.5 * (1.0 - a);
  // The fog of war: darker, greyer and cooler where the eye cannot see (lighting-fog.ts fogColor).
  float luma = dot(premul, vec3(0.299, 0.587, 0.114));
  vec3 unseen = mix(premul, vec3(luma), uFog.y) * (1.0 - uFog.x) * mix(vec3(1.0), vec3(0.74, 0.86, 1.2), uFog.z);
  premul = mix(unseen, premul, vSeen.x) * vSeen.y;
  outColor = vec4(premul, alpha);
}
`;
