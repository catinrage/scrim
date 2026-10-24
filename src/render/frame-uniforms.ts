/**
 * The per-frame uniform block (std140), laid out for the whole plan. The
 * layout table below is the single source of truth: it generates both the
 * GLSL block and the float offsets packFrame() writes, so they cannot drift.
 * Append new fields at the END of the layout only.
 */
import type { FrameView } from "./frame";
import { CASTER_BIN_SLOTS, CASTER_BINS, CASTER_GRID_H, CASTER_GRID_W, CASTER_NONE, casterGrid, packCasterBins } from "./caster-bins";
import { LIGHT_BIN_SLOTS, LIGHT_BINS, LIGHT_NONE, packLightBins } from "./light-bins";
import { meltBase } from "./melt-layout";

/**
 * Lights the frame carries: every lamp a spectator's widest view shows, with room for the flashes; a shaded point
 * loops over the few its cell of the view lists (render/light-bins.ts).
 */
export const MAX_LIGHTS = 48;
/**
 * Lights the play view carries at most (the high preset's budget; a wider view scales it up to MAX_LIGHTS): no more
 * than a cell of the view lists (LIGHT_BIN_SLOTS), so no cell drops one — a dropped light ends at the cell's square
 * edge, and blinks there as flashes reorder the budget.
 */
export const PLAY_LIGHTS = LIGHT_BIN_SLOTS;
/** The lights that may cross smoke (bits of a 32-bit mask in the smoke shaders: glsl/smoke-light.ts): the first 32. */
export const MAX_SMOKE_LIGHTS = 32;
export const MAX_SHOCKS = 8;
/** Smoke clouds the eye's row reads: as many as the sim keeps (sim/blast.ts MAX_SMOKES), so fog and bots agree. */
export const MAX_SMOKES = 16;
/**
 * Sun-shadow casters the frame carries (palms, barrels, poles: every one whose shadow can fall in the view, a
 * spectator's widest included); a shaded point reads only the few its cell of the view lists (render/caster-bins.ts).
 */
export const MAX_CASTERS = 127;
/** Damage arcs on the screen edge at once (effects track). */
export const MAX_ARCS = 4;
/** Holes carved through smoke clouds the frame carries (feedback round): the newest, over all clouds. */
export const MAX_CARVES = 32;
/** Rows of the clouds' floods the frame carries (smoke stays out of walls): four vec4s a cloud, a row of up to 16 tiles each. */
export const MAX_FLOOD_ROWS = MAX_SMOKES * 4;
/** The widest flood the frame carries (tiles across and down; sim/areas/flood.ts FLOOD_SIDE fits it). */
export const FLOOD_MAX_SIDE = 16;
/**
 * How fast a point light fades with distance: fall = (1 − u²)² / (1 + LIGHT_FALLOFF · d²)
 * (glsl/lighting.ts pointLights). A light may set its own (LightView.falloff): a muzzle
 * flash by day reaches further across sunlit sand, so its shadows show.
 */
export const LIGHT_FALLOFF = 0.35;
/**
 * uLightC.w of a line light (a beam, LightView.line: uLightC.xyz its half length from its middle): below −3, where an
 * omni light's cone is −2 (glsl/common.ts `lightFrom`, `lightReach`).
 */
export const LINE_LIGHT = -4;
/**
 * How far the eye sees at most (m): past the corners of the widest view. The
 * occlusion layout's EYE_SIGHT_MAX is this; the frame carries the weather's
 * limit (uWeather2.w, never more than this), and it is this with no weather.
 */
export const EYE_SIGHT_LIMIT = 48;

/** Array sizes, by the GLSL #define that names them. */
const ARRAY_SIZES = { MAX_LIGHTS, MAX_SHOCKS, MAX_SMOKES, MAX_CASTERS, MAX_ARCS, MAX_CARVES, MAX_FLOOD_ROWS, CASTER_BINS, LIGHT_BINS } as const;
/** Other numbers the GLSL block defines (the casters' grid: render/caster-bins.ts). */
const DEFINES = { CASTER_GRID_W, CASTER_GRID_H, CASTER_NONE, CASTER_BIN_SLOTS, LIGHT_BIN_SLOTS, LIGHT_NONE } as const;
type ArraySize = keyof typeof ARRAY_SIZES;

/**
 * [name, array size (null: a single vec4)], and beside each what its four floats hold — a note of this file, not of
 * the GLSL block (it would ship in every program: tools/glsl-strip.ts keeps comments out of the bundle). APPEND-ONLY.
 */
const LAYOUT = [
  ["uCam", null], // camera centre xy, half view size xy (floor plane, tiles)
  ["uCam2", null], // camera height, time, map width, map height
  ["uCam3", null], // px size (tiles), loop zero, light count, shock count
  ["uSunDir", null], // unit vector toward the sun xyz, time of day (hours)
  ["uSunCol", null], // sun radiance rgb, penumbra softness
  ["uSky", null], // sky ambient rgb, fraction reaching covered floors
  ["uGround", null], // ground bounce rgb, AO strength
  ["uEye", null], // eye xyz (fog of war), fog enabled 0..1
  ["uFog", null], // outside: dim, desaturate, cool; focus cone cos
  ["uFog2", null], // aim angle, focus dim, smoke count, 0
  ["uEnv", null], // wind xy (m/s), gust 0..1, heat shimmer 0..1
  ["uLightA", "MAX_LIGHTS"], // position xy, height, radius
  ["uLightB", "MAX_LIGHTS"], // colour rgb (HDR), occlusion row (-1 = unshadowed)
  ["uLightC", "MAX_LIGHTS"], // cone axis xy (a unit axis's: its z, level or down, from them), cos inner, cos outer (<= -1: omni); a line light: its half length xyz, LINE_LIGHT
  ["uShockA", "MAX_SHOCKS"], // centre xy, radius, strength
  ["uShockB", "MAX_SHOCKS"], // width, kind (0 ring, 1 haze), a fan's direction over the cosine of its half angle (zero: the whole ring)
  ["uSmoke", "MAX_SMOKES"], // centre xy, radius (m), density 0..1
  ["uWorld", null], // sun-shadow caster count, 0, 0, 0
  ["uCasterA", "MAX_CASTERS"], // caster base xy, top height (m), body radius (m)
  ["uCasterB", "MAX_CASTERS"], // caster kind (0 cylinder, 1 palm), seed, crown radius (m), sway (rad)
  ["uArcs", "MAX_ARCS"], // damage arcs: world angle toward the source (y down), strength 0..1, 0, 0
  ["uCarve", null], // smoke carve count, 0, 0, 0
  ["uCarveA", "MAX_CARVES"], // smoke carve axis: end a xy, end b xy (m; a = b for a blast)
  ["uCarveB", "MAX_CARVES"], // smoke carve: open radius (m), its cloud's index in uSmoke, fill 0 fresh .. 1 closed, 0
  ["uLightD", "MAX_LIGHTS"], // light falloff: distance² coefficient (LIGHT_FALLOFF by default); smoke rows 1/0, its clouds' ground (m), their mask (bits of uSmoke)
  ["uWeather", null], // weather: rain, snow, mist (0..1), extinction of the air (1/m)
  ["uWeather2", null], // ground: wet, puddles, snow cover (0..1); the eye's sight limit (m)
  ["uWeather3", null], // blowing sand, blowing snow (0..1), lightning flash (0..~1.5), storm (0..1)
  ["uWeather4", null], // lightning: unit vector toward the strike (xyz, z up), overcast (0..1)
  ["uWeather5", null], // drift of the mist's pattern xy (m), of the blowing sand and snow xy (m)
  ["uSmokeLit", null], // lights whose light crosses smoke (their smoke rows: uLightD.y), the clouds that swallow light (bits of uSmoke), 0, 0
  ["uSmokeFloodA", "MAX_SMOKES"], // smoke flood window: x0, y0 (tiles), w, h (0: no flood, the whole disc)
  ["uSmokeFloodB", "MAX_FLOOD_ROWS"], // smoke flood rows: cloud i's rows 4j..4j+3 at 4i + j, each a row's tile bits as a whole number
  ["uMelt", null], // heat melting the snow: the regrowth clock less its base (render/melt-layout.ts), 1 if anything melted; frost and water stamped on the ground: their clock, 1 if any lies
  ["uEyeView", null], // the eye's own view while the camera shows more (a mortar's targeting view): centre xy, half extents xy (m; 0: none)
  ["uCasterGrid", null], // the casters' grid over the view (render/caster-bins.ts): its corner xy, a cell's size xy (m)
  ["uCasterBins", "CASTER_BINS"], // a cell's casters: three indices in uCasterA/B a float (a + 128 b + 16384 c), CASTER_NONE ending the list
  ["uLightBins", "LIGHT_BINS"], // a cell's lights (render/light-bins.ts, on uCasterGrid): four indices in uLightA–D a float (a + 64 b + 4096 c + 262144 d), LIGHT_NONE ending the list
] as const satisfies readonly (readonly [string, ArraySize | null])[];

type FieldName = (typeof LAYOUT)[number][0];

const vec4Count = (size: ArraySize | null): number => (size ? ARRAY_SIZES[size] : 1);

function offsets(): Record<FieldName, number> {
  const out: Record<string, number> = {};
  let at = 0;
  for (const [name, size] of LAYOUT) {
    out[name] = at * 4;
    at += vec4Count(size);
  }
  return out as Record<FieldName, number>;
}

/** Float offset of each field. */
export const UBO_OFFSET: Readonly<Record<FieldName, number>> = offsets();
export const UBO_FLOATS = LAYOUT.reduce((n, [, size]) => n + vec4Count(size) * 4, 0);

export const FRAME_BLOCK_GLSL = `${Object.entries({ ...ARRAY_SIZES, ...DEFINES })
  .map(([define, n]) => `#define ${define} ${n}`)
  .join("\n")}
layout(std140) uniform Frame {
${LAYOUT.map(([name, size]) => `  vec4 ${name}${size ? `[${size}]` : ""};`).join("\n")}
};`;

export interface PackDims {
  /** Drawing buffer size in pixels. */
  width: number;
  height: number;
  mapW: number;
  mapH: number;
}

/** Write the frame block for `view` into `d` (length UBO_FLOATS). Pure: no GL. */
export function packFrame(view: FrameView, d: Float32Array, dims: PackDims): void {
  const o = UBO_OFFSET;
  const cam = view.camera;
  const aspect = dims.width / Math.max(1, dims.height);
  const halfH = cam.viewHeight / 2;
  d.fill(0);
  const lights = Math.min(view.lights.length, MAX_LIGHTS);
  const shocks = Math.min(view.shocks.length, MAX_SHOCKS);
  const smokes = Math.min(view.smokes.length, MAX_SMOKES);
  d.set([cam.x, cam.y, halfH * aspect, halfH], o.uCam);
  d.set([cam.height, view.time, dims.mapW, dims.mapH], o.uCam2);
  d.set([cam.viewHeight / Math.max(1, dims.height), 0, lights, shocks], o.uCam3);
  const sky = view.sky;
  d.set([sky.sunDir[0], sky.sunDir[1], sky.sunDir[2], sky.timeOfDay], o.uSunDir);
  d.set([sky.sunColor[0], sky.sunColor[1], sky.sunColor[2], sky.sunSoftness], o.uSunCol);
  d.set([sky.skyColor[0], sky.skyColor[1], sky.skyColor[2], sky.coveredAmbient], o.uSky);
  d.set([sky.groundColor[0], sky.groundColor[1], sky.groundColor[2], sky.aoStrength], o.uGround);
  const fog = view.fog;
  d.set([fog.eyeX, fog.eyeY, fog.eyeZ, fog.enabled], o.uEye);
  d.set([fog.outsideDim, fog.desaturate, fog.cool, fog.focusCos], o.uFog);
  d.set([fog.aim, fog.focusDim, smokes, 0], o.uFog2);
  d.set([sky.windX, sky.windY, sky.gust, sky.heat], o.uEnv);
  let smokeLit = 0;
  for (let i = 0; i < lights; i++) {
    const l = view.lights[i]!;
    d.set([l.x, l.y, l.z, l.radius], o.uLightA + i * 4);
    d.set([l.color[0], l.color[1], l.color[2], l.shadowRow], o.uLightB + i * 4);
    if (l.line) d.set([l.line[0], l.line[1], l.line[2], LINE_LIGHT], o.uLightC + i * 4);
    else d.set([l.coneX, l.coneY, l.coneInner, l.coneOuter], o.uLightC + i * 4);
    // Only the first MAX_SMOKE_LIGHTS may cross smoke (a bit each of the smoke shaders' masks); the rest light it plain.
    const mask = i < MAX_SMOKE_LIGHTS ? (l.smokeMask ?? 0) : 0;
    if (mask !== 0) smokeLit++;
    d.set([l.falloff ?? LIGHT_FALLOFF, mask !== 0 ? 1 : 0, l.smokeGround ?? 0, mask], o.uLightD + i * 4);
  }
  d[o.uSmokeLit] = smokeLit;
  // The clouds that swallow light (darkness): every light's row is cut at them (glsl/occlusion.ts).
  let swallowing = 0;
  for (let i = 0; i < smokes; i++) if (view.smokes[i]!.swallows) swallowing |= 1 << i;
  d[o.uSmokeLit + 1] = swallowing;
  for (let i = 0; i < shocks; i++) {
    const s = view.shocks[i]!;
    d.set([s.x, s.y, s.radius, s.strength], o.uShockA + i * 4);
    // A ring cut down to a fan: the way it points, over the cosine of its half angle (the shock pass tests one dot).
    const fan = s.arc !== undefined && s.angle !== undefined ? 1 / Math.cos(s.arc) : 0;
    d.set([s.width, s.kind, fan * Math.cos(s.angle ?? 0), fan * Math.sin(s.angle ?? 0)], o.uShockB + i * 4);
  }
  for (let i = 0; i < smokes; i++) {
    const s = view.smokes[i]!;
    d.set([s.x, s.y, s.radius, s.density], o.uSmoke + i * 4);
    const f = s.flood;
    if (!f || f.w <= 0 || f.w > FLOOD_MAX_SIDE || f.h > FLOOD_MAX_SIDE) continue;
    d.set([f.x0, f.y0, f.w, f.h], o.uSmokeFloodA + i * 4);
    for (let j = 0; j < f.h; j++) d[o.uSmokeFloodB + i * 16 + j] = f.rows[j] ?? 0;
  }
  const casterList = sky.casters ?? [];
  const casters = Math.min(casterList.length, MAX_CASTERS);
  d.set([casters, 0, 0, 0], o.uWorld);
  for (let i = 0; i < casters; i++) {
    const c = casterList[i]!;
    d.set([c.x, c.y, c.top, c.radius], o.uCasterA + i * 4);
    d.set([c.kind, c.seed, c.crown, c.sway], o.uCasterB + i * 4);
  }
  const grid = casterGrid(cam, aspect);
  d.set(grid, o.uCasterGrid);
  packCasterBins(d, o.uCasterBins, casterList, casters, grid, sky.sunDir, sky.sunSoftness);
  packLightBins(d, o.uLightBins, view.lights, lights, grid);
  const arcs = view.post.arcs ?? [];
  for (let i = 0; i < Math.min(arcs.length, MAX_ARCS); i++) d.set([arcs[i]!.angle, arcs[i]!.amount, 0, 0], o.uArcs + i * 4);
  let carves = 0;
  for (let i = 0; i < smokes; i++) {
    for (const k of view.smokes[i]!.carves ?? []) {
      if (carves >= MAX_CARVES) break;
      d.set([k.ax, k.ay, k.bx, k.by], o.uCarveA + carves * 4);
      d.set([k.radius, i, k.fill, 0], o.uCarveB + carves * 4);
      carves++;
    }
  }
  d.set([carves, 0, 0, 0], o.uCarve);
  const w = view.weather;
  if (w) {
    d.set([w.rain, w.snow, w.mist, w.extinction], o.uWeather);
    d.set([w.wet, w.puddles, w.snowCover, w.sight], o.uWeather2);
    d.set([w.dust, w.blowingSnow, w.flash, w.storm], o.uWeather3);
    d.set([w.flashDirX, w.flashDirY, w.flashDirZ, w.overcast], o.uWeather4);
    d.set([w.mistDriftX, w.mistDriftY, w.sandDriftX, w.sandDriftY], o.uWeather5);
  } else d[o.uWeather2 + 3] = EYE_SIGHT_LIMIT;
  // Heat melting the snow (the fix round): the clock as the melt map stores it (less its rebased part).
  const melt = view.melt;
  // ... and what an area left on the ground (surfaces: frost, standing water): their own clock, and whether any lies.
  if (melt) d.set([melt.clock - meltBase(melt.clock), melt.any ? 1 : 0, melt.frostClock ?? 0, melt.frostAny ? 1 : 0], o.uMelt);
  // The eye's own view (the mortar's targeting view), or none.
  const v = fog.view;
  if (v) d.set([v.x, v.y, v.halfWidth, v.halfHeight], o.uEyeView);
  else d.fill(0, o.uEyeView, o.uEyeView + 4);
}
