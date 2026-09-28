/**
 * What the weather leaves on the world's surfaces (weather round), for the
 * scene shader, after the materials and decals (scene.ts):
 *
 * - **Wet**: rain (uWeather2.x, the ground's memory: it wets over half a
 *   minute and dries slowly after) darkens what drinks it — sand and earth
 *   most, stone less, metal hardly — richens its colour, and lays a film of
 *   water on it: a sheen that catches the sky, the lamps and the muzzle
 *   flashes. Wall faces wet more on the windward side, in darker runs.
 * - **Puddles** gather in the low spots (uWeather2.y): broad hollows of the
 *   ground (`puddleBasin`, shared with the splashes so rings land in the
 *   water), the joints and cracks of the paving first, rarely in sand. Their
 *   water is flat, dark and mirror-glossy, stippled by rain rings.
 * - **Shelter**: covered tiles stay dry; a drip line just outside a roof's
 *   edge, where the water pours off, is soaked and floods first; blown rain
 *   wets a hand's breadth in under the edge.
 *
 * Free when dry: one uniform test. Requires HEADER, NOISE, WORLD, LIGHTING
 * and MATERIALS (the Mat struct) before it.
 */
import { FLOOR, WALL } from "../../sim/map-types";

/** How low spots are laid out across the ground (splashes read it too, glsl/weather-precip.ts). */
export const PUDDLE_BASIN = /* glsl */ `
/** How low the ground lies at p, 0..~1 (hollows a metre or three across): water stands where this is high. */
float puddleBasin(vec2 p) {
  return vnoise(p * 0.33 + 3.7) * 0.5 + vnoise(p * 0.9 + 9.1) * 0.3 + vnoise(p * 2.3 + 1.3) * 0.2;
}

/** Standing water at p, 0..1: basins fill as the puddles grow (uWeather2.y); \`cavity\` 0..1 (joints, cracks) fill first. */
float puddleAt(vec2 p, float cavity, float soak) {
  float level = uWeather2.y * soak;
  if (level <= 0.0) return 0.0;
  float thr = 1.0 - level * 0.44;
  return smoothstep(thr, thr + 0.025, puddleBasin(p) + cavity * 0.35);
}
`;

export const WEATHER_SURFACE = /* glsl */ `
${PUDDLE_BASIN}

/** Rain rings on standing water at p: the surface normal's tilt (xy). Small rings, a few at a time, each gone in a moment. */
vec2 rainRipples(vec2 p) {
  vec2 g = vec2(0.0);
  const float CELL = 0.3;
  vec2 q = p / CELL;
  vec2 base = floor(q - 0.5);
  for (int j = 0; j <= 1 + LOOP_ZERO; j++) {
    for (int i = 0; i <= 1 + LOOP_ZERO; i++) {
      ivec2 c = ivec2(base) + ivec2(i, j);
      vec2 h = hash2(c + ivec2(71, 13));
      float phase = fract(TIME * (1.1 + h.x * 0.9) + h.y);
      // Only some drops land in this cell each round: fewer rings in lighter rain.
      if (hash1(c + ivec2(int(floor(TIME * (1.1 + h.x * 0.9) + h.y)) * 7, 5)) > uWeather.x * 0.8) continue;
      vec2 d = (q - (vec2(c) + 0.2 + h * 0.6)) * CELL;
      float r = length(d);
      float x = r - phase * 0.16;
      float wave = cos(x * 110.0) * exp(-x * x * 2600.0) * (1.0 - phase) * (1.0 - phase);
      g += d / max(r, 1e-3) * wave;
    }
  }
  return g * 0.3;
}

/** How a material takes rain: x darkening, y how much of a water film it keeps, z how readily water stands on it. */
vec3 wetness(bool top, int floorMat, int wallMat, bool solid) {
  if (!solid) {
    if (floorMat == ${FLOOR.sand}) return vec3(0.46, 0.35, 0.35);
    if (floorMat == ${FLOOR.earth}) return vec3(0.52, 0.7, 1.25);
    if (floorMat == ${FLOOR.planks}) return vec3(0.42, 0.6, 0.55);
    return vec3(0.33, 0.95, 1.0);
  }
  if (wallMat == ${WALL.metal}) return vec3(0.1, 1.0, 0.35);
  if (wallMat == ${WALL.crate}) return vec3(0.4, 0.6, 0.35);
  if (wallMat == ${WALL.sandbag}) return vec3(0.44, 0.4, 0.25);
  return vec3(0.34, 0.8, top ? 0.6 : 0.0);
}

/** How open to the rain pos is: 0 under a roof, 1 in the open; soaked just outside a roof's edge (y: the drip line). */
vec2 rainExposure(vec3 pos, vec3 n) {
  float a = wallDistAt(pos.xy + n.xy * 0.2).a;
  float outside = (a - 0.5) * 2.0 * WALLDIST_MAX;
  float roof = roofAt(pos, n);
  // Blown rain wets a little way in under the edge; the water pours off it just outside.
  float blown = (1.0 - smoothstep(0.0, 0.45, -outside)) * 0.55;
  float open = mix(1.0, blown, roof);
  float drip = pos.z < 0.05 ? (1.0 - smoothstep(0.08, 0.5, outside)) * step(0.0, outside) : 0.0;
  return vec2(max(open, drip), drip);
}

/** Wet the surface (the ground's memory, uWeather2.xy): darker, richer, a sheen; puddles in the low spots. */
void applyWeatherSurface(inout Mat m, vec3 pos, vec3 n, bool top, Tile ti, bool solid) {
  float wet = uWeather2.x;
  if (wet <= 0.0) return;
  vec2 ex = rainExposure(pos, n);
  float w = wet * ex.x;
  if (w <= 0.001) return;
  vec3 k = wetness(top, ti.floorMat, ti.wallMat, solid);
  if (!top) {
    // Faces: wetter to windward, in darker runs down the stone.
    vec2 wd = length(uEnv.xy) > 1e-3 ? normalize(uEnv.xy) : vec2(0.0);
    float windward = clamp(0.55 - dot(n.xy, wd) * 0.45, 0.1, 1.0);
    float u = abs(n.x) > 0.5 ? pos.y : pos.x;
    float runs = smoothstep(0.25, 0.75, vnoise(vec2(u * 7.0, pos.z * 0.8 + u)));
    w *= windward * (0.7 + 0.3 * runs);
  }
  float l = dot(m.albedo, vec3(0.3, 0.59, 0.11));
  m.albedo = mix(vec3(l), m.albedo, 1.0 + 0.3 * w) * (1.0 - k.x * w);
  m.spec = mix(m.spec, 0.18 + 0.3 * k.y, w * k.y);
  m.gloss = mix(m.gloss, 60.0, w * k.y);
  // A film of water on the ground draws lamps and flashes out into long streaks toward the eye.
  float film = w * k.y;
  if (top && film > 0.05) {
    gStreakX = mix(0.24, 0.13, film);
    gStreakY = mix(0.1, 0.035, film);
  }
  if (!top || uWeather2.y <= 0.0) return;
  float pd = puddleAt(pos.xy, 1.0 - m.ao, k.z) * ex.x + ex.y * uWeather2.y * 0.7;
  pd = clamp(pd, 0.0, 1.0);
  if (pd <= 0.001) return;
  // Standing water: flat, dark, glassy, ringed by the rain.
  vec2 rip = uWeather.x > 0.0 ? rainRipples(pos.xy) : vec2(0.0);
  m.n = normalize(mix(m.n, normalize(vec3(rip, 1.0)), pd));
  m.albedo = mix(m.albedo, m.albedo * 0.38 + vec3(0.004, 0.006, 0.01), pd);
  m.spec = mix(m.spec, 1.1, pd);
  m.gloss = mix(m.gloss, 480.0, pd);
  m.ao = mix(m.ao, 1.0, pd * 0.5);
  gStreakX = mix(gStreakX > 0.0 ? gStreakX : 0.24, 0.085, pd);
  gStreakY = mix(gStreakY > 0.0 ? gStreakY : 0.1, 0.02, pd);
  // The sky in the water: dim straight down, brighter toward the horizon, so every ring the rain makes catches it.
  vec3 V = viewDir(pos);
  vec3 R = reflect(-V, m.n);
  float horizon = 1.0 - clamp(R.z, 0.0, 1.0);
  vec3 sky = mix(vec3(dot(uSky.rgb, vec3(0.3, 0.59, 0.11))), uSky.rgb, 0.5);
  m.albedo *= 1.0 - 0.35 * pd;
  m.emissive += sky * (0.55 + 4.0 * horizon) * pd * 0.5;
}
`;
