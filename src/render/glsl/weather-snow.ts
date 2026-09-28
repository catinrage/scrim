/**
 * Snowfall (weather round), drawn by render/weather.ts like the rain: an
 * instanced quad per flake, the flake made from its instance index and the
 * cycle it is in (glsl/weather-precip.ts shares the box, the hashes, the
 * roof rule and the light).
 *
 * A flake drifts down slowly (0.6–1.5 m/s) on the wind, nearly at the air's
 * own speed, swirling on its own little circle; it is gone under a roof and
 * when it reaches the ground of its tile. Flakes of every size, at every
 * depth between the ground and just under the camera: the lens is focused on
 * the ground, so flakes near it swell into big soft discs and pass quickly
 * (parallax), far ones are small and sharp. In a gale each is drawn over its
 * motion in one exposure, so a blizzard streaks. Lit like snow: white under
 * the sky, the sun where it shines, the lamps and the lightning.
 */
import { HEADER, NOISE, WORLD } from "./common";
import { PRECIP_COMMON } from "./weather-precip";

/** How high the snow box reaches (m): up to just under the camera, for the near, out-of-focus flakes. */
export const SNOW_TOP = 17.5;

export const SNOW_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${PRECIP_COMMON}
#define SNOW_TOP ${SNOW_TOP.toFixed(1)}
/** Seconds of motion one flake shows (an exposure), and its size range (m across). */
#define EXPOSURE 0.018
#define FLAKE_MIN 0.018
#define FLAKE_MAX 0.042
out vec2 vLocal;
out vec3 vLight;
out float vAlpha;
out float vSoft;
flat out float vStretch;

void main() {
  int i = gl_InstanceID;
  vec2 h = rnd2(i, 0, 11);
  vec2 h2 = rnd2(i, 0, 12);
  // Each flake falls from its own height: most start low, a few up by the lens (the view sees the most air low down).
  vec2 h3 = rnd2(i, 0, 14);
  float top = mix(3.0, SNOW_TOP, pow(h3.x, 1.8));
  float speed = mix(0.6, 1.5, h.x);
  float period = top / speed;
  float t = TIME / period + h.y;
  float k = floor(t);
  float f = t - k;
  float z = top * (1.0 - f);
  float age = f * period;
  vec2 cell = rnd2(i, int(k), 13);
  // Swirl: each flake on its own small circle, its own pace.
  float w = mix(0.6, 1.6, h2.x) * TAU;
  float r = mix(0.05, 0.28, h2.y);
  vec2 swirl = vec2(cos(age * w + h.y * TAU), sin(age * w * 0.83 + h.x * TAU)) * r;
  vec2 xy = inBox(cell + (uEnv.xy * 0.92 * age + swirl) / uBox);
  if (!openAir(xy, z) || z > CAM_H - 1.2) { hide(); return; }
  // Its motion over an exposure: the wind, the fall, the swirl's pace.
  vec3 vel = vec3(uEnv.xy * 0.92 + vec2(-sin(age * w + h.y * TAU), cos(age * w * 0.83 + h.x * TAU)) * r * w, -speed);
  vec3 head = vec3(xy, z);
  vec3 tail = head - vel * EXPOSURE;
  vec4 ch = projectWorld(head.xy, head.z);
  vec4 ct = projectWorld(tail.xy, tail.z);
  vec2 res = halfPx();
  vec2 ph = ch.xy * res;
  vec2 pt = ct.xy * res;
  vec2 d = ph - pt;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float near = CAM_H / max(CAM_H - z, 0.8);
  float size = mix(FLAKE_MIN, FLAKE_MAX, h2.x * h2.y);
  // Defocus: the lens is set on the ground, so a flake close to it spreads into a soft disc.
  float blur = 0.9 * (near - 1.0) * (near - 1.0) * 0.012;
  float radius = max(1.1, (size * near + blur) / uCam3.x);
  vec2 p = mix(pt, ph, aCorner.x * 0.5 + 0.5) + dir * aCorner.x * radius + nrm * aCorner.y * radius;
  gl_Position = vec4(p / res, mix(ct.z, ch.z, aCorner.x * 0.5 + 0.5), 1.0);
  vLocal = aCorner;
  vStretch = (len + 2.0 * radius) / (2.0 * radius);
  vSoft = clamp(blur / max(size * near + blur, 1e-4), 0.0, 1.0);
  vec3 L = precipLight(head);
  vLight = mix(vec3(dot(L, vec3(0.3, 0.59, 0.11))), L, 0.7) * 0.85;
  // A soft disc spreads the flake's light thin; the nearest fade out before they fill the lens.
  float spread = clamp(size * near / (size * near + blur), 0.08, 1.0);
  float lens = 1.0 - smoothstep(CAM_H - 5.0, CAM_H - 1.2, z);
  vAlpha = uWeather.y * (0.55 + 0.4 * h.x) * mix(0.25, 1.0, spread) * lens / max(1.0, vStretch * 0.35);
}
`;

export const SNOW_FS = /* glsl */ `${HEADER}
in vec2 vLocal;
in vec3 vLight;
in float vAlpha;
in float vSoft;
flat in float vStretch;
out vec4 outColor;
void main() {
  // Round at its ends, stretched between them along its motion (a streak in a gale).
  float s = max(vStretch, 1.0);
  float x = vLocal.x * s;
  float dx = max(abs(x) - (s - 1.0), 0.0);
  float r = length(vec2(dx, vLocal.y));
  float sharp = 1.0 - smoothstep(0.55, 0.95, r);
  float soft = exp(-r * r * 2.2) * (1.0 - smoothstep(0.85, 1.0, r));
  float a = mix(sharp, soft, vSoft) * vAlpha;
  if (a < 0.003) discard;
  outColor = vec4(vLight * a, a);
}
`;
