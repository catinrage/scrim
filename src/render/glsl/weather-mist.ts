/**
 * MIST (weather round; part of LIGHTING, before the fog of war): ground mist
 * and the haze of rain and snow, applied to everything the camera sees at
 * the point and height it is at — the scene's floors, faces and tops through
 * applyFogSurface, every entity (props, awnings, soldiers and their shadows,
 * dropped weapons, grenades, dummies, pools) and the lit particles through
 * applyFogAt / applyMist / mistOver, and the glows, flames and flares, which
 * dim and scatter by mistTransmit — so nothing stands crisp on a hazy floor.
 *
 * - **The layer**: mist lies low — thickest on the floor, thinning with
 *   height (an exponential layer, MIST_PROFILE.scale), so a soldier's feet
 *   are lost in a bank before his head and a palm's crown reads clearer than
 *   its trunk, yet all of them stand in it — in banks and wisps that drift on
 *   the wind (the pattern moves by uWeather5.xy, the wind integrated on the
 *   CPU) and pool against walls, in corners and alleys; thinner under roofs.
 * - **Distance**: things fade into it with their distance from the eye, by
 *   the same extinction the sim's visibility rule comes from (uWeather.w; at
 *   the visibility only 2 % of a thing's contrast is left, Koschmieder), so
 *   the fog of war's edge there is already mist. Rain and snow haze the
 *   distance at every height; ground mist a little less high up.
 * - **Its light**: the sky from above, the sun where it reaches the ground
 *   under it (gSunVis, from shade()), and the lamps: each light's glow
 *   scattered along the view ray through the mist over this point (a closed
 *   form: ∫ dz / (r² + (z − h)²)), cut by the light's occlusion row at its
 *   own height and dimmed by the smoke on its way (lightSmoke) — so lanterns
 *   wear soft halos, walls and pillars cut shafts through them, and a smoke
 *   cloud stops the beam. A cone light (a flashlight, a headlamp, a
 *   floodlight) lights a shaft instead (SHAFT, coneShaftAt): the air along
 *   its cone, at each point by the light that passes there — falling off with
 *   distance as the lamp's own light does, over the stretch of the column the
 *   cone crosses there, which grows with the distance, so nothing piles up at
 *   the lens —, soft at its edge (the same cone), faint: a hint of the beam.
 *
 * Free when the air is clear: one uniform test, and compiled out of the
 * weather-free programs (NO_WEATHER, render/weather-free.ts).
 * Requires HEADER, NOISE, WORLD and LIGHTING's helpers (wallDistAt,
 * coveredAt, lightShadow) before it. MIST_PROFILE and mistVeilAt are its
 * numbers and their CPU twin (tests/weather-mist.test.ts).
 */
import { EXTINCTION } from "../../client/weather";

/** The mist's profile; the GLSL below is generated from it. */
export const MIST_PROFILE = {
  /** The layer's scale height (m): thick on the floor, thinning upward, still over a soldier's head and a palm's crown. */
  scale: 2.0,
  /** Its optical depth over the floor in a bank at full mist. */
  depth: 1.7,
  /** Where the lamps' glow in it thins out (m). */
  top: 4.5,
  /** The thin haze between the banks (share of a bank's depth). */
  haze: 0.1,
  /** How high the distance fade keeps its full strength in ground mist (m, a scale): the walls and roofs fade a little less. */
  fadeHeight: 4.0,
} as const;

/**
 * A cone light's shaft in the mist (mistLamps): how bright the air it lights is beside a halo's (`strength`), and the
 * half height of its cone over each metre out, as a share of its edge's (`spread`: between its core's and its edge's).
 */
export const SHAFT = { strength: 0.3, spread: 0.6 } as const;

/**
 * CPU twin of a cone's shaft in mistLamps, before the light's colour, its window, its shadow and the mist's density:
 * the column over a point `r` m across the floor from a cone light `h` m up — its axis pitched down by `pitch` (rad),
 * the point straight down its axis's heading —, from `z` m (the surface there) to `top`: the light that passes at
 * the axis's height there (falling off as the lamp's: 1 / (1 + falloff · d²)), times the stretch of the column the
 * cone crosses (its half height `spread` × tan(edge) × d).
 */
export function coneShaftAt(r: number, z: number, h: number, pitch: number, cosOuter: number, falloff: number, top: number): number {
  const zq = h - Math.tan(pitch) * r;
  const d2 = r * r + (zq - h) * (zq - h);
  const half = Math.sqrt(d2) * SHAFT.spread * (Math.sqrt(1 - cosOuter * cosOuter) / Math.max(cosOuter, 0.2));
  const len = Math.max(0, Math.min(top, zq + half) - Math.max(z, zq - half));
  return (len / (1 + d2 * falloff)) * SHAFT.strength;
}

/** Koschmieder's constant (−ln 0.02): at the visibility 2 % of a thing's contrast is left. */
const CONTRAST = 3.912;

/**
 * CPU twin of the shader's mistVeil: at a point `z` m up, in a bank of
 * `field` (0..1: MIST_PROFILE.haze between banks), `dist` m from the eye,
 * with the weather's `mist` (0..1) and the air's extinction `sigma` (1/m):
 * the layer's transmittance over it and its fade into the haze.
 */
export function mistVeilAt(sigma: number, mist: number, field: number, z: number, dist: number): { transmit: number; fade: number } {
  const P = MIST_PROFILE;
  const h = Math.max(z, 0);
  const transmit = Math.exp(-mist * field * P.depth * Math.exp(-h / P.scale));
  if (sigma <= 0) return { transmit, fade: 0 };
  const x = (dist * sigma) / CONTRAST;
  const share = Math.min(1, Math.max(0, (EXTINCTION.mist * mist) / sigma));
  const fade = (1 - Math.exp(-CONTRAST * x * x * x)) * (1 + (Math.exp(-h / P.fadeHeight) - 1) * share);
  return { transmit, fade };
}

export const MIST = /* glsl */ `
/** The layer (MIST_PROFILE): its scale height (m), its optical depth over the floor in a bank at full mist, where its glow thins out (m), the haze between banks. */
#define MIST_SCALE ${MIST_PROFILE.scale.toFixed(3)}
#define MIST_DEPTH ${MIST_PROFILE.depth.toFixed(3)}
#define MIST_TOP ${MIST_PROFILE.top.toFixed(3)}
#define MIST_HAZE ${MIST_PROFILE.haze.toFixed(3)}
/** How brightly the mist scatters the sky and the sun, and the lamps. */
#define MIST_ALBEDO 0.85
#define MIST_LAMP 0.16
/** A line light's share of that (a beam: a line of lamps, each fainter). */
#define MIST_LINE 0.3
/** A cone light's shaft (SHAFT): its strength beside a halo's, its cone's half height a metre out over its edge's tangent. */
#define SHAFT_STRENGTH ${SHAFT.strength.toFixed(3)}
#define SHAFT_SPREAD ${SHAFT.spread.toFixed(3)}
/** The mist's and the blowing dust's extinction at full strength (1/m; client/weather.ts EXTINCTION): their shares of the air's. */
#define MIST_SIGMA ${EXTINCTION.mist.toFixed(4)}
#define DUST_SIGMA ${EXTINCTION.dust.toFixed(4)}
/** How high the distance fade keeps its strength in ground mist (m, a scale). */
#define MIST_FADE_HEIGHT ${MIST_PROFILE.fadeHeight.toFixed(3)}

/**
 * How much of a bank lies over the ground at p, 0..1: banks a few metres
 * across and wisps that drift on the wind, with clear lanes between them,
 * pooled against walls and in corners, thinner under the roofs.
 */
float mistField(vec2 p) {
  vec2 q = p - uWeather5.xy;
  float banks = gnoise(q * 0.19) * 0.75 + gnoise(q * 0.43 + vec2(5.2, 1.3)) * 0.35;
  float wisps = gnoise(q * vec2(1.1, 0.8) + vec2(TIME * 0.05, 0.0)) * 0.22;
  float pooled = 1.0 - smoothstep(0.0, 2.0, wallDistAt(p).r * WALLDIST_MAX);
  float bank = smoothstep(-0.2, 0.55, banks + wisps + pooled * 0.45);
  return (MIST_HAZE + (1.0 - MIST_HAZE) * bank) * (1.0 - 0.5 * coveredAt(p));
}

/**
 * How far into the air p lies from the eye, 0..1: clear close by, closing in
 * toward the visibility, where only 2 % of a thing's contrast is left (the
 * air's extinction: the sim's visibility rule comes from the same σ).
 */
float mistFar(vec2 p) {
  float x = distance(p, uEye.xy) * uWeather.w / 3.912;
  return 1.0 - exp(-3.912 * x * x * x);
}

/**
 * How the air veils pos: x the mist layer's transmittance over it (the mist
 * between the camera and it), y how far it has faded into the haze with its
 * distance from the eye; \`field\` the banks there. Needs uWeather.w > 0.
 */
vec2 mistVeil(vec3 pos, out float field) {
  float z = max(pos.z, 0.0);
  field = uWeather.z > 0.0 ? mistField(pos.xy) : 0.0;
  float T = exp(-uWeather.z * field * MIST_DEPTH * exp(-z / MIST_SCALE));
  float mistShare = clamp(MIST_SIGMA * uWeather.z / uWeather.w, 0.0, 1.0);
  float far = mistFar(pos.xy) * mix(1.0, exp(-z / MIST_FADE_HEIGHT), mistShare);
  return vec2(T, far);
}

/** How much of a thing's own light at pos reaches the camera through the mist and haze, 1 in clear air: glows, flames and halos dim (and scatter) by it. */
float mistTransmit(vec3 pos) {
#ifdef NO_WEATHER
  return 1.0;
#else
  if (uWeather.w <= 0.0) return 1.0;
  float field;
  vec2 v = mistVeil(pos, field);
  return v.x * (1.0 - v.y);
#endif
}

/** The mist's own light at pos: the sky (its hue half gone in the grey), the sun where it reaches the ground below, a little bounce. */
vec3 mistLight(vec3 pos) {
  float sunUp = max(uSunDir.z, 0.0);
  float skyL = dot(uSky.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 sky = mix(vec3(skyL), uSky.rgb, 0.45);
  vec3 c = sky * 1.0 + uGround.rgb * 0.3 + uSunCol.rgb * sunUp * (0.06 + 0.5 * gSunVis);
  return c * MIST_ALBEDO;
}

/**
 * The lamps' light scattered toward the camera along the view ray through
 * the mist over pos (dens: scattering density, 0..~1): halos round lamps,
 * shafts of cone lights, cut by each light's occlusion row at its height.
 */
vec3 mistLamps(vec3 pos, float dens) {
  vec3 sum = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  // Only the lights its cell of the view lists (common.ts lightBin): the ones whose reach may touch it.
  ivec4 bin = lightBin(pos.xy);
  for (int slot = 0; slot < LIGHT_BIN_SLOTS + LOOP_ZERO; slot++) {
    int i = (bin[slot >> 2] >> (6 * (slot & 3))) & 63;
    if (i >= count) break;
    // From its position, or a line light's nearest point (a beam's glow in the mist along its length).
    vec3 lp = lightFrom(i, pos);
    vec2 d = pos.xy - lp.xy;
    float r = length(d);
    float R = lightReach(i);
    if (r > R) continue;
    float u = r / R;
    float win = (1.0 - u * u) * (1.0 - u * u);
    vec4 C = uLightC[i];
    float h = lp.z;
    float top = max(MIST_TOP, h + 0.6);
    float zq = h;
    float column;
    if (C.w > -1.0) {
      // A cone's shaft (coneShaftAt, its twin): where the column over pos meets the axis's height that far out (a lamp
      // pitched down lights the mist lower further on), the light that passes there — falling off as the lamp's own,
      // soft at the cone's edge — over the stretch of the column the cone crosses, which grows with the distance.
      float lev = max(length(C.xy), 0.05);
      zq = h - sqrt(max(1.0 - lev * lev, 0.0)) / lev * r;
      vec3 toQ = vec3(d, zq - h);
      float d2 = max(dot(toQ, toQ), 1e-6);
      float span = sqrt(d2) * SHAFT_SPREAD * sqrt(max(1.0 - C.w * C.w, 0.0)) / max(C.w, 0.2);
      column = max(min(top, zq + span) - max(pos.z, zq - span), 0.0) * coneAt(i, toQ * inversesqrt(d2)) / (1.0 + d2 * uLightD[i].x) * SHAFT_STRENGTH;
    } else {
      float rr = max(r, 0.2);
      column = (atan((top - h) / rr) - atan((pos.z - h) / rr)) / rr;
    }
    if (win * column <= 0.0) continue;
    vec3 q = vec3(pos.xy, clamp(zq, pos.z, top));
    // Walls cut its shafts, and a smoke cloud on its way dims them (smoke-light.ts). A line light (a beam) is a line of
    // lamps: its halo along it, fainter.
    win *= lightShadow(i, q) * lightSmoke(i, q) * (C.w < -3.0 ? MIST_LINE : 1.0);
    sum += uLightB[i].rgb * win * column;
  }
  return sum * dens * MIST_LAMP;
}

/**
 * Mist, and the haze of rain and snow, over a lit colour at pos (z above the
 * floor): the layer over it (drifting banks, thick on the floor, thin at a
 * wall's top), then the distance from the eye — at every height for rain and
 * snow, but in ground mist mostly low down, so the walls and roofs stand out
 * of it as the fog of war keeps them — and the lamps' glow in it.
 */
vec3 applyMist(vec3 col, vec3 pos) {
#ifdef NO_WEATHER
  return col;
#else
  if (uWeather.w <= 0.0) return col;
  float field;
  vec2 v = mistVeil(pos, field);
  vec3 light = mistLight(pos);
  // Blowing dust tints the haze the colour of the sand it carries.
  float dustShare = clamp(DUST_SIGMA * uWeather3.x / uWeather.w, 0.0, 1.0);
  light *= mix(vec3(1.0), vec3(1.3, 1.02, 0.7), dustShare);
  vec3 c = col * v.x + light * (1.0 - v.x);
  c = mix(c, light * 0.92, v.y);
  float dens = uWeather.z * field * 0.8 + uWeather.x * 0.18 + uWeather.y * 0.14;
  if (dens > 0.002 && LIGHT_COUNT > 0) c += mistLamps(pos, dens);
  return c;
#endif
}

/**
 * A premultiplied colour drawn over the scene at pos (a body's shadow and
 * ring, a grenade's footprint) seen through the mist: applyMist on its own
 * colour, so a shadow darkens only what lies under the mist, not the mist.
 */
vec4 mistOver(vec4 c, vec3 pos) {
#ifdef NO_WEATHER
  return c;
#else
  if (uWeather.w <= 0.0 || c.a <= 0.0) return c;
  return vec4(applyMist(c.rgb / c.a, pos) * c.a, c.a);
#endif
}
`;
