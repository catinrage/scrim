/**
 * The per-frame uniform block (std140), laid out for the whole plan. The
 * layout table below is the single source of truth: it generates both the
 * GLSL block and the float offsets packFrame() writes, so they cannot drift.
 * Append new fields at the END of the layout only.
 */
import type { FrameView } from "./frame";

export const MAX_LIGHTS = 16;
export const MAX_SHOCKS = 8;

/** [name, vec4 count, comment]. */
const LAYOUT = [
  ["uCam", 1, "camera centre xy, half view size xy (floor plane, tiles)"],
  ["uCam2", 1, "camera height, time, map width, map height"],
  ["uCam3", 1, "px size (tiles), loop zero, light count, shock count"],
  ["uSunDir", 1, "unit vector toward the sun xyz, time of day (hours)"],
  ["uSunCol", 1, "sun radiance rgb, penumbra softness"],
  ["uSky", 1, "sky ambient rgb, fraction reaching covered floors"],
  ["uGround", 1, "ground bounce rgb, AO strength"],
  ["uEye", 1, "eye xyz (fog of war), fog enabled 0..1"],
  ["uFog", 1, "outside: dim, desaturate, cool; focus cone cos"],
  ["uFog2", 1, "aim angle, focus dim, 0, 0"],
  ["uEnv", 1, "wind xy (m/s), gust 0..1, heat shimmer 0..1"],
  ["uLightA", MAX_LIGHTS, "position xy, height, radius"],
  ["uLightB", MAX_LIGHTS, "colour rgb (HDR), occlusion row (-1 = unshadowed)"],
  ["uLightC", MAX_LIGHTS, "cone dir xy, cos inner, cos outer (<= -1: omni)"],
  ["uShockA", MAX_SHOCKS, "centre xy, radius, strength"],
  ["uShockB", MAX_SHOCKS, "width, kind (0 ring, 1 haze), 0, 0"],
] as const;

type FieldName = (typeof LAYOUT)[number][0];

function offsets(): Record<FieldName, number> {
  const out = {} as Record<FieldName, number>;
  let at = 0;
  for (const [name, count] of LAYOUT) {
    out[name] = at * 4;
    at += count;
  }
  return out;
}

/** Float offset of each field. */
export const UBO_OFFSET: Readonly<Record<FieldName, number>> = offsets();
export const UBO_FLOATS = LAYOUT.reduce((n, [, count]) => n + count * 4, 0);

export const FRAME_BLOCK_GLSL = `#define MAX_LIGHTS ${MAX_LIGHTS}
#define MAX_SHOCKS ${MAX_SHOCKS}
layout(std140) uniform Frame {
${LAYOUT.map(([name, count, note]) => `  vec4 ${name}${count > 1 ? `[${name.startsWith("uLight") ? "MAX_LIGHTS" : "MAX_SHOCKS"}]` : ""}; // ${note}`).join("\n")}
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
  d.set([fog.aim, fog.focusDim, 0, 0], o.uFog2);
  d.set([sky.windX, sky.windY, sky.gust, sky.heat], o.uEnv);
  for (let i = 0; i < lights; i++) {
    const l = view.lights[i]!;
    d.set([l.x, l.y, l.z, l.radius], o.uLightA + i * 4);
    d.set([l.color[0], l.color[1], l.color[2], l.shadowRow], o.uLightB + i * 4);
    d.set([l.coneX, l.coneY, l.coneInner, l.coneOuter], o.uLightC + i * 4);
  }
  for (let i = 0; i < shocks; i++) {
    const s = view.shocks[i]!;
    d.set([s.x, s.y, s.radius, s.strength], o.uShockA + i * 4);
    d.set([s.width, s.kind, 0, 0], o.uShockB + i * 4);
  }
}
