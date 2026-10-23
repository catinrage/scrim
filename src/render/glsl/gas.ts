/**
 * A toxic cloud as a volume (the gas round; render/gas.ts draws it, client/systems/area-gas.ts sends it): the smoke
 * veil's way of seeing a cloud (glsl/smoke-veil.ts: a profile across it, a profile up it, only where it floods) made
 * thin — a sickly haze that soldiers and things inside it show through — and drawn as GAS_SLICES horizontal sheets
 * stacked up the cloud, each a grid lying at its height over the cloud's square, depth-tested against the scene and
 * the bodies: a sheet under a soldier's head is hidden by him, the ones over it haze him a little, the ground under
 * the cloud takes the whole column. Seen from above the sheets part with the perspective as a wall's top does, so
 * the cloud stands up off the ground.
 *
 *  - GAS_VS: a sheet's grid corner (the grid is fixed to the world, GAS_CELL m, so the light never swims as the
 *    cloud drifts), lit where it is — the sun where its shadow does not fall (LIGHTING's sunShadow), the sky and the
 *    ground's bounce, and every lamp, flashlight and fire scattered every way (smoke-light.ts slLight: falloff, cone,
 *    wall shadow), so a flashlight's beam draws a lit wedge through it.
 *  - GAS_FS: its density where the fragment is: the cloud's profile across (full to about half its radius, thinning
 *    to nothing at its rim) with the rim curling and fraying on the lumps; up it (heavy, dense low, thinning to a
 *    billowing top); lumps that flow downwind and swirl slowly round its heart, warped into curls; only where it
 *    floods (never in a wall, never past it); its sim density (swelling, thinning over its last seconds — as it thins
 *    it breaks up into wisps). Each sheet adds 1 − exp(−opacity · density · its thickness): thin even at its heart.
 *
 * Per cloud (uniforms): uGasA centre x, y, radius (m), density 0..1 · uGasB the grid's corner x, y, the ground under
 * it (m), its seed · uGasC its colour (albedo), opacity (per m of full-density gas) · uGasD its age (s), how high it
 * reaches (m), how fast it rolls outward (m/s at its rim: a freeze grenade's vapour; the gas 0) and turns (rad/s) ·
 * uGasFloodA / uGasFloodB its
 * flood as the smoke's (glsl/smoke-flood.ts): window x0, y0, w, h (w 0: its whole disc) and 16 rows of tile bits.
 */
import { FLOOD_EDGE } from "../../client/smoke-flood";
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHTING } from "./lighting";

/** Sheets up the cloud, how high it reaches (m), how fast it turns round its heart (rad/s), the grid's cells a side and their size (m). */
export const GAS_SLICES = 5;
export const GAS_TOP = 2.3;
export const GAS_SWIRL = 0.06;
export const GAS_GRID = 30;
export const GAS_CELL = 0.4;

const f = (v: number): string => v.toFixed(4);

export const GAS_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
layout(location = 0) in vec2 aGrid;
uniform vec4 uGasA;
uniform vec4 uGasB;
uniform vec4 uGasD;
out vec3 vWorld;
out vec3 vLight;
flat out float vH;
void main() {
  float k = float(gl_InstanceID);
  float h = (k + 0.5) / ${GAS_SLICES}.0;
  vec3 w = vec3(uGasB.xy + aGrid * ${f(GAS_GRID * GAS_CELL)}, uGasB.z + h * uGasD.y);
  vWorld = w;
  vH = h;
  // Lit where it is; a corner inside a solid is lit nearer the cloud's heart (inside it would be black, and the
  // sheet reaches over the wall only to be cut there).
  vec3 lw = w;
  if (heightAt(ivec2(floor(lw.xy))) > lw.z) lw.xy = mix(lw.xy, uGasA.xy, 0.5);
  if (heightAt(ivec2(floor(lw.xy))) > lw.z) lw.xy = uGasA.xy;
  vec3 up = vec3(0.0, 0.0, 1.0);
  vec3 sun = uSunCol.rgb * sunShadow(lw, up) * (0.45 + 0.4 * max(uSunDir.z, 0.0));
  vec3 lamps = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(lw.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    lamps += slLight(i, lw);
  }
  vLight = sun + ambientLight(lw, up) + glowKnee(lamps);
  gl_Position = projectWorld(w.xy, w.z);
}
`;

export const GAS_FS = /* glsl */ `${HEADER}
${NOISE}
in vec3 vWorld;
in vec3 vLight;
flat in float vH;
uniform vec4 uGasA;
uniform vec4 uGasB;
uniform vec4 uGasC;
uniform vec4 uGasD;
uniform vec4 uGasFloodA;
uniform vec4 uGasFloodB[4];
out vec4 outColor;

/** The cloud fills tile t (no flood: every tile): glsl/smoke-flood.ts floodTile, for this cloud's uniforms. */
float gasTile(ivec2 t) {
  vec4 W = uGasFloodA;
  if (W.z < 0.5) return 1.0;
  ivec2 l = t - ivec2(floor(W.xy + 0.5));
  if (l.x < 0 || l.y < 0 || l.x >= int(W.z + 0.5) || l.y >= int(W.w + 0.5)) return 0.0;
  uint row = uint(uGasFloodB[l.y >> 2][l.y & 3] + 0.5);
  return float((row >> uint(l.x)) & 1u);
}

/** How much of the cloud is at p: its tiles read between their centres, thinning to nothing at a wall's face. */
float gasFlood(vec2 p) {
  if (uGasFloodA.z < 0.5) return 1.0;
  vec2 q = p - 0.5;
  ivec2 t = ivec2(floor(q));
  vec2 fr = q - vec2(t);
  float a = mix(gasTile(t), gasTile(t + ivec2(1, 0)), fr.x);
  float b = mix(gasTile(t + ivec2(0, 1)), gasTile(t + ivec2(1, 1)), fr.x);
  return smoothstep(${f(FLOOD_EDGE.from)}, ${f(FLOOD_EDGE.to)}, mix(a, b, fr.y));
}

void main() {
  vec2 p = vWorld.xy;
  vec2 c = uGasA.xy;
  float R = max(uGasA.z, 0.05);
  float r = length(p - c) / R;
  if (r > 1.3) discard;
  float t = TIME;
  // The lumps drift downwind with the cloud's air and turn slowly round its heart (faster near it), each height its own
  // slice of the field, warped into curls.
  // (By its age, not the clock: turning faster near its heart, a cloud's swirl would wind up into a tight spiral.)
  float turn = uGasD.x * uGasD.w * (1.0 - smoothstep(0.0, 1.1, r)) + uGasB.w * 6.2832;
  // Rolling outward from its heart (frost's vapour; the gas does not): the lumps drift out as it ages.
  vec2 q = c + rot2(turn) * (p - c) / (1.0 + uGasD.z * uGasD.x / R) - uEnv.xy * uGasD.x * 0.3;
  // Each sheet reads the field a little further along (the lumps lean and billow up the cloud) but close enough that
  // they stack into the same folds: sheets read far apart would average into a flat haze.
  vec2 s = q * 0.62 + vec2(vH * 0.55, -vH * 0.4) + uGasB.w * 17.0;
  vec2 warp = vec2(vnoise(s + vec2(t * 0.1, 3.1)), vnoise(s * 1.31 + vec2(7.7, -t * 0.08))) - 0.5;
  float n = vnoise(s * 1.9 + warp * 2.6) * 0.62 + vnoise(s * 4.6 - warp * 1.5 + 9.3) * 0.38;
  // Across: full to about half its radius, the rim curling and fraying with the lumps.
  float edge = r + (0.5 - n) * 0.6 + warp.x * 0.25;
  float across = 1.0 - smoothstep(0.5, 0.97, edge);
  // Up: heavy, dense low, thinning to a billowing top.
  float top = 0.55 + 0.6 * n;
  float up = 1.0 - smoothstep(top * 0.4, top, vH);
  // Dense folds and thin gaps between them; thinning at its end it breaks up into wisps (only the folds are left).
  float dens = clamp(uGasA.w, 0.0, 1.0);
  float lumps = smoothstep(0.38 + 0.25 * (1.0 - dens), 0.72 + 0.15 * (1.0 - dens), n);
  float rho = dens * across * up * mix(0.18, 1.4, lumps);
  if (rho <= 0.002) discard;
  rho *= gasFlood(p);
  float a = 1.0 - exp(-uGasC.w * rho * uGasD.y * ${f(1 / GAS_SLICES)});
  if (a <= 0.002) discard;
  outColor = vec4(uGasC.rgb * vLight * (0.8 + 0.4 * n) * a, a);
}
`;
