/**
 * The roof layer (overhead round, world+light track): a covered tile's roof at COVERED_ROOF_HEIGHT — the one that
 * stops the rain and throws the arcade's shadow — drawn as a faint, low-alpha layer over what is under it, so a
 * player knows something is overhead and reads the shadow and the dry floor beneath. One quad per rectangle of roof
 * tiles (client/overhead.ts roofRects), lying on the roof's plane (uEnt.z = the roof): its fragment is the roof's
 * point under the camera ray.
 *
 *  - Its skin, a hint of the material (clay tiles, planks, corrugated tin, canvas), faintest; its frame — the beams
 *    across the region, the edge all round it (eaves over open floor, the wall plate along a wall, the line where
 *    an awning or a pillar takes over) — stronger. The outline is this rect's share of the region's (uExtra).
 *  - Lit as a surface open to the sky (roofShade: the sun, a wall's or a palm's shadow on it, the lamps above it);
 *    at night its frame is stronger, dark against the lamplit floor under it. Seen as the roofs are by
 *    the fog of war (always seen, only the focus cone dims it), in the air's veil where it is (roofFinish).
 *  - The weather on it: rain darkens it, makes it shine and beads on it (the splashes are the weather pass's, which
 *    lands them on roofs); snow settles on it in patches, thinner at the eaves.
 *  - Fainter still over the local soldier: a soft cut-away round the point where the camera's ray to their chest
 *    crosses the roof.
 *
 * uP[0]: this rectangle's tiles (x0, y0, x1, y1; exclusive ends). uP[1]: material (client/overhead.ts
 * ROOF_MATERIAL), 1 when the region's long side runs along x (the beams are lines of constant x) else 0, the
 * region's origin xy (the beams are laid from there). uP[2].x: how many outline segments; uExtra[i]: segment i
 * (x0, y0, x1, y1).
 */
import { COVERED_ROOF_HEIGHT } from "../../sim/map-types";
import { AIM_HEIGHT } from "../../sim/types";
import { ROOF_MATERIAL } from "../../client/overhead";
import { PROP_PRELUDE } from "./entity-props";
import { OVERHEAD_GLSL } from "./overhead";

/** How solid a roof is seen from a camera in the sky (a drone's feed): what is under it is hidden. */
const SKY_A = 0.94;
/** How opaque each part of the layer is (0..1), and what is left of it over the local soldier. */
export const ROOF_LOOK = {
  skin: 0.085,
  beam: 0.22,
  edge: 0.42,
  snow: 0.4,
  bead: 0.3,
  cut: 0.3,
  /** The frame at night: dark against the lamplit floor under it. */
  beamNight: 0.5,
  edgeNight: 0.62,
  /** The cut-away round the local soldier: fully cut within `cutIn` m of their point on the roof, gone by `cutOut`. */
  cutIn: 1.0,
  cutOut: 2.4,
} as const;

const f = (v: number): string => v.toFixed(4);

export const ROOF_LAYER_FS = /* glsl */ `${PROP_PRELUDE}
${OVERHEAD_GLSL}
#define ROOF_Z ${f(COVERED_ROOF_HEIGHT)}
#define CHEST_Z ${f(AIM_HEIGHT)}
#define M_TILES ${ROOF_MATERIAL.tiles}
#define M_PLANKS ${ROOF_MATERIAL.planks}
#define M_TIN ${ROOF_MATERIAL.tin}
#define M_CANVAS ${ROOF_MATERIAL.canvas}
#define SKIN_A ${f(ROOF_LOOK.skin)}
#define BEAM_A ${f(ROOF_LOOK.beam)}
#define EDGE_A ${f(ROOF_LOOK.edge)}
#define SNOW_A ${f(ROOF_LOOK.snow)}
#define BEAD_A ${f(ROOF_LOOK.bead)}
#define CUT_A ${f(ROOF_LOOK.cut)}
#define BEAM_NIGHT_A ${f(ROOF_LOOK.beamNight)}
#define EDGE_NIGHT_A ${f(ROOF_LOOK.edgeNight)}
#define CUT_IN ${f(ROOF_LOOK.cutIn)}
#define CUT_OUT ${f(ROOF_LOOK.cutOut)}
#define SKY_A ${f(SKY_A)}

/** Distance (m) from p to the roof's outline along this rect (its segments in uExtra). */
float roofEdge(vec2 p) {
  int n = min(int(uP[2].x + 0.5), 16);
  float d = 1e3;
  for (int i = 0; i < n; i++) {
    vec4 s = uExtra[i];
    vec2 c = clamp(p, min(s.xy, s.zw), max(s.xy, s.zw));
    d = min(d, length(p - c));
  }
  return d;
}

/** A line of width w (m) at every multiple of \`step\` along x: 0..1, anti-aliased by px. */
float lines(float x, float step, float w, float px) {
  float d = abs(fract(x / step + 0.5) - 0.5) * step;
  return 1.0 - smoothstep(w * 0.5 - px, w * 0.5 + px, d);
}

/**
 * The skin of each material at (u, v): u runs across the beams (along the region's long side), v along them.
 * Writes the albedo, a tilt of the normal (u, v) and specular strength and gloss.
 */
void roofSkin(int mat, float u, float v, float px, out vec3 alb, out vec2 tilt, out float spec, out float gloss) {
  tilt = vec2(0.0);
  if (mat == M_TIN) {
    // Corrugated sheets across the purlins: ridges every 7.6 cm, a sheet 0.76 m wide, rust along its laps.
    float ph = v / 0.076 * TAU;
    tilt = vec2(0.0, sin(ph) * 0.45);
    float sheet = floor(v / 0.76);
    float lap = lines(v, 0.76, 0.03, px);
    float rust = smoothstep(0.55, 0.85, vnoise(vec2(u * 0.8, v * 2.3) + sheet * 3.1)) * 0.7 + lap * 0.4;
    alb = mix(vec3(0.5, 0.53, 0.55), vec3(0.47, 0.29, 0.17), clamp(rust, 0.0, 1.0) * 0.6) * (0.94 + 0.08 * hash1(ivec2(int(sheet), 3)));
    spec = 0.5;
    gloss = 40.0;
  } else if (mat == M_PLANKS) {
    // Boards across the beams, side by side along them: grain along each, dark seams, butt joints here and there.
    float row = floor(v / 0.2);
    float h = hash1(ivec2(int(row), 11));
    float seam = lines(v, 0.2, 0.018, px);
    float butt = lines(u + h * 3.7, 2.3 + h * 1.4, 0.02, px);
    float grain = vnoise(vec2(u * 2.5, v * 38.0));
    alb = vec3(0.45, 0.34, 0.23) * (0.88 + 0.14 * h + 0.1 * grain) * (1.0 - 0.35 * max(seam, butt));
    spec = 0.05;
    gloss = 10.0;
  } else if (mat == M_CANVAS) {
    // Stretched cloth: a weave, sagging between the poles, stained here and there.
    float sag = sin(fract(u / 2.0) * PI);
    tilt = vec2(cos(fract(u / 2.0) * PI) * 0.25, 0.0);
    float weave = vnoise(vec2(u, v) * 60.0);
    alb = vec3(0.76, 0.7, 0.58) * (0.9 + 0.1 * weave) * (1.0 - 0.18 * smoothstep(0.55, 0.9, vnoise(vec2(u, v) * 1.3)));
    alb *= 0.9 + 0.1 * sag;
    spec = 0.03;
    gloss = 8.0;
  } else {
    // Clay tiles: barrels in courses down the slope, each row offset by half a tile, each tile's rounded lower
    // edge lapping the course below.
    float row = floor(v / 0.28);
    float cu = u / 0.22 + mod(row, 2.0) * 0.5;
    float fu = fract(cu) - 0.5;
    float fv = fract(v / 0.28);
    float edgeV = 0.12 * (1.0 - 4.0 * fu * fu);
    float lap = 1.0 - smoothstep(edgeV, edgeV + 0.07, fv);
    float h = hash1(ivec2(int(floor(cu)), int(row)));
    tilt = vec2(fu * 0.5, 0.0);
    alb = vec3(0.62, 0.35, 0.22) * (0.97 + 0.05 * h) * (0.96 + 0.05 * cos(fu * PI)) * (1.0 - 0.14 * lap);
    spec = 0.12;
    gloss = 16.0;
  }
}

/**
 * LIGHTING's shade() for the roof's top: the sun on its tilted skin (the shadow walked from the roof's plane), the
 * sky, and only the lamps above it — a lantern hung under it lights its underside, which the camera never sees, and
 * costs nothing here (the lamps' loop is walked with the plane's normal, so every lamp below it is skipped at once).
 */
vec3 roofShade(vec3 pos, vec3 n, vec3 alb, float spec, float gloss) {
  vec3 L = uSunDir.xyz;
  vec3 up = vec3(0.0, 0.0, 1.0);
  float ndl = max(dot(n, L), 0.0);
  gSunVis = ndl > 0.0 ? sunShadow(pos, up) : 0.0;
  float sun = ndl * gSunVis;
  vec3 V = viewDir(pos);
  vec3 diff = uSunCol.rgb * sun + ambientLight(pos, n);
  vec3 sp = uSunCol.rgb * sun * specLobe(n, normalize(L + V), L, V, gloss);
  pointLights(pos, up, gloss, diff, sp);
  return alb * diff + sp * spec;
}

/**
 * Out, as the roofs are seen (roofOut's rule: always seen by the fog of war, dimmed only by the focus cone), in the
 * air's veil and haze where it is. Not the mist's lamp glow: that lies over the roof in the scene already, seen
 * through it, and would cost a walk over every lamp per pixel.
 */
void roofFinish(vec3 col, float a, vec3 pos) {
  col = fogColor(col, 1.0, mix(1.0, focusAt(pos.xy), max(uEye.w, 0.0)));
#ifndef NO_WEATHER
  if (uWeather.w > 0.0) {
    float field;
    vec2 v = mistVeil(pos, field);
    vec3 light = mistLight(pos);
    col = mix(col * v.x + light * (1.0 - v.x), light * 0.92, v.y);
  }
#endif
  outColor = vec4(col * a, a);
  gl_FragDepth = depthOf(ROOF_Z + 0.005);
}

/** The frame's colour: timber, or steel over tin. */
vec3 frameColour(int mat) { return mat == M_TIN ? vec3(0.3, 0.31, 0.33) : vec3(0.26, 0.18, 0.12); }

/** Beam spacing (m) of each material. */
float beamStep(int mat) { return mat == M_TIN || mat == M_CANVAS ? 2.0 : 1.5; }

void main() {
  setupRay();
  vec2 p = vWorld;
  vec4 R = uP[0];
  // This rectangle's tiles only: its neighbours draw theirs (no seam, nothing drawn twice).
  if (p.x < R.x || p.y < R.y || p.x >= R.z || p.y >= R.w) discard;
  int mat = int(uP[1].x + 0.5);
  bool alongX = uP[1].y > 0.5;
  vec2 q = p - uP[1].zw;
  float u = alongX ? q.x : q.y;
  float v = alongX ? q.y : q.x;
  float px = pxSize();

  vec3 alb;
  vec2 tilt;
  float spec;
  float gloss;
  roofSkin(mat, u, v, px, alb, tilt, spec, gloss);
  float a = SKIN_A;

  // The frame: beams across the region, the edge all round it. At night it is what shows — dark against the
  // lamplit floor under it (a faint layer over a pool of light that bright would not show at all) — so it is
  // stronger then.
  float night = 1.0 - smoothstep(0.05, 0.6, dot(uSunCol.rgb, vec3(0.3, 0.5, 0.2)) * max(uSunDir.z, 0.0) * 3.0);
  float beam = lines(u, beamStep(mat), mat == M_CANVAS ? 0.04 : 0.08, px);
  float edge = roofEdge(p);
  float rim = 1.0 - smoothstep(0.1 - px, 0.1 + px, edge);
  vec3 frame = frameColour(mat);
  alb = mix(alb, frame, max(beam, rim) * 0.85);
  a = max(a, max(mix(BEAM_A, BEAM_NIGHT_A, night) * beam, mix(EDGE_A, EDGE_NIGHT_A, night) * rim));
  vec2 t2 = alongX ? tilt : tilt.yx;
  vec3 n = normalize(vec3(t2 * (1.0 - max(beam, rim)), 1.0));

  float beadSky = 0.0;
#ifndef NO_WEATHER
  // Rain: darker and shining, beaded; snow: patches settling, thinner toward the eaves.
  float wet = uWeather2.x;
  if (wet > 0.0) {
    alb *= 1.0 - 0.3 * wet;
    spec = mix(spec, 0.45, wet * 0.7);
    gloss = mix(gloss, 70.0, wet * 0.7);
    float bead = rainBeads(p, px, wet);
    // A bead holds the sky it reflects (and the sun and the lamps glint in it).
    a = max(a, BEAD_A * bead);
    beadSky = bead;
    n = normalize(mix(n, vec3(0.0, 0.0, 1.0), bead));
    spec = mix(spec, 1.2, bead);
    gloss = mix(gloss, 160.0, bead);
  }
  float snow = uWeather2.z;
  if (snow > 0.0) {
    // Drifts: the deeper the cover, the more of the roof they bury; thin where it slides off the edge.
    // (Gradient noise, turned: value noise's grid would show in the drifts' edges.)
    vec2 q2 = mat2(0.8, 0.6, -0.6, 0.8) * p;
    float drift = 0.5 + 0.5 * (gnoise(q2 * 0.7 + 3.1) * 0.62 + gnoise(q2 * 2.1 + 7.7) * 0.28 + gnoise(q2 * 6.3) * 0.1);
    float lie = snow * smoothstep(0.62 - snow * 0.4, 0.86 - snow * 0.36, drift);
    lie *= smoothstep(0.0, 0.3, edge);
    alb = mix(alb, vec3(0.86, 0.88, 0.92), lie);
    a = max(a, SNOW_A * lie);
    n = normalize(mix(n, vec3(0.0, 0.0, 1.0), lie));
    spec = mix(spec, 0.08, lie);
  }
#endif

  // Fainter still over the local soldier: round where the camera's ray to their chest crosses the roof.
  vec2 me = uCam.xy + (uEye.xy - uCam.xy) * ((CAM_H - ROOF_Z) / (CAM_H - CHEST_Z));
  a *= mix(CUT_A, 1.0, smoothstep(CUT_IN, CUT_OUT, length(p - me)));
  // Seen from a camera in the sky (a drone's feed, uP[2].y): the roof is solid, as it is to that camera.
  a = mix(a, SKY_A, uP[2].y);

  vec3 pos = vec3(p, ROOF_Z + 0.02);
  vec3 col = roofShade(pos, n, alb, spec, gloss) + uSky.rgb * 0.45 * beadSky;
  roofFinish(col, a, pos);
}
`;
