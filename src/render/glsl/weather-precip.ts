/**
 * Rain and its splashes (weather round), drawn by render/weather.ts as
 * instanced quads with no per-drop data: each instance hashes its own drop
 * from its index and the cycle it is in, so thousands of them cost the CPU
 * nothing and the pattern never repeats.
 *
 * - **Drops** fall through a box of air round the camera's view (RAIN_TOP
 *   high), slanted by the wind (uEnv.xy) they drift on, each at its own
 *   speed. The camera looks straight down in perspective, so a falling drop
 *   runs toward the view's centre as it falls away from the camera: each
 *   streak is the drop's path over one exposure, projected — long and
 *   radial toward the screen's edges, a dot straight below the camera,
 *   bigger and softer close to the lens. A drop is gone when it reaches a
 *   roof (covered tiles: it falls onto the roof, drawn faintly, never under
 *   it) or the ground of its tile (a crate's top, a wall's); the depth buffer
 *   hides it behind walls.
 *   It shines with the sky it refracts, a little sun, the lamps near it and
 *   the lightning — each lamp, flashlight or flash only where its light
 *   reaches past the walls (its occlusion row: glsl/light-rows.ts), so a
 *   flashlight aimed at a wall lights no drop, flake or splash beyond it.
 * - **Splashes**: each instance lands somewhere in view once per cycle — on
 *   the ground a fleck and a faint crown of spray, gone in a blink; on
 *   standing water only the spray jumping from it (the rings are the water's
 *   own: glsl/weather-surface.ts rainRipples). On a roof over a covered
 *   tile, never under it; on a crate's top at its height.
 *
 * Both blend premultiplied over the lit particles (render/renderer.ts).
 */
import { COVERED_ROOF_HEIGHT, TILE_FLAG } from "../../sim/map-types";
import { OCC_ANGLES } from "../occlusion-layout";
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHT_ROWS } from "./light-rows";
import { PUDDLE_BASIN } from "./weather-surface";

/** How high the rain box reaches (m): drops above it would fill the lens. */
export const RAIN_TOP = 11;

/** What a drop and a splash share: the box round the view, the hashes, and the light at a point. */
export const PRECIP_COMMON = /* glsl */ `
#define ROOF_H ${COVERED_ROOF_HEIGHT.toFixed(3)}
#define FLAG_COVERED ${TILE_FLAG.Covered}
#define OCC_ANGLES ${OCC_ANGLES.toFixed(1)}
${LIGHT_ROWS}
layout(location = 0) in vec2 aCorner;
/** The floor area the box covers round the camera (m): a little more than the view. */
uniform vec2 uBox;

/** A point of the unit square, wrapped into the box round the camera: fixed in the world as the camera moves. */
vec2 inBox(vec2 u) { return uCam.xy + (fract(u - uCam.xy / uBox) - 0.5) * uBox; }

/** Two uniform randoms 0..1 for instance i in cycle k (salted). */
vec2 rnd2(int i, int k, int salt) { return hash2(ivec2(i * 3 + salt, k)); }

/**
 * Is the air at (xy, z) open to the sky: above the ground of its tile, and
 * over a covered one above its roof — the roof is drawn now, faintly (the
 * overhead round's roof layer), and the rain falls onto it, not under it.
 */
bool openAir(vec2 xy, float z) {
  Tile t = tileAt(ivec2(floor(xy)));
  return z >= t.height && ((t.flags & FLAG_COVERED) == 0 || z >= ROOF_H);
}

/**
 * Light reaching a drop at p: the sky it refracts, a little sun, the lamps near it — each only where its light gets
 * past the walls (lightShadow: its occlusion row, as the floor under the drop is lit) — the lightning.
 */
vec3 precipLight(vec3 p) {
  vec3 c = uSky.rgb * 1.35 + uGround.rgb * 0.35 + uSunCol.rgb * max(uSunDir.z, 0.0) * 0.22;
  int n = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(p.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= n) break;
    vec3 d = lightFrom(i, p) - p;
    float r = length(d);
    float R = lightReach(i);
    if (r > R) continue;
    float u = r / R;
    float fall = (1.0 - u * u) * (1.0 - u * u) / (1.0 + r * r * uLightD[i].x) * coneAt(i, -d / max(r, 1e-4));
    if (fall <= 0.0) continue;
    // Walls and tall blocks stop it (its occlusion row): nothing beyond a wall is lit through it.
    fall *= lightShadow(i, p);
    c += uLightB[i].rgb * fall * 1.6;
  }
  return c + vec3(0.8, 0.86, 1.0) * uWeather3.z * 1.6;
}

/** Collapse the quad (the drop is not there). */
void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }

/** Half the viewport in pixels (x, y). */
vec2 halfPx() { return uCam.zw / uCam3.x; }
`;

export const RAIN_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${PRECIP_COMMON}
#define RAIN_TOP ${RAIN_TOP.toFixed(1)}
/** Seconds of the drop's fall one streak shows (a camera's exposure, a little long so it reads). */
#define EXPOSURE 0.055
/** A drop's width (m) as the lens sees it, and the thinnest streak drawn (px). */
#define DROP_W 0.006
#define MIN_W 1.35
out vec2 vLocal;
out vec3 vLight;
out float vAlpha;

void main() {
  int i = gl_InstanceID;
  vec2 h = rnd2(i, 0, 1);
  float speed = mix(6.4, 9.4, h.x);
  float period = RAIN_TOP / speed;
  float t = TIME / period + h.y;
  float k = floor(t);
  float f = t - k;
  vec2 cell = rnd2(i, int(k), 2);
  float age = f * period;
  float z = RAIN_TOP * (1.0 - f);
  vec2 xy = inBox(cell + uEnv.xy * age / uBox);
  if (!openAir(xy, z) || z > CAM_H - 2.0) { hide(); return; }
  // The streak: where the drop is now (the head) and where it was an exposure ago.
  vec3 vel = vec3(uEnv.xy, -speed);
  vec3 head = vec3(xy, z);
  vec3 tail = head - vel * EXPOSURE;
  vec4 ch = projectWorld(head.xy, head.z);
  vec4 ct = projectWorld(tail.xy, tail.z);
  vec2 res = halfPx();
  vec2 ph = ch.xy * res;
  vec2 pt = ct.xy * res;
  vec2 d = ph - pt;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d / len : vec2(0.0, 1.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float near = CAM_H / max(CAM_H - z, 1.0);
  float w = max(MIN_W, DROP_W * near / uCam3.x);
  float along = aCorner.x * 0.5 + 0.5;
  vec2 p = mix(pt, ph, along) + dir * aCorner.x * w + nrm * aCorner.y * w;
  gl_Position = vec4(p / res, mix(ct.z, ch.z, along), 1.0);
  vLocal = vec2(aCorner.x, aCorner.y);
  vLight = precipLight(head);
  // A long streak spreads the drop's light thinner; drops close to the lens are soft and faint.
  float thin = clamp(3.0 * w / max(len, w), 0.25, 1.0);
  float lens = 1.0 - smoothstep(6.5, CAM_H - 2.0, z);
  vAlpha = uWeather.x * (0.3 + 0.3 * h.x) * thin * lens;
}
`;

export const RAIN_FS = /* glsl */ `${HEADER}
in vec2 vLocal;
in vec3 vLight;
in float vAlpha;
out vec4 outColor;
void main() {
  float across = exp(-vLocal.y * vLocal.y * 2.6);
  float along = smoothstep(-1.0, -0.55, vLocal.x) * (1.0 - smoothstep(0.75, 1.0, vLocal.x)) * (0.6 + 0.4 * smoothstep(-0.4, 0.9, vLocal.x));
  float a = across * along * vAlpha;
  if (a < 0.002) discard;
  outColor = vec4(vLight * a, a);
}
`;

export const SPLASH_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${PRECIP_COMMON}
${PUDDLE_BASIN}
/** How long a splash shows (s) of its cycle, and its size (m). */
#define SPLASH_LIFE 0.3
#define SPLASH_R 0.13
out vec2 vLocal;
out vec3 vLight;
out float vAlpha;
out float vAge;
out float vPuddle;
flat out float vSeed;

void main() {
  int i = gl_InstanceID;
  vec2 h = rnd2(i, 0, 5);
  vSeed = h.y;
  float period = mix(0.45, 0.9, h.x);
  float t = TIME / period + h.y;
  float k = floor(t);
  float age = (t - k) * period;
  if (age > SPLASH_LIFE) { hide(); return; }
  vec2 xy = inBox(rnd2(i, int(k), 6));
  Tile ti = tileAt(ivec2(floor(xy)));
  // Over a covered tile it lands on the roof (drawn faintly: the overhead round), never on the dry floor under it.
  bool roofed = (ti.flags & FLAG_COVERED) != 0;
  float ground = roofed ? max(ti.height, ROOF_H) : ti.height;
  float s = age / SPLASH_LIFE;
  // In the puddles spray jumping from the water; on the ground a fleck of spray, smaller and quicker.
  vPuddle = ground <= 0.0 ? step(0.5, puddleAt(xy, 0.0, 0.85)) : 0.0;
  float r = SPLASH_R * (0.6 + 0.8 * fract(h.y * 5.7)) * mix(0.3, 1.0, vPuddle);
  vec3 c = vec3(xy, ground + 0.012);
  vec2 local = aCorner * r;
  gl_Position = projectWorld(c.xy + local, c.z);
  vLocal = aCorner;
  vAge = s;
  // Neutral light: the drop's own sparkle, not the violet of a golden-hour sky.
  vec3 L = precipLight(c + vec3(0.0, 0.0, 0.3));
  vLight = mix(vec3(dot(L, vec3(0.3, 0.59, 0.11))), L, 0.5);
  vAlpha = uWeather.x * (1.0 - s) * (1.0 - s);
}
`;

export const SPLASH_FS = /* glsl */ `${HEADER}
in vec2 vLocal;
in vec3 vLight;
in float vAlpha;
in float vAge;
in float vPuddle;
flat in float vSeed;
out vec4 outColor;
void main() {
  float r = length(vLocal);
  float a;
  if (vPuddle > 0.5) {
    // On standing water the rings are the water's own (weather-surface.ts): here just the spray jumping from it.
    a = exp(-r * r * 40.0) * (1.0 - smoothstep(0.0, 0.25, vAge)) * 0.8;
  } else {
    // On the ground: a fleck where it struck and a faint crown of spray round it, gone in a blink.
    float crown = exp(-r * r * 90.0) * (1.0 - smoothstep(0.0, 0.3, vAge));
    float R = 0.25 + 0.6 * vAge;
    float spray = exp(-pow((r - R) / 0.09, 2.0)) * (1.0 - vAge) * (0.6 + 0.4 * sin(atan(vLocal.y, vLocal.x) * 5.0 + vSeed * 30.0));
    a = crown * 1.1 + spray * 0.25;
  }
  a *= vAlpha * (1.0 - smoothstep(0.92, 1.0, r));
  if (a < 0.003) discard;
  outColor = vec4(vLight * a, a * 0.6);
}
`;
