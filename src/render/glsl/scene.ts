/**
 * The world pass: every pixel casts a ray from the overhead camera through a
 * height field of tiles (ported from Sonic Sense, extended to per-tile heights:
 * floor 0, low 0.95, wall 2.2, tall 3.0 — read from the tile texture), so
 * walls rise with perspective and lean away from the centre of the screen.
 * Writes depth so entities and particles are hidden behind walls.
 *
 * Pipeline per pixel: ray cast → material (MATERIALS: floors, faces, tops)
 * → decals (the world decal map on floors and tops, the face atlas on wall
 * faces: FACE_DECALS; snow lies under them, blowing sand and snow and the
 * wet over them: WEATHER_SURFACE)
 * → lighting (LIGHTING: sun, sky, lights, shadows) → fog of war and mist
 * → under smoke, the light the smoke scatters (smoke-lights round: the lamps'
 * pools there are veiled by the smoke over them, as a body is, and the smoke
 * they light glows instead; SMOKE_VEIL, glsl/smoke-light.ts).
 * Owned by the world+light track.
 */
import { HEADER, NOISE, SDF, WORLD } from "./common";
import { SCENE_PART, SCENE_PARTS } from "./scene-parts";
import { FACE_DECALS } from "./face-decals";
import { LIGHTING } from "./lighting";
import { MATERIAL_IDS, MATERIALS } from "./materials";
import { SMOKE_VEIL } from "./smoke-veil";
import { WEATHER_SURFACE } from "./weather-surface";

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vNdc;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 0.0, 1.0);
}
`;

/**
 * The camera ray through the tile height field (every scene program's, and the scene trace's), and the scene part
 * whose surface it meets. Requires HEADER, WORLD and MATERIAL_IDS (materials.ts) before it.
 */
const SCENE_RAY = /* glsl */ `
// face: 0 = a top surface (floor or roof), 1 = a vertical wall face
struct Hit { vec3 pos; vec3 n; ivec2 tile; int face; Tile ti; };

Hit raycast(vec2 F) {
  Hit h;
  vec2 C = uCam.xy;
  vec2 D = F - C;
  const float zTop = MAX_H;
  // Where the camera ray crosses the tallest possible height, and the floor.
  vec2 A = C + D * (1.0 - zTop / CAM_H);
  vec2 B = F;
  vec2 dir = B - A;
  ivec2 t = ivec2(floor(A));
  ivec2 stp = ivec2(dir.x > 0.0 ? 1 : -1, dir.y > 0.0 ? 1 : -1);
  vec2 adir = abs(dir);
  vec2 tDelta = vec2(adir.x > 1e-7 ? 1.0 / adir.x : 1e9, adir.y > 1e-7 ? 1.0 / adir.y : 1e9);
  vec2 fr = A - vec2(t);
  vec2 tMax = vec2(
    adir.x > 1e-7 ? (dir.x > 0.0 ? 1.0 - fr.x : fr.x) * tDelta.x : 1e9,
    adir.y > 1e-7 ? (dir.y > 0.0 ? 1.0 - fr.y : fr.y) * tDelta.y : 1e9
  );
  float sEnter = 0.0;
  int axis = -1;
  for (int i = 0; i < 24 + LOOP_ZERO; i++) {
    Tile ti = tileAt(t);
    float ht = ti.height;
    float sExit = min(min(tMax.x, tMax.y), 1.0);
    float zEnter = zTop * (1.0 - sEnter);
    float zExit = zTop * (1.0 - sExit);
    h.tile = t;
    h.ti = ti;
    if (ht >= zEnter - 1e-4 && ht > 0.0) {
      if (axis < 0) {
        h.pos = vec3(A, zTop);
        h.n = vec3(0.0, 0.0, 1.0);
        h.face = 0;
      } else {
        h.pos = vec3(A + dir * sEnter, zEnter);
        h.n = axis == 0 ? vec3(-float(stp.x), 0.0, 0.0) : vec3(0.0, -float(stp.y), 0.0);
        h.face = 1;
      }
      return h;
    }
    if (ht >= zExit) {
      float s = 1.0 - ht / zTop;
      h.pos = vec3(A + dir * s, ht);
      h.n = vec3(0.0, 0.0, 1.0);
      h.face = 0;
      return h;
    }
    if (sExit >= 1.0) break;
    if (tMax.x < tMax.y) { sEnter = tMax.x; tMax.x += tDelta.x; t.x += stp.x; axis = 0; }
    else { sEnter = tMax.y; tMax.y += tDelta.y; t.y += stp.y; axis = 1; }
  }
  h.pos = vec3(B, 0.0);
  h.n = vec3(0.0, 0.0, 1.0);
  h.face = 0;
  h.tile = ivec2(floor(B));
  h.ti = tileAt(h.tile);
  return h;
}

/**
 * The scene part whose program draws the pixel whose ray meets h (scene-parts.ts): the solid's or the floor's
 * material as solidMat and floorMat pick them.
 */
int scenePart(Hit h) {
  if (h.face == 1 || h.ti.height > 0.0) {
    int wm = h.ti.wallMat;
    bool works = wm == WALL_CRATE || wm == WALL_SANDBAG || wm == WALL_METAL || wm == WALL_ROCK || wm == WALL_CONCRETE || wm == WALL_HEDGE || h.ti.height < LOW_TOP;
    return works ? PART_WORKS : PART_MASONRY;
  }
  int f = h.ti.floorMat;
  bool ground = f == FLOOR_SAND || f == FLOOR_EARTH || f == FLOOR_PLANKS || f == FLOOR_CONCRETE || f == FLOOR_GRAVEL || f == FLOOR_GRASS || f == FLOOR_MUD;
  return ground ? PART_GROUND : PART_PAVED;
}

`;

/**
 * The scene trace (FXC's backend, where the scene is drawn in parts: render/scene-trace.ts): each pixel's ray cast
 * once. Its part is written as its depth — (part + 1) / 16, exact in any depth buffer — for the parts' programs to be
 * depth-tested against (only a part's own pixels are shaded by its program), and the scene's own depth, depthOf the
 * hit as the whole scene writes it, to a float target, for the air pass (sceneAirFs) to write once the parts are drawn.
 */
export const SCENE_TRACE_FS = /* glsl */ `${HEADER}
${WORLD}
${MATERIAL_IDS}
${SCENE_RAY}
in vec2 vNdc;
out vec4 outColor;

void main() {
  vec2 F = floorAtNdc(vNdc);
  Hit h = raycast(F);
  gl_FragDepth = float(scenePart(h) + 1) / 16.0;
  outColor = vec4(depthOf(h.pos.z), 0.0, 0.0, 1.0);
}
`;

/**
 * The scene's fragment shader, with the weather's code (snow, blowing sand,
 * wet ground, mist: the weather round) or without it (`weather` false:
 * NO_WEATHER strips the mist and the wet streaks from LIGHTING too, and
 * NO_SMOKE_LIGHT the light crossing smoke). The renderer draws the lean one
 * whenever the weather leaves nothing to draw and no light crosses smoke, so
 * those cost the scene nothing (render/weather-free.ts).
 *
 * \`part\`: the scene part this program draws (scene-parts.ts SCENE_PART: it holds only its own materials, and is drawn
 * only on the pixels the scene trace gives it, writing no depth: FXC's backend, render/scene-trace.ts), or -1 for the
 * whole scene in one program, writing its depth (every other backend: render/backend.ts; and perf-debug's patched
 * scene). A part stops at its lit colour — the surface, the weather on it, the sun, the sky and the lamps — and hands
 * it on (alpha: how sunlit the point is, which the mist's own light needs): the air over it — the fog of war, the
 * mist, the light the smoke scatters — is the same code for every part, and FXC builds it once, in the pass that
 * follows them (sceneAirFs), not once in each part.
 */
export function sceneFs(weather: boolean, part = -1): string {
  const call = (c: string) => (weather ? c : "");
  return /* glsl */ `${HEADER}
${weather ? "" : "#define NO_WEATHER\n#define NO_SMOKE_LIGHT"}
#define SCENE_PART ${part}
${NOISE}
${SDF}
${WORLD}
${LIGHTING}
${SMOKE_VEIL}
${MATERIALS}
${FACE_DECALS}
${weather ? WEATHER_SURFACE : ""}

in vec2 vNdc;
in vec2 vUv;
out vec4 outColor;

${SCENE_RAY}
void main() {
  gPlayMask = playBoxMaskUv(vUv);
  vec2 F = floorAtNdc(vNdc);
  Hit h = raycast(F);
#if SCENE_PART < 0
  gl_FragDepth = depthOf(h.pos.z);
#endif
  // (A part's program draws only the pixels whose ray meets its part: the scene trace wrote each pixel's part as its
  // depth, and the part's triangle lies at its own, depth-tested for equality before a pixel is shaded. The trace
  // writes the scene's depth after the parts: render/scene-trace.ts.)

  Mat m = matBase(vec3(0.0));
  float ao = 1.0;
  if (h.face == 1 || h.ti.height > 0.0) {
#if HAS_PART(PART_MASONRY) || HAS_PART(PART_WORKS)
    m = solidMat(h.face == 0, h.pos, h.n, h.tile, h.ti);
    ${call("applySnow(m, h.pos, h.n, h.face == 0);")}
    if (h.face == 0) applyDecals(m, h.pos.xy);
    else applyFaceDecals(m, h.pos, h.n, h.tile);
    ${call("applyBlowing(m, h.pos, h.face == 0, h.ti, true);")}
    ${call("applyWeatherSurface(m, h.pos, h.n, h.face == 0, h.ti, true);")}
    ao = m.ao;
#endif
  } else {
#if HAS_PART(PART_GROUND) || HAS_PART(PART_PAVED)
    m = floorMat(h.pos.xy, h.tile, h.ti);
    ${call("applySnow(m, h.pos, h.n, true);")}
    applyDecals(m, h.pos.xy);
#if HAS_PART(PART_GROUND) && !defined(NO_FLOOR_MUD)
    if (h.ti.floorMat == FLOOR_MUD) pressMud(m, h.pos.xy);
#endif
    ${call("applyBlowing(m, h.pos, true, h.ti, false);")}
    ${call("applyWeatherSurface(m, h.pos, h.n, true, h.ti, false);")}
    ao = m.ao * wallAO(h.pos);
#endif
  }

  // Under smoke lit by a lamp (smoke-lights round): the camera sees its pool only through the smoke
  // over it (gLightVeil), and the smoke it lights glows there instead (the cloud's puffs cover this
  // where they are thick; between them, the same light shows).
#if SCENE_PART >= 0
#ifndef NO_SMOKE_LIGHT
  if (SMOKE_LIT > 0) gLightVeil = mix(1.0, smokeVeil(h.pos), gPlayMask);
#endif
  // The lit surface, and how sunlit it is, exactly (a float target): the air pass takes it from here.
  outColor = vec4(shade(h.pos, m.n, m.albedo, m.spec, m.gloss, ao) + m.emissive, gSunVis);
#else
#ifdef NO_SMOKE_LIGHT
  vec3 col = shade(h.pos, m.n, m.albedo, m.spec, m.gloss, ao) + m.emissive;
  col = applyFogSurface(col, h.pos, h.n);
#else
  float veil = 1.0;
  if (SMOKE_LIT > 0) {
    veil = mix(1.0, smokeVeil(h.pos), gPlayMask);
    gLightVeil = veil;
  }
  vec3 col = shade(h.pos, m.n, m.albedo, m.spec, m.gloss, ao) + m.emissive;
  gLightVeil = 1.0;
  col = applyFogSurface(col, h.pos, h.n);
  if (veil < 0.999) col += smokeGlow(h.pos) * (1.0 - veil) * smokeLumps(h.pos.xy);
#endif
  // Alpha 0: the world's own. What is drawn over it adds its coverage (premultiplied), which the composite reads to
  // keep the heat haze off it (post.ts).
  outColor = vec4(col, 0.0);
#endif
}
`;
}

/**
 * The air over the scene's parts (FXC's backend, after them: render/scene-trace.ts): each pixel's lit colour as its
 * part left it (uSceneLit: a float target, so exactly the value the whole scene's program goes on with; alpha: how
 * sunlit the point is), then what the whole program does with it — the fog of war and the weather's mist where the
 * ray meets the world (cast again: the same hit), and under smoke lit by a lamp the light the smoke scatters — and
 * the scene's depth the trace kept, written with it. \`weather\` false: the fog of war alone (NO_WEATHER,
 * NO_SMOKE_LIGHT: its weather-free copy).
 */
export function sceneAirFs(weather: boolean): string {
  return /* glsl */ `${HEADER}
${weather ? "" : "#define NO_WEATHER\n#define NO_SMOKE_LIGHT"}
${NOISE}
${WORLD}
${LIGHTING}
${SMOKE_VEIL}
${MATERIAL_IDS}

/** The parts' lit colour (rgb) and how sunlit each point is (a): RGBA32F. */
uniform sampler2D uSceneLit;
/** The scene's depth the trace kept. */
uniform sampler2D uSceneDepth;
in vec2 vNdc;
in vec2 vUv;
out vec4 outColor;

${SCENE_RAY}
void main() {
  gPlayMask = playBoxMaskUv(vUv);
  Hit h = raycast(floorAtNdc(vNdc));
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 lit = texelFetch(uSceneLit, px, 0);
  gSunVis = lit.a;
  vec3 col = applyFogSurface(lit.rgb, h.pos, h.n);
#ifndef NO_SMOKE_LIGHT
  if (SMOKE_LIT > 0) {
    float veil = mix(1.0, smokeVeil(h.pos), gPlayMask);
    if (veil < 0.999) col += smokeGlow(h.pos) * (1.0 - veil) * smokeLumps(h.pos.xy);
  }
#endif
  gl_FragDepth = texelFetch(uSceneDepth, px, 0).r;
  // Alpha 0: the world's own (see sceneFs).
  outColor = vec4(col, 0.0);
}
`;
}

/** The scene's parts with the weather's code (drawn while the weather leaves anything to draw), one per part. */
export const SCENE_PART_FS: readonly string[] = Array.from({ length: SCENE_PARTS }, (_, k) => sceneFs(true, k));
/** The scene's parts without it: clear, calm and dry. */
export const SCENE_PART_CLEAR_FS: readonly string[] = Array.from({ length: SCENE_PARTS }, (_, k) => sceneFs(false, k));
/** The whole scene in one program, with the weather's code (every backend but FXC's; perf-debug patches it). */
export const SCENE_FS = sceneFs(true);
/** The whole scene in one program, without it. */
export const SCENE_CLEAR_FS = sceneFs(false);
/** The air over the scene's parts, with the weather's mist and the smoke's glow; and its weather-free copy. */
export const SCENE_AIR_FS = sceneAirFs(true);
export const SCENE_AIR_CLEAR_FS = sceneAirFs(false);
/** The scene parts' names, in part order (the programs' labels). */
export const SCENE_PART_NAMES: readonly string[] = Object.entries(SCENE_PART)
  .sort((a, b) => a[1] - b[1])
  .map(([name]) => name);
