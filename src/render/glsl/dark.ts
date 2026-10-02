/**
 * Darkness as a volume (light and shadow; render/dark.ts draws it, the frame's clouds that carry a `dark` view): a low
 * dome of black over a cloud that swallows light — the cloud's own disc, density, flood and holes, as the frame block
 * has them for sight and the veil (uSmoke, uSmokeFlood, uCarve), so what the picture hides is what the sim hides.
 *
 * It is drawn as DARK_SLICES horizontal sheets stacked up the dome, each a quad over the cloud's square at its height,
 * depth-tested against the scene and the bodies and blended over what is there: each sheet takes away the light under
 * it (1 − exp(−DARK_K · density · its thickness)), so its heart is black whatever shines there — the sun, a lamp, a
 * fire, a picture lifted at night — and its rim is where it shows: seen from above the sheets part with the
 * perspective, each with its own lumps and tendrils, and the ground is read through fewer and fewer of them.
 *
 *  - **Depth**: the sheets' lumps differ and turn at different rates; the upper ones are smaller (a dome: the sphere
 *    of its radius, cut off DARK_TOP up) and give back a little of the sun and the sky in veins over their crests
 *    (its tint: an albedo — never a lamp's light) plus the faintest glow of their own (its look's `veins`: what is
 *    left of them on a moonless night), so it reads as a body of black with a surface, not as a hole in the picture.
 *  - **Tendrils**: fingers of it reach out past its rim along the ground, each hooked its own way, swaying, crawling
 *    slowly round it and breathing; only the lowest sheets carry them, the lowest the longest.
 *  - **The edge that eats the light**: on the lowest sheet, past the rim, the light is dimmed in streaks that run in
 *    toward it (the lights' own rows end a little way into it: glsl/occlusion.ts).
 *  - **Where it does not reach**: past a wall — its flood, thinning to nothing at the far face of the wall it stops
 *    at: the sheets above a wall's top lie over the top (a tile it does not flood beside one it does), the ones below
 *    are inside the wall, unseen; a wall or a block it lies on both sides of (a pillar, a stack, a block standing in
 *    it: DARK_SPAN tiles across at most) is under it whole, as far up its dome as it stands —, in the holes a searing
 *    light burns through it — their rims ragged and glowing while they are fresh — and, thinner, round the local eye
 *    (the veil's bubble: you see yourself and what is right by you).
 *
 * Per cloud (uniforms): uDarkA its index in uSmoke, its seed, its age (s), the ground under it (m) · uDarkB its tint
 * (albedo), how far its tendrils reach (a share of its radius) · uDarkC the glow of a burning rim (HDR), how far its
 * halo reaches (a share of its radius) · uDarkD how much its halo dims, how fast its tendrils crawl, its veins' own
 * glow (in the sun's units), 0.
 */
import { VEIL } from "../../client/smoke-veil";
import { HEADER, NOISE, WORLD } from "./common";
import { SMOKE_FLOOD } from "./smoke-flood";

/**
 * Sheets up the dome; how high it stands — DARK_TOP m at most, never more than DARK_RISE of its radius as it is (it
 * is a sphere of that radius, cut off there: a sheet `z` up is √(1 − (z / radius)²) of it wide); its optical depth a
 * metre at full density; and how far past the cloud's radius a sheet's quad reaches (a share of it).
 */
export const DARK_SLICES = 6;
export const DARK_TOP = 3.6;
export const DARK_RISE = 0.72;
export const DARK_K = 3.4;
export const DARK_REACH = 1.6;
/** A burnt hole's soft rim (m): half open at its radius. */
export const DARK_HOLE_EDGE = 0.4;
/** Tendrils round its rim, and how long the longest is from its root (DARK_TENDRIL_ROOT of its radius), × its look's `tendrils`. */
export const DARK_TENDRILS = 13;
export const DARK_TENDRIL_REACH = 3.6;
export const DARK_TENDRIL_ROOT = 0.88;
/** How far a sheet's flood is carried over a tile it does not fill (m: a wall's top, one tile across). */
export const DARK_OVER = 1;
/**
 * A wall or a block the darkness lies on both sides of is under it whole: one this many tiles across at most, and
 * this much higher than the ground under the darkness at least (m: nothing stands on it — what a cloud does not
 * flood over, sim/areas/flood.ts WALL_TOP).
 */
export const DARK_SPAN = 3;
export const DARK_BLOCK = 2;

const f = (v: number): string => v.toFixed(4);

export const DARK_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
uniform vec4 uDarkA;
out vec3 vWorld;
flat out float vH;
flat out float vTop;
void main() {
  vec4 S = uSmoke[int(uDarkA.x + 0.5)];
  float R = max(S.z, 0.05);
  float h = (float(gl_InstanceID) + 0.5) / ${DARK_SLICES}.0;
  float top = min(${f(DARK_TOP)}, R * ${f(DARK_RISE)});
  vec3 w = vec3(S.xy + aCorner * R * ${f(DARK_REACH)}, uDarkA.w + h * top);
  vWorld = w;
  vH = h;
  vTop = top;
  gl_Position = projectWorld(w.xy, w.z);
}
`;

export const DARK_FS = /* glsl */ `${HEADER}
${WORLD}
${NOISE}
${SMOKE_FLOOD}
#define DARK_TENDRILS ${DARK_TENDRILS}
#define DARK_TENDRIL_REACH ${f(DARK_TENDRIL_REACH)}
in vec3 vWorld;
flat in float vH;
flat in float vTop;
uniform vec4 uDarkA;
uniform vec4 uDarkB;
uniform vec4 uDarkC;
uniform vec4 uDarkD;
out vec4 outColor;

/** Noise round the circle of directions (\`u\` 0..1 once round, \`k\` features a turn) and along \`v\`: no seam where the angle wraps. */
float ringNoise(float u, float k, float v) {
  float a = vnoise(vec2(u * k, v));
  float b = vnoise(vec2((u - 1.0) * k, v));
  return mix(a, b, smoothstep(0.7, 1.0, u));
}

/** A wall or a block stands on tile t, and cloud \`i\` does not flood it. */
bool darkBlock(int i, ivec2 t) {
  return !floodTile(i, t) && heightAt(t) >= uDarkA.w + ${f(DARK_BLOCK)};
}

/** Along \`dir\` from tile t, over walls and blocks only: cloud \`i\`'s flood within DARK_SPAN tiles. */
bool darkBeside(int i, ivec2 t, ivec2 dir) {
  for (int k = 1; k <= ${DARK_SPAN} + LOOP_ZERO; k++) {
    ivec2 u = t + dir * k;
    if (floodTile(i, u)) return true;
    if (heightAt(u) < uDarkA.w + ${f(DARK_BLOCK)}) return false;
  }
  return false;
}

/**
 * How much of cloud \`i\` is over p: where it floods, over the tile beside it that it does not (a wall's top, to its
 * far face), and over the whole of a wall or a block it lies on both sides of.
 */
float darkAt(int i, vec2 p) {
  float o = ${f(DARK_OVER)};
  float side = max(max(floodAt(i, p + vec2(o, 0.0)), floodAt(i, p - vec2(o, 0.0))), max(floodAt(i, p + vec2(0.0, o)), floodAt(i, p - vec2(0.0, o))));
  float most = max(floodAt(i, p), side);
  if (most > 0.999) return most;
  ivec2 t = ivec2(floor(p));
  if (!darkBlock(i, t)) return most;
  bool across = (darkBeside(i, t, ivec2(1, 0)) && darkBeside(i, t, ivec2(-1, 0))) || (darkBeside(i, t, ivec2(0, 1)) && darkBeside(i, t, ivec2(0, -1)));
  return across ? 1.0 : most;
}

void main() {
  int cloud = int(uDarkA.x + 0.5);
  vec4 S = uSmoke[cloud];
  float R = max(S.z, 0.05);
  float dens = clamp(S.w, 0.0, 1.0);
  vec2 p = vWorld.xy;
  vec2 v = p - S.xy;
  float r = length(v) / R;
  bool low = vH < ${f(1 / DARK_SLICES)};
  // Past its tendrils and (on the lowest sheet) its halo: nothing.
  if (r > 1.0 + max(uDarkB.w * DARK_TENDRIL_REACH, low ? uDarkC.w : 0.0) + 0.05 || dens <= 0.002) discard;
  float t = TIME;
  float seed = uDarkA.y;
  float ang = atan(v.y, v.x);
  float turn = ang / TAU + 0.5;
  // Its body: each sheet its own slice of a field of fine wisps, turning slowly round its heart (the upper ones
  // slower), warped into curls — a feathered edge, not a lump's.
  vec2 q = rot2(t * 0.045 * (1.0 - 0.6 * vH) + seed * 6.2832) * v * 0.5 + vec2(vH * 1.7, -vH * 1.1) + seed * 13.0;
  vec2 warp = vec2(vnoise(q + vec2(t * 0.06, 3.1)), vnoise(q * 1.3 + vec2(7.7, -t * 0.05))) - 0.5;
  float n = vnoise(q * 2.1 + warp * 2.6) * 0.55 + vnoise(q * 5.3 - warp * 1.9 + 9.3) * 0.45;
  // A dome: the sheet's own disc is the sphere's at its height.
  float hz = vH * vTop / R;
  float dome = sqrt(max(1.0 - hz * hz, 0.0));
  float edge = r / max(dome, 0.05) + (0.5 - n) * 0.16 + warp.x * 0.07;
  float body = 1.0 - smoothstep(0.86, 1.0, edge);
  // Its tendrils: fingers out of its rim along the ground — thick where they leave it, drawn out to a point, each
  // hooked its own way and swaying, crawling round it and breathing — on the lowest sheets only, shorter on each one
  // up (a root rising into its body, not a comb of copies).
  float tend = 0.0;
  float reachK = uDarkB.w * max(1.0 - 2.2 * vH, 0.0);
  float root = dome * ${f(DARK_TENDRIL_ROOT)};
  // They wander: past the rim the ground they are drawn over is carried off its place by the field's own curls, more
  // the further out (each sheet's a little differently: a wisp, not a spike).
  vec2 vt = v + warp * R * 0.42 * smoothstep(0.8, 1.3, r);
  float rt = length(vt) / R;
  float angT = atan(vt.y, vt.x);
  for (int i = 0; i < DARK_TENDRILS + LOOP_ZERO; i++) {
    float fi = float(i);
    vec2 h = hash2(ivec2(i * 7 + 3, int(seed * 977.0) + 11));
    float len = reachK * (1.0 + (DARK_TENDRIL_REACH - 1.0) * h.x) * (0.8 + 0.2 * sin(t * 0.33 + fi * 1.7));
    float sx = (rt - root) / max(len, 1e-3);
    if (sx <= 0.0 || sx >= 1.0) continue;
    // Off its own line: the hook (up to 0.8 of its length aside at its tip) and the sway are lengths, not angles.
    float aside = ((h.y - 0.5) * 1.6 * sx * sx + 0.3 * sin(t * 0.5 + fi * 2.1 + sx * 3.0) * sx) * len;
    float a = (fi + 0.8 * h.y) * (TAU / float(DARK_TENDRILS)) + t * uDarkD.y * (0.6 + 0.8 * h.x) + aside / max(rt, 0.5);
    float da = angT - a;
    da -= TAU * floor(da / TAU + 0.5);
    float taper = 1.0 - sx;
    float w = mix(0.034, 0.07 + 0.04 * h.y, taper * sqrt(taper));
    float d = abs(da) * rt + (n - 0.5) * 0.06 * (0.4 + sx);
    tend = max(tend, (1.0 - smoothstep(w * 0.15, w, d)) * taper * (0.4 + 0.6 * taper));
  }
  float across = max(body, tend);
  // Only where it floods (and over the top of the wall it stops at), less the holes a searing light burnt through it
  // (ragged, glowing while they are fresh), and thinner round the local eye.
  float here = dens * darkAt(cloud, p);
  float open = 0.0;
  float hot = 0.0;
  vec2 hp = p + warp * 0.55;
  for (int k = 0; k < min(int(uCarve.x), MAX_CARVES) + LOOP_ZERO; k++) {
    vec4 B = uCarveB[k];
    if (int(B.y + 0.5) != cloud || B.x <= 0.0) continue;
    float o = clamp((B.x - length(hp - uCarveA[k].xy)) / ${f(DARK_HOLE_EDGE)} + 0.5, 0.0, 1.0);
    open = max(open, o);
    hot = max(hot, o * (1.0 - o) * 4.0 * (1.0 - B.z));
  }
  float bubble = 1.0 - ${f(VEIL.bubble.thin)} * uEye.w * (1.0 - smoothstep(${f(VEIL.bubble.inner)}, ${f(VEIL.bubble.outer)}, length(p - uEye.xy)));
  float rho = here * across * (1.0 - open) * bubble;
  float a = 1.0 - exp(-${f(DARK_K)} * rho * vTop / ${DARK_SLICES}.0);
  // The edge that eats the light: past the rim, on the ground, the light dimmed in streaks that run in toward it.
  if (low) {
    float run = ringNoise(turn, 46.0, r * 1.6 + t * 0.2 + seed * 3.0) * 0.6 + ringNoise(turn, 17.0, r * 0.9 + t * 0.13 + seed * 7.0) * 0.4;
    float halo = (1.0 - smoothstep(0.8, 1.0 + uDarkC.w, r)) * uDarkD.x * here * (1.0 - open) * (0.25 + 0.75 * smoothstep(0.3, 0.75, run));
    a = max(a, halo);
  }
  if (a <= 0.003 && hot <= 0.003) discard;
  // What little of the sun and the sky its surface gives back (no lamp lights it), and the faint glow of its own:
  // veins of it over the crests, more on the upper sheets, none in its depths.
  float vein = 1.0 - abs(2.0 * vnoise(q * 3.1 + warp * 3.4 + vec2(t * 0.03, 0.0)) - 1.0);
  float crest = smoothstep(0.45, 0.9, n) * 0.6 + vein * vein * vein * 1.3;
  float face = clamp(0.5 + (n - vnoise(q * 2.1 + warp * 2.6 + uSunDir.xy * 0.2)) * 3.4, 0.0, 1.0);
  vec3 lit = uSky.rgb + uSunCol.rgb * max(uSunDir.z, 0.0) * (0.25 + 0.75 * face) + uDarkD.z;
  vec3 col = uDarkB.rgb * lit * (0.15 + 0.85 * vH) * (0.25 + crest);
  // A hole's burning rim (the upper sheets carry it: it is seen from above).
  vec3 ember = uDarkC.rgb * hot * here * across * vH * vH * (0.5 + n);
  outColor = vec4(col * a + ember, a);
}
`;
