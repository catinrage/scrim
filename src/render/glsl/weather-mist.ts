/**
 * MIST (weather round; part of LIGHTING, before the fog of war): ground mist
 * and the haze of rain and snow, applied to every lit surface — the scene's
 * floors, faces and tops, entities and lit particles — through the fog's own
 * entry points (applyFogAt / applyFogSurface in lighting-fog.ts).
 *
 * - **The layer**: mist lies low — thick on the floor, thinning with height
 *   (an exponential layer, MIST_SCALE), so crate tops and walls rise out of
 *   it and roofs stand clear — in banks and wisps that drift on the wind
 *   (the pattern moves by uWeather5.xy, the wind integrated on the CPU) and
 *   pool against walls, in corners and alleys; thinner under the roofs.
 * - **Distance**: things fade into it with their distance from the eye, by
 *   the same extinction the sim's visibility rule comes from (uWeather.w; at
 *   the visibility only 2 % of a thing's contrast is left, Koschmieder), so
 *   the fog of war's edge there is already mist. Rain and snow haze the
 *   distance the same way.
 * - **Its light**: the sky from above, the sun where it reaches the ground
 *   under it (gSunVis, from shade()), and the lamps: each light's glow
 *   scattered along the view ray through the mist over this point (a closed
 *   form: ∫ dz / (r² + (z − h)²)), cut by the light's occlusion row at its
 *   own height — so lanterns wear soft halos, a flashlight's cone shows as a
 *   beam, and walls and pillars cut shafts through them.
 *
 * Free when the air is clear: one uniform test.
 * Requires HEADER, NOISE, WORLD and LIGHTING's helpers (wallDistAt,
 * coveredAt, lightShadow) before it.
 */
import { EXTINCTION } from "../../client/weather";

export const MIST = /* glsl */ `
/** The layer: its thickness scale (m), its optical depth over the floor in a bank at full mist, where its glow thins out (m). */
#define MIST_SCALE 0.8
#define MIST_DEPTH 1.7
#define MIST_TOP 2.8
/** A thin haze lies everywhere under the banks (share of a bank's depth). */
#define MIST_HAZE 0.1
/** How brightly the mist scatters the sky and the sun, and the lamps. */
#define MIST_ALBEDO 0.85
#define MIST_LAMP 0.16
/** The mist's and the blowing dust's extinction at full strength (1/m; client/weather.ts EXTINCTION): their shares of the air's. */
#define MIST_SIGMA ${EXTINCTION.mist.toFixed(4)}
#define DUST_SIGMA ${EXTINCTION.dust.toFixed(4)}
/** How high the distance fade reaches in ground mist (m): walls and roofs rise out of it. */
#define MIST_FADE_HEIGHT 1.5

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
 * beams of cone lights, cut by each light's occlusion row at its height.
 */
vec3 mistLamps(vec3 pos, float dens) {
  vec3 sum = vec3(0.0);
  int count = min(LIGHT_COUNT, MAX_LIGHTS);
  for (int i = 0; i < count; i++) {
    vec4 A = uLightA[i];
    vec2 d = pos.xy - A.xy;
    float r = length(d);
    if (r > A.w) continue;
    float u = r / A.w;
    float win = (1.0 - u * u) * (1.0 - u * u);
    vec4 C = uLightC[i];
    if (C.w > -1.0) win *= r > 0.05 ? smoothstep(C.w, C.z, dot(d / r, C.xy)) : 1.0;
    if (win <= 0.0) continue;
    float h = A.z;
    float top = max(MIST_TOP, h + 0.6);
    float rr = max(r, 0.2);
    float column = (atan((top - h) / rr) - atan((pos.z - h) / rr)) / rr;
    if (column <= 0.0) continue;
    win *= lightShadow(i, vec3(pos.xy, clamp(h, pos.z, top)));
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
  float z = max(pos.z, 0.0);
  float field = uWeather.z > 0.0 ? mistField(pos.xy) : 0.0;
  float T = exp(-uWeather.z * field * MIST_DEPTH * exp(-z / MIST_SCALE));
  vec3 light = mistLight(pos);
  // Blowing dust tints the haze the colour of the sand it carries.
  float dustShare = clamp(DUST_SIGMA * uWeather3.x / uWeather.w, 0.0, 1.0);
  light *= mix(vec3(1.0), vec3(1.3, 1.02, 0.7), dustShare);
  vec3 c = col * T + light * (1.0 - T);
  float mistShare = clamp(MIST_SIGMA * uWeather.z / uWeather.w, 0.0, 1.0);
  float far = mistFar(pos.xy) * mix(1.0, exp(-z / MIST_FADE_HEIGHT), mistShare);
  c = mix(c, light * 0.92, far);
  float dens = uWeather.z * field * 0.8 + uWeather.x * 0.18 + uWeather.y * 0.14;
  if (dens > 0.002 && LIGHT_COUNT > 0) c += mistLamps(pos, dens);
  return c;
#endif
}
`;
