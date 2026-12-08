/**
 * Grass that grows (render/grass.ts draws it; client/systems/grass.ts says where and what bends it): shin-high blades
 * standing out of the grass tiles, drawn after the scene and before the bodies, depth-tested (a wall in front hides
 * them) and blended over the ground, never writing depth.
 *
 *  - GRASS_LIGHT_FS: the light at the foot of the grass over the view (a small target, render/grass.ts), once a frame
 *    — the sky and the ground's bounce with the walls' occlusion, every lamp and flashlight (rgb), and how much of the
 *    sun reaches the ground there (a: its shadows: walls, roofs, palms, bodies) — so a blade is lit as the ground under
 *    it is, for a texel fetch rather than the lights' loop for each of its corners.
 *  - GRASS_VS: a blade's corner. Each tile in view is an instance, its blades spread over it in an even, jittered
 *    sequence (none in the ragged strip of bare soil where it meets other ground); each blade three triangles, tapered
 *    to its tip, bent along an arc. What bends it: its own lean; the wind (the weather's: a steady push, gusts running
 *    downwind over the field, a flutter); the field (glsl uniforms uGrassBend: where something pressed it over, flat,
 *    or burnt it — client/grass-field.ts); the blasts' rings racing over it (the frame's shocks). Lit there (the light
 *    target, its own facing to the sun, lit through from behind as a leaf is), darker toward its root; and how seen
 *    its root is (the fog of war, as the floor's).
 *  - GRASS_FS: the blade's edges smoothed over a pixel (a blade thinner than one is drawn one wide and fainter), the
 *    fog of war and the mist.
 */
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHTING } from "./lighting";

/** The triangles a blade is drawn with (three: two along its length, one to its tip). */
export const GRASS_BLADE_VERTICES = 9;

export const GRASS_LIGHT_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
in vec2 vUv;
/** The ground the target covers: its corner x, y and its size (m). */
uniform vec4 uGrassArea;
out vec4 outColor;
void main() {
  vec2 p = uGrassArea.xy + vUv * uGrassArea.zw;
  vec3 pos = vec3(p, 0.04);
  gPlayMask = playBoxMaskUv(projectWorld(p, 0.04).xy * 0.5 + 0.5);
  vec3 n = vec3(0.0, 0.0, 1.0);
  vec3 diff = ambientLight(pos, n) * wallAO(pos);
  vec3 spec = vec3(0.0);
  pointLights(pos, n, 8.0, diff, spec);
  outColor = vec4(diff, sunShadow(pos, n));
}
`;

export const GRASS_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
layout(location = 0) in vec4 aTile;
uniform sampler2D uGrassBend;
uniform sampler2D uGrassLight;
/** The field's cells a side (w, h), a metre, and the blades on a tile. */
uniform vec4 uGrassField;
/** The light target's corner x, y (m) and one over its size (1/m). */
uniform vec4 uGrassWin;
out vec3 vCol;
out vec3 vWorld;
out vec2 vSeen;
out float vSide;
out float vFrac;
out float vAlpha;

float rnd(inout uint s) {
  s = hashU(s + 0x9e3779b9u);
  return float(s) * (1.0 / 4294967296.0);
}

void main() {
  int b = gl_VertexID / ${GRASS_BLADE_VERTICES};
  int k = gl_VertexID - b * ${GRASS_BLADE_VERTICES};
  ivec2 tile = ivec2(floor(aTile.xy + 0.5));
  vCol = vec3(0.0);
  vWorld = vec3(0.0);
  vSeen = vec2(1.0);
  vSide = 0.0;
  vFrac = 1.0;
  vAlpha = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  // Its root: the tile's blades in an even sequence (R2) from a corner of its own, each its own dice.
  vec2 start = hash2(tile + ivec2(71, 13));
  vec2 f = fract(start + float(b) * vec2(0.7548776662, 0.5698402910));
  vec2 root = vec2(tile) + f;
  uint s = hashI2(tile) ^ (uint(b) * 2654435761u);
  float rH = rnd(s);
  float rW = rnd(s);
  float rTurn = rnd(s);
  float rLean = rnd(s);
  float rTone = rnd(s);
  float rBeat = rnd(s);
  float rStraw = rnd(s);
  // None in the strip of bare soil where the tile meets other ground (ragged as the ground's own: materials.ts).
  int mask = int(aTile.z + 0.5);
  float edge = 9.0;
  if ((mask & 1) == 0) edge = min(edge, f.x);
  if ((mask & 2) == 0) edge = min(edge, 1.0 - f.x);
  if ((mask & 4) == 0) edge = min(edge, f.y);
  if ((mask & 8) == 0) edge = min(edge, 1.0 - f.y);
  float jag = (vnoise(root * 3.5) - 0.5) * 0.4 + (vnoise(root * 14.0) - 0.5) * 0.12;
  float grow = smoothstep(0.1, 0.32, edge + jag * 0.5);
  // Up a soldier's shins (0.24 .. 0.46 m; its eye is at 1.6), taller in clumps, shorter where the turf is dry (the
  // ground's patches: materials-terrain.ts grassMat).
  float dry = smoothstep(0.48, 0.78, vnoise(root * 0.48 + 17.0));
  float clump = vnoise(root * 1.9 + 3.0);
  float pMask = playBoxMaskUv(projectWorld(root, 0.0).xy * 0.5 + 0.5);
  vec4 field = texture(uGrassBend, root * uGrassField.z / uGrassField.xy);
  vec2 pressed = (field.xy * 255.0 - 128.0) / 127.0 * pMask;
  float crush = field.z * pMask;
  float burn = field.w * pMask;
  float snow = uWeather2.z;
  float wet = uWeather2.x;
  float h = mix(0.24, 0.46, rH * rH) * mix(0.7, 1.25, clump) * mix(1.0, 0.78, dry) * grow;
  h *= (1.0 - 0.72 * burn) * (1.0 - 0.55 * snow) * (1.0 - 0.35 * crush);
  if (h < 0.012) return;

  // Its own lean: over its face, one way or the other.
  float phi = rTurn * TAU;
  vec2 across = vec2(cos(phi), sin(phi));
  vec2 face = vec2(-across.y, across.x) * (rLean < 0.5 ? -1.0 : 1.0);
  vec2 lean = face * mix(0.2, 0.6, fract(rLean * 2.0));
  // The wind: a steady push its way, gusts running downwind over the field, and a flutter (a breath of it when calm).
  vec2 wind = uEnv.xy;
  float ws = length(wind);
  vec2 wd = ws > 0.05 ? wind / ws : vec2(0.8, 0.6);
  float breeze = 0.07 + min(ws, 14.0) * 0.035 + uEnv.z * 0.12;
  float gust = vnoise((root - wd * TIME * (1.1 + ws * 0.3)) * 0.33);
  float flutter = sin(TIME * (4.0 + rBeat * 3.0 + ws * 0.35) + rBeat * 40.0 + dot(root, wd) * 1.8);
  vec2 sway = wd * breeze * (0.3 + 1.1 * gust * gust + 0.25 * flutter) + vec2(-wd.y, wd.x) * flutter * breeze * 0.22;
  // The blasts' rings: thrown outward as the front passes (clipped outside 16:9 play box).
  vec2 shock = vec2(0.0);
  int shocks = pMask > 0.001 ? min(SHOCK_COUNT, MAX_SHOCKS) : 0;
  for (int i = 0; i < shocks; i++) {
    if (uShockB[i].y > 0.5) continue;
    vec2 d = root - uShockA[i].xy;
    float dist = length(d);
    float w = max(uShockB[i].x, 0.5);
    float u = (dist - uShockA[i].z) / w;
    shock += d / max(dist, 1e-3) * exp(-u * u) * uShockA[i].w * 2.4 * pMask;
  }
  float pressedBy = length(pressed);
  vec2 D = lean * max(0.0, 1.0 - 1.2 * pressedBy) + sway * (1.0 - 0.75 * crush) * (1.0 - 0.6 * snow) + pressed * 1.7 + shock;
  float bendL = length(D);
  vec2 dir = bendL > 1e-4 ? D / bendL : face;
  // Bent along an arc: its tip as far over as it is pushed (flat at 1), its length kept.
  float theta = min(bendL, 0.97) * 1.52;

  // Which corner: three triangles (root pair, middle pair, tip).
  int tri = k / 3;
  int c = k - tri * 3;
  int level;
  float side;
  if (tri == 0) {
    level = c == 2 ? 1 : 0;
    side = c == 1 ? 1.0 : -1.0;
  } else if (tri == 1) {
    level = c == 0 ? 0 : 1;
    side = c == 2 ? -1.0 : 1.0;
  } else {
    level = c == 2 ? 2 : 1;
    side = c == 0 ? -1.0 : c == 1 ? 1.0 : 0.0;
  }
  float t = level == 0 ? 0.0 : level == 1 ? 0.5 : 1.0;
  float a = theta * t;
  float out0 = theta > 1e-3 ? h * (1.0 - cos(a)) / theta : 0.0;
  float up = theta > 1e-3 ? h * sin(a) / theta : h * t;
  // As wide as it is, or a pixel (and fainter); a little wider still, for its edge to be smoothed over.
  float px = uCam3.x;
  float w0 = mix(0.028, 0.048, rW);
  float half0 = max(w0 * 0.5, px * 0.55);
  vAlpha = min(1.0, w0 * 0.5 / (px * 0.55)) * smoothstep(0.012, 0.03, h);
  float taper = level == 0 ? 1.0 : level == 1 ? 0.68 : 0.0;
  float halfW = half0 * taper + (level == 2 ? 0.0 : px * 0.6);
  vec3 pos = vec3(root + dir * out0 + across * side * halfW, up);
  // (The tip's corner has no width: across its triangle the side over vFrac stays the edges' own.)
  vSide = level == 2 ? 0.0 : side * halfW / max(half0 * taper, 1e-5);
  vFrac = level == 2 ? 0.0 : 1.0;

  // Its colour: the turf's, dry or green as the ground under it, darker at the root, paler at the tip; some straw.
  vec3 base = mix(vec3(0.17, 0.27, 0.068), vec3(0.38, 0.38, 0.145), dry) * (0.78 + 0.44 * rTone);
  base.r *= 0.9 + 0.2 * fract(rTone * 7.3);
  vec3 albedo = mix(base * 0.78, base * 1.22 + vec3(0.03, 0.035, 0.0), t);
  // Pressed down, a blade shows the pale of its face and catches the sky: a path through the grass reads lighter.
  albedo = mix(albedo, vec3(0.44, 0.46, 0.21) + albedo * 0.5, crush * 0.8);
  if (rStraw > 0.94) albedo = mix(albedo, vec3(0.5, 0.43, 0.22), 0.7);
  albedo = mix(albedo, vec3(0.045, 0.037, 0.03), burn);
  albedo = mix(albedo, vec3(0.82, 0.85, 0.9), snow * 0.65 * t);
  albedo *= 1.0 - 0.22 * wet;
  // Lit as the ground under it (the light target), facing the sun its own way, lit through from behind.
  vec3 T = vec3(dir * sin(a), cos(a));
  vec3 N = normalize(cross(T, vec3(across, 0.0)));
  vec3 V = viewDir(pos);
  if (dot(N, V) < 0.0) N = -N;
  vec4 L = textureLod(uGrassLight, (root - uGrassWin.xy) * uGrassWin.zw, 0.0);
  // (Its facing leant to the sky: a lawn seen from above is lit as its turf is, its blades' faces shading it.)
  float ndl = dot(normalize(N + vec3(0.0, 0.0, 0.9)), uSunDir.xyz);
  float through = max(-dot(N, uSunDir.xyz), 0.0);
  float sun = L.a * (max(ndl, 0.0) * 0.92 + through * 0.3 + 0.06);
  float ao = mix(0.68, 1.0, t);
  vec3 H = normalize(uSunDir.xyz + V);
  float sheen = pow(max(dot(N, H), 0.0), 24.0) * (0.035 + 0.12 * wet + 0.08 * crush) * L.a;
  vCol = albedo * (uSunCol.rgb * sun + L.rgb * ao) + uSunCol.rgb * sheen;
  vWorld = pos;
  vSeen = uEye.w > 0.0 ? vec2(mix(1.0, visibilityAt(root, 0.0), uEye.w), mix(1.0, focusAt(root), uEye.w)) : vec2(1.0);
  gl_Position = projectWorld(pos.xy, pos.z);
}
`;

export const GRASS_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
in vec3 vCol;
in vec3 vWorld;
in vec2 vSeen;
in float vSide;
in float vFrac;
in float vAlpha;
out vec4 outColor;
void main() {
  // Across the blade: -1 .. 1 at its edges (to its tip too: the side over how wide it still is).
  float x = abs(vSide) / max(vFrac, 1e-3);
  float fw = max(fwidth(x), 1e-3);
  float a = (1.0 - smoothstep(1.0 - fw, 1.0 + fw, x)) * vAlpha;
  if (a < 0.01) discard;
  vec3 col = fogColor(vCol, vSeen.x, vSeen.y);
  col = applyMist(col, vWorld);
  outColor = vec4(col * a, a);
}
`;
