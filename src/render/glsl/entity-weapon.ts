/**
 * The weapons (soldier track; the model atlas, P7b): today's Carbine,
 * Scattergun, Longshot, Sidearm, Knife and the three grenades, drawn from above
 * as flat parts at the gun's height in the weapon frame (x along the barrel
 * from the firing hand's grip, y to the right) — the numbers match
 * client/rig/holds.ts. They are custom parts 1–8 of the model atlas now
 * (render/glsl/model-custom.ts, client/looks/model-legacy.ts): the soldier
 * shader draws whatever model is in hand with drawModel (render/glsl/model.ts),
 * and the `model` entity shader (entity-model.ts) draws a weapon on the floor.
 *
 * weaponGlsl() = the old colours, the model loop built for the hands (MODEL_HELD)
 * and drawHeld (what the off hand holds) — with the legacy looks and the
 * custom-part dispatch only in the soldier program that draws custom parts;
 * the soldier shader draws what is in hand with the loop (entity-soldier-kit.ts
 * drawCarried). modelLoop() is the full loop, for the `model` shaders.
 */
import { MODEL_GLSL } from "./model";
import { MODEL_CUSTOM } from "./model-custom";

/** The old weapons' colours (the off hand's grenade pin reads W_STEEL too: every model program has them). */
export const WEAPON_COLOURS = /* glsl */ `
const vec3 W_BLACK = vec3(0.03, 0.032, 0.035);
const vec3 W_METAL = vec3(0.075, 0.08, 0.085);
const vec3 W_STEEL = vec3(0.5, 0.52, 0.55);
const vec3 W_TAN = vec3(0.4, 0.31, 0.19);
const vec3 W_WOOD = vec3(0.34, 0.16, 0.06);
const vec3 W_OLIVE = vec3(0.17, 0.2, 0.1);
`;

/** The legacy looks' hand-written GLSL (custom parts 1–8), for the programs that draw custom parts. */
export const WEAPON_LEGACY = /* glsl */ `

/** Rounded bar from x0 to x1 (half-width w0 at x0 tapering to w1), across y centred on y0; x: distance, yz: normal xy. */
vec3 bar(vec2 q, float x0, float x1, float w0, float w1, float y0) {
  float t = clamp((q.x - x0) / max(x1 - x0, 1e-4), 0.0, 1.0);
  float w = mix(w0, w1, t);
  vec2 p = vec2(q.x - (x0 + x1) * 0.5, q.y - y0);
  float d = sdRoundBox(p, vec2((x1 - x0) * 0.5, w), min(w, 0.012));
  float across = clamp(p.y / max(w, 1e-4), -1.0, 1.0);
  float ends = clamp((abs(p.x) - (x1 - x0) * 0.5 + 0.012) / 0.012, 0.0, 1.0) * sign(p.x);
  return vec3(d, across * 0.9, ends * 0.6);
}

/** Lay one flat weapon part: bar result b, at height z, in the weapon frame turned by yaw. */
void wpart(inout Surf s, vec3 b, float z, float yaw, float px, vec3 alb, vec3 emi, float spec, float gloss) {
  edge(b.x);
  float a = cover(b.x, px);
  if (a <= 0.002) return;
  vec3 n = normalize(vec3(b.z, b.y, 1.0));
  float c = cos(yaw);
  float sn = sin(yaw);
  lay(s, a, z, normalize(vec3(c * n.x - sn * n.y, sn * n.x + c * n.y, n.z)), alb, emi, spec, gloss);
}

/** The weapon frame at the ray: (x along, y right) at the barrel's height, with pitch. z: the bore height there. */
vec2 weaponLocal(vec3 o, float yaw, float pitch, float bore, out float z) {
  z = o.z + bore;
  vec2 q = flatAt(z, o.xy, yaw);
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    float x = q.x / max(cos(pitch), 0.2);
    z = o.z + bore + x * sin(pitch);
    q = flatAt(z, o.xy, yaw);
  }
  q.x /= max(cos(pitch), 0.2);
  return q;
}

void drawCarbine(inout Surf s, vec2 q, float z, float yaw, float px, float action, float light) {
  wpart(s, bar(q, -0.31, -0.14, 0.036, 0.024, 0.0), z - 0.005, yaw, px, W_BLACK * 1.5, vec3(0.0), 0.2, 16.0);
  wpart(s, bar(q, -0.15, 0.13, 0.017, 0.017, 0.0), z + 0.012, yaw, px, W_BLACK, vec3(0.0), 0.5, 40.0);
  wpart(s, bar(q, 0.13, 0.37, 0.022, 0.02, 0.0), z + 0.004, yaw, px, W_TAN * 0.9, vec3(0.0), 0.25, 18.0);
  wpart(s, bar(q, 0.37, 0.5, 0.008, 0.008, 0.0), z, yaw, px, W_METAL, vec3(0.0), 0.7, 50.0);
  wpart(s, bar(q, 0.49, 0.535, 0.013, 0.013, 0.0), z, yaw, px, W_BLACK, vec3(0.0), 0.6, 40.0);
  // Charging handle (pulled back while the bolt is worked), ejection port, red-dot sight with a glinting lens.
  wpart(s, bar(q, -0.1 - action * 0.06, -0.075 - action * 0.06, 0.03, 0.03, 0.0), z + 0.02, yaw, px, W_BLACK, vec3(0.0), 0.5, 40.0);
  wpart(s, bar(q, 0.05, 0.1, 0.006, 0.006, 0.014), z + 0.022, yaw, px, W_STEEL * 0.4, vec3(0.0), 0.8, 60.0);
  wpart(s, bar(q, -0.02, 0.06, 0.016, 0.016, 0.0), z + 0.04, yaw, px, W_BLACK, vec3(0.0), 0.6, 50.0);
  float lens = cover(length(q - vec2(0.055, 0.0)) - 0.009, px);
  lay(s, lens, z + 0.045, vec3(0.0, 0.0, 1.0), vec3(0.1, 0.02, 0.02), vec3(0.9, 0.08, 0.05) * 0.25, 1.5, 120.0);
  // Weapon light on the left of the handguard.
  wpart(s, bar(q, 0.27, 0.34, 0.012, 0.012, -0.03), z + 0.008, yaw, px, W_BLACK, vec3(0.0), 0.5, 40.0);
  float bulb = cover(length(q - vec2(0.345, -0.03)) - 0.01, px);
  lay(s, bulb * light, z + 0.02, vec3(0.0, 0.0, 1.0), vec3(0.8), vec3(3.0, 2.8, 2.2) * light, 0.5, 20.0);
}

void drawScattergun(inout Surf s, vec2 q, float z, float yaw, float px, float action) {
  float pump = action * 0.09;
  wpart(s, bar(q, -0.34, -0.1, 0.034, 0.022, 0.0), z - 0.006, yaw, px, W_WOOD, vec3(0.0), 0.35, 22.0);
  wpart(s, bar(q, -0.11, 0.14, 0.021, 0.021, 0.0), z + 0.01, yaw, px, W_METAL, vec3(0.0), 0.6, 50.0);
  wpart(s, bar(q, 0.12, 0.63, 0.011, 0.011, 0.004), z + 0.004, yaw, px, W_METAL, vec3(0.0), 0.7, 60.0);
  wpart(s, bar(q, 0.3, 0.6, 0.009, 0.009, -0.009), z - 0.004, yaw, px, W_BLACK, vec3(0.0), 0.5, 40.0);
  vec3 p = bar(q, 0.18 - pump, 0.37 - pump, 0.027, 0.027, -0.002);
  float grooves = smoothstep(0.3, 0.5, abs(fract((q.x + pump) * 45.0) - 0.5));
  wpart(s, p, z + 0.006, yaw, px, W_WOOD * (0.75 + 0.35 * grooves), vec3(0.0), 0.3, 20.0);
  wpart(s, bar(q, 0.04, 0.09, 0.006, 0.006, 0.016), z + 0.024, yaw, px, W_STEEL * 0.35, vec3(0.0), 0.8, 60.0);
}

void drawLongshot(inout Surf s, vec2 q, float z, float yaw, float px, float action, float light) {
  wpart(s, bar(q, -0.37, -0.07, 0.038, 0.024, 0.0), z - 0.006, yaw, px, W_OLIVE, vec3(0.0), 0.25, 18.0);
  wpart(s, bar(q, -0.08, 0.16, 0.019, 0.019, 0.0), z + 0.008, yaw, px, W_METAL, vec3(0.0), 0.6, 50.0);
  wpart(s, bar(q, 0.14, 0.3, 0.021, 0.018, 0.0), z + 0.002, yaw, px, W_OLIVE * 0.9, vec3(0.0), 0.25, 18.0);
  wpart(s, bar(q, 0.3, 0.8, 0.009, 0.008, 0.0), z, yaw, px, W_METAL, vec3(0.0), 0.7, 60.0);
  wpart(s, bar(q, 0.75, 0.81, 0.016, 0.016, 0.0), z, yaw, px, W_BLACK, vec3(0.0), 0.6, 40.0);
  // Bolt handle out to the right (back while the bolt is worked).
  float bx = 0.02 - action * 0.09;
  wpart(s, bar(q, bx - 0.008, bx + 0.008, 0.035, 0.035, 0.04), z + 0.012, yaw, px, W_METAL, vec3(0.0), 0.7, 60.0);
  float knob = cover(length(q - vec2(bx, 0.078)) - 0.013, px);
  lay(s, knob, z + 0.02, vec3(0.0, 0.0, 1.0), W_BLACK, vec3(0.0), 0.8, 60.0);
  // The scope: eyepiece, tube, objective bell and a lens that catches the light.
  wpart(s, bar(q, -0.09, -0.03, 0.024, 0.024, 0.0), z + 0.05, yaw, px, W_BLACK, vec3(0.0), 0.7, 60.0);
  wpart(s, bar(q, -0.04, 0.2, 0.017, 0.017, 0.0), z + 0.055, yaw, px, W_BLACK, vec3(0.0), 0.7, 70.0);
  wpart(s, bar(q, 0.19, 0.28, 0.021, 0.029, 0.0), z + 0.055, yaw, px, W_BLACK, vec3(0.0), 0.7, 70.0);
  float glass = cover(sdBox(q - vec2(0.279, 0.0), vec2(0.004, 0.024)), px);
  lay(s, glass, z + 0.06, normalize(vec3(cos(yaw), sin(yaw), 1.0)), vec3(0.05, 0.1, 0.12), vec3(0.08, 0.16, 0.2), 2.0, 160.0);
  float bulb = cover(length(q - vec2(0.3, -0.03)) - 0.01, px);
  lay(s, bulb * light, z + 0.02, vec3(0.0, 0.0, 1.0), vec3(0.8), vec3(3.0, 2.8, 2.2) * light, 0.5, 20.0);
}

void drawSidearm(inout Surf s, vec2 q, float z, float yaw, float px, float action, float light) {
  float slide = action * 0.045;
  wpart(s, bar(q, -0.035 - slide, 0.165 - slide, 0.014, 0.014, 0.0), z + 0.008, yaw, px, W_BLACK, vec3(0.0), 0.6, 50.0);
  wpart(s, bar(q, 0.12 - slide, 0.16 - slide, 0.005, 0.005, 0.0), z + 0.016, yaw, px, W_METAL, vec3(0.0), 0.5, 40.0);
  float bulb = cover(length(q - vec2(0.13, 0.0)) - 0.008, px);
  lay(s, bulb * light, z - 0.01, vec3(0.0, 0.0, 1.0), vec3(0.8), vec3(3.0, 2.8, 2.2) * light, 0.5, 20.0);
}

void drawKnife(inout Surf s, vec2 q, float z, float yaw, float px) {
  wpart(s, bar(q, -0.11, -0.005, 0.013, 0.015, 0.0), z, yaw, px, W_BLACK, vec3(0.0), 0.3, 20.0);
  wpart(s, bar(q, -0.01, 0.006, 0.026, 0.026, 0.0), z + 0.004, yaw, px, W_METAL, vec3(0.0), 0.7, 50.0);
  // A clip-point blade: straight edge on the right, the spine sweeping down to the tip.
  vec2 p = q - vec2(0.0, 0.0);
  float len = 0.2;
  float t = clamp(p.x / len, 0.0, 1.0);
  float hw = 0.016 * (1.0 - t * t);
  float d = max(max(abs(p.y + 0.003 * t) - hw, -p.x), p.x - len);
  float a = cover(d, px);
  float edge = smoothstep(hw * 0.3, hw, p.y);
  lay(s, a, z + 0.004, normalize(vec3(0.0, clamp(p.y / max(hw, 1e-3), -1.0, 1.0) * 0.5, 1.0)), mix(W_STEEL, W_STEEL * 1.6, edge), vec3(0.0), 1.6, 110.0);
}

void drawGrenade(inout Surf s, int kind, vec3 c, float yaw, float px) {
  if (kind == 6) {
    Hit h = sphere(c, 0.036, px);
    float seg = smoothstep(0.35, 0.5, abs(fract(atan(h.q.y, h.q.x) * 1.9) - 0.5));
    layHit(s, h, vec3(0.2, 0.24, 0.12) * (0.7 + 0.3 * seg), vec3(0.0), 0.4, 30.0);
    Hit lever = tube(c + vec3(0.0, 0.0, 0.03), c + vec3(yawFwd(yaw).xy * -0.045, 0.02), 0.009, 0.007, px);
    layHit(s, lever, W_STEEL * 0.6, vec3(0.0), 0.8, 60.0);
    return;
  }
  vec3 f = yawFwd(yaw);
  float r = kind == 8 ? 0.032 : 0.027;
  Hit body = tube(c - f * 0.05, c + f * 0.05, r, r, px);
  vec3 col = kind == 7 ? vec3(0.42, 0.44, 0.45) : vec3(0.22, 0.25, 0.2);
  if (kind == 8) col = mix(col, vec3(0.7, 0.55, 0.1), step(0.75, body.s));
  if (kind == 7) col *= 0.75 + 0.25 * step(0.5, fract(body.s * 5.0));
  layHit(s, body, col, vec3(0.0), 0.5, 40.0);
  Hit cap = sphere(c + f * 0.055 + vec3(0.0, 0.0, 0.01), 0.014, px);
  layHit(s, cap, W_STEEL * 0.5, vec3(0.0), 0.8, 60.0);
}
`;

/**
 * The model loop for the `model` entity shader: every primitive met in full (solid parts in 3D), every finish's
 * texture. Needs SOLDIER_PRELUDE before it. `custom`: with the custom parts (the legacy looks, render/glsl/model.ts
 * drawCustom): only the `model-custom` program has them (FXC, ANGLE's D3D compiler, took twice as long with them in
 * every model program, and no shipped item is drawn with one: client/looks/model-custom.ts). `paged`: the loop
 * follows a model through the pages of the atlas (MODEL_PAGES: a model of more than PAGE_PARTS parts) — the
 * `model-paged` program alone: turning the page costs every part of every model a little (measured: 5–9 % of the
 * models' draws on Vulkan), so the models of one page, all but the largest, are drawn by a loop that never does.
 */
export function modelLoop(custom: boolean, paged = false): string {
  return /* glsl */ `${WEAPON_COLOURS}
${custom ? `#define MODEL_CUSTOM_PARTS\n${WEAPON_LEGACY}\n${MODEL_CUSTOM}` : ""}
${paged ? "#define MODEL_PAGES" : ""}
${MODEL_GLSL}`;
}

/**
 * What the soldier shader includes: the loop built lean (MODEL_HELD — solid parts met as their impostors, no fine
 * noise: the full code would cost the whole soldier program registers, and from above a held gun's parts are their
 * footprints), and what the off hand holds. `custom`: with the custom parts (the `soldier-custom` program only).
 */
export function weaponGlsl(custom: boolean): string {
  return /* glsl */ `${WEAPON_COLOURS}
${custom ? `#define MODEL_CUSTOM_PARTS\n${WEAPON_LEGACY}\n${MODEL_CUSTOM}` : ""}
#define MODEL_HELD
${MODEL_GLSL}

/** What the off hand holds (what: MAG_STATE — 1 the model's magazine, 3 a shell, 4 a pin). */
void drawHeld(inout Surf s, int row, float what, vec3 hand, float yaw, float px) { drawHeldModel(s, row, what, hand, yaw, px); }
`;
}
