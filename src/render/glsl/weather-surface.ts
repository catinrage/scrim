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
 * - **Snow** lies on the tops in the open (applySnow, before the decals):
 *   hollows first, drifts in the lee of walls; sand and snow blow along the
 *   ground in a gale (applyBlowing). Heat melts it (the fix round: the melt
 *   map, render/melt.ts, `meltAt`): a fire, a blast, a flare, a burning
 *   body, a laser's beam leave bare, wet, dark ground with a ragged edge,
 *   which the snow takes back from the edge in while it keeps snowing.
 * - **Frost and water** an area left on the ground (appended, surfaces: the
 *   melt map's second channel, `stampAt`) lie there whatever the sky, under
 *   a roof too. An ice pool: a glazed sheet in the snow's layer, blue and
 *   glassy at its heart, white with rime at its ragged rim and along its
 *   cracks, that the lamps and the sun streak across. A pool of water: the
 *   ground wet as the rain wets it, and standing water where it is deep — in
 *   the hollows first where it thins.
 *
 * Free when dry: one uniform test. Requires HEADER, NOISE, WORLD, LIGHTING
 * and MATERIALS (the Mat struct) before it.
 */
import { LEE_HEIGHT, LEE_REACH, LEE_STEPS } from "../../client/weather-cover";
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

/** Where heat melted the snow (render/melt.ts): the latest clock-plus-melt a heat stamp left, per texel. */
uniform sampler2D uMeltMap;

/**
 * How bare heat has left the snow at pos, 0..1: the map's value less the regrowth clock (uMelt.x; render/
 * melt-layout.ts meltLeft is the CPU twin). Heat lies on the ground: the tops of walls and blocks keep theirs.
 */
float meltAt(vec3 pos) {
  if (uMelt.y <= 0.0) return 0.0;
  float b = textureLod(uMeltMap, pos.xy / MAP_SIZE, 0.0).r;
  return clamp(b - uMelt.x, 0.0, 1.0) * (1.0 - smoothstep(1.2, 2.4, pos.z)) * gPlayMask;
}

/**
 * What an area left on the ground at pos (the map's second channel less the frost clock, uMelt.z;
 * render/melt-layout.ts frostLeft and waterLeft are the CPU twins): above zero how iced over it is (0..1), below zero
 * how much water lies on it (0..2: damp, wet, standing). It lies on the ground: nothing on a wall's top.
 */
float stampAt(vec3 pos) {
  if (uMelt.w <= 0.0) return 0.0;
  float b = textureLod(uMeltMap, pos.xy / MAP_SIZE, 0.0).g;
  return sign(b) * clamp(abs(b) - uMelt.z, 0.0, 2.0) * (1.0 - smoothstep(0.3, 0.9, pos.z)) * gPlayMask;
}

/** The water an area left on this pixel, 0..2 (applySnow reads the stamp; applyWeatherSurface wets the ground and floods it). */
float gStampWet = 0.0;

/** The melt water on this pixel (applySnow sets it where heat bared the snow; applyWeatherSurface wets the ground). */
float gMeltWet = 0.0;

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
  return g * 0.5;
}

/** How a material takes rain: x darkening, y how much of a water film it keeps, z how readily water stands on it. */
vec3 wetness(bool top, int floorMat, int wallMat, bool solid) {
  if (!solid) {
    if (floorMat == ${FLOOR.sand}) return vec3(0.46, 0.35, 0.35);
    if (floorMat == ${FLOOR.earth}) return vec3(0.52, 0.7, 1.25);
    if (floorMat == ${FLOOR.planks}) return vec3(0.42, 0.6, 0.55);
    // Gravel drains like earth: darker, little film, few puddles.
    if (floorMat == ${FLOOR.gravel}) return vec3(0.48, 0.45, 0.4);
    if (floorMat == ${FLOOR.grass}) return vec3(0.28, 0.35, 0.22);
    if (floorMat == ${FLOOR.mud}) return vec3(0.38, 0.9, 1.4);
    if (floorMat == ${FLOOR.metal}) return vec3(0.1, 1.0, 0.6);
    if (floorMat == ${FLOOR.brick}) return vec3(0.42, 0.75, 0.65);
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

/**
 * Snow lying on a top (uWeather2.z, the ground's memory): in the open only;
 * thin, it gathers in the hollows and joints first and the bumps poke
 * through; deep, it smooths everything; it piles into drifts in the lee of
 * walls (solids upwind); a gale scours the open ground. Before the decals, so
 * prints and blood lie on it.
 */
void applySnow(inout Mat m, vec3 pos, vec3 n, bool top) {
  float cover = uWeather2.z;
  // What an area left there: frost (an ice pool) lies in this layer whatever the sky; water is the wet ground's.
  // (A shader feature, STAMPS: a match whose content can leave neither has none of this code. render/shader-features.ts.)
#ifndef NO_STAMPS
  float stamp = top ? stampAt(pos) : 0.0;
#else
  float stamp = 0.0;
#endif
  float rime = min(max(stamp, 0.0), 1.0);
  gStampWet = max(-stamp, 0.0);
  if ((cover <= 0.0 && rime <= 0.0) || !top) return;
  float open = 1.0 - roofAt(pos, n);
  if (open <= 0.001 && rime <= 0.0) return;
  // The lee of walls upwind (client/weather-cover.ts leeOf is the CPU twin).
  vec2 wd = length(uEnv.xy) > 0.05 ? normalize(uEnv.xy) : vec2(0.93, 0.37);
  float lee = 0.0;
  for (int k = 1; k <= 3 + LOOP_ZERO; k++) {
    float d = float(k) * ${LEE_STEPS[0].toFixed(3)};
    float h = heightAt(ivec2(floor(pos.xy - wd * d)));
    if (h > pos.z + 0.3) lee = max(lee, (1.0 - d / ${LEE_REACH.toFixed(3)}) * min(1.0, (h - pos.z) / ${LEE_HEIGHT.toFixed(3)}));
  }
  vec3 un = vnoiseD(pos.xy * 0.8 + 7.0);
  float uneven = un.x * 0.65 + vnoise(pos.xy * 3.1) * 0.35;
  float cavity = 1.0 - m.ao;
  float bumps = 1.0 - m.n.z;
  float depth = cover * (0.72 + 0.5 * uneven) + cavity * 0.5 * cover - bumps * 0.8 * (1.0 - cover) + lee * cover * 0.9 - uWeather3.y * 0.18 * (1.0 - lee);
  float c = smoothstep(0.26, 0.52, depth) * open;
  // The ice there: whole where the stamp is, its rim ragged with the ground's unevenness (none without a stamp: the
  // unevenness alone stays under the threshold).
#ifndef NO_STAMPS
  float ice = smoothstep(0.16, 0.5, rime + (uneven - 0.5) * 0.3 * (1.0 - rime));
#else
  float ice = 0.0;
#endif
  if (c <= 0.001 && ice <= 0.001) return;
  // Heat melted it (render/melt.ts): bare ground with a ragged edge, and its water — a slushy rim round it; the snow
  // comes back from the edge in as the melt runs out.
  float melt = c > 0.001 ? meltAt(pos) : 0.0;
  float slush = 0.0;
  if (melt > 0.0) {
    float bare = smoothstep(0.25, 0.6, melt + (uneven - 0.5) * 0.4);
    gMeltWet = c * max(bare, smoothstep(0.02, 0.3, melt) * 0.55);
    c *= 1.0 - bare;
    if (c <= 0.001 && ice <= 0.001) return;
    // The rim the heat did not quite take: slush, grey with water and glossy.
    slush = smoothstep(0.02, 0.28, melt) * (1.0 - bare);
  }
  // Snow: white with a little grain, gently rolling; a glint here and there where the sun catches a crystal.
  vec3 snowAlb = vec3(0.85, 0.87, 0.91) * (0.93 + 0.07 * uneven) * (1.0 - 0.34 * slush);
  vec3 sn = normalize(vec3(-un.yz * (0.08 + 0.1 * lee), 1.0));
  float glint = step(0.994, hash1(ivec2(floor(pos.xy * 90.0)))) * smoothstep(0.6, 0.9, max(c, ice));
  m.albedo = mix(m.albedo, snowAlb, c);
  m.n = normalize(mix(m.n, sn, c));
  m.spec = mix(m.spec, 0.1 + glint * 3.0, c);
  m.gloss = mix(m.gloss, 24.0 + glint * 300.0 + slush * 90.0, c);
  m.ao = mix(m.ao, 1.0, c * 0.7);
#ifndef NO_STAMPS
  if (ice <= 0.001) return;
  // Ice over it all: a glazed sheet the ground shows through a little — deep blue and glassy at its heart, white with
  // rime at its rim and along the cracks that run through it; the lamps and the sun draw streaks across it.
  float crack = 1.0 - smoothstep(0.0, 0.06, abs(gnoise(pos.xy * 2.1 + 3.0) + 0.35 * gnoise(pos.xy * 5.3)));
  float white = max(1.0 - smoothstep(0.3, 0.85, rime), crack * 0.85);
  vec3 iceAlb = mix(vec3(0.17, 0.36, 0.56) + m.albedo * 0.2, vec3(0.84, 0.91, 0.97), white);
  m.albedo = mix(m.albedo, iceAlb, ice * 0.94);
  m.n = normalize(mix(m.n, vec3(-un.yz * 0.035, 1.0), ice));
  m.spec = mix(m.spec, mix(1.25, 0.3, white) + glint * 3.0, ice);
  m.gloss = mix(m.gloss, mix(260.0, 36.0, white) + glint * 300.0, ice);
  m.ao = mix(m.ao, 1.0, ice * 0.8);
  gStreakX = mix(0.2, 0.1, ice * (1.0 - white));
  gStreakY = mix(0.09, 0.028, ice * (1.0 - white));
#endif
}

/**
 * Sand and snow blown along the ground (uWeather3.xy): pale streamers racing
 * downwind over the floors, long along the wind and thin across it, their
 * pattern drifting with it (uWeather5.zw). After the decals: they blow over
 * everything on the ground.
 */
void applyBlowing(inout Mat m, vec3 pos, bool top, Tile ti, bool solid) {
  float dust = solid ? 0.0 : uWeather3.x * (ti.floorMat == ${FLOOR.sand} ? 1.0 : 0.45);
  float snow = uWeather3.y * smoothstep(0.2, 0.6, uWeather2.z);
  if ((dust <= 0.0 && snow <= 0.0) || !top || pos.z > 1.2) return;
  float speed = length(uEnv.xy);
  if (speed < 0.5) return;
  vec2 d = uEnv.xy / speed;
  vec2 q = pos.xy - uWeather5.zw;
  float along = dot(q, d);
  float across = dot(q, vec2(-d.y, d.x));
  // Snaking wisps, long along the wind and thin across it, carried in broader sheets by the gusts.
  float wisp = gnoise(vec2(along * 0.28, across * 2.2)) * 0.65 + gnoise(vec2(along * 0.7 + 17.0, across * 4.8)) * 0.45;
  float sheet = smoothstep(-0.25, 0.55, gnoise(q * 0.085 + vec2(3.7, 1.9)));
  float streak = smoothstep(0.02, 0.5, wisp) * (0.35 + 0.65 * sheet) * (1.0 - roofAt(pos, vec3(0.0, 0.0, 1.0)));
  m.albedo = mix(m.albedo, vec3(1.0, 0.85, 0.6), streak * dust * 0.8);
  m.albedo = mix(m.albedo, vec3(0.96, 0.97, 1.0), streak * snow * 0.75);
  m.n = normalize(mix(m.n, vec3(0.0, 0.0, 1.0), streak * max(dust, snow) * 0.6));
}

/** Wet the surface (the ground's memory, uWeather2.xy): darker, richer, a sheen; puddles in the low spots. */
void applyWeatherSurface(inout Mat m, vec3 pos, vec3 n, bool top, Tile ti, bool solid) {
  float wet = uWeather2.x;
  if (wet <= 0.0 && gMeltWet <= 0.0 && gStampWet <= 0.0) return;
  vec2 ex = rainExposure(pos, n);
  // The ground's memory, where the rain reaches; the water of the snow heat melted here (applySnow); and the water
  // an area poured there (its stamp), under a roof too.
  float w = max(max(wet * ex.x, gMeltWet * 0.85), min(gStampWet, 1.0));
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
  // Soaked by snow the heat melted: darker still, a muddy wet patch against the white.
  m.albedo *= 1.0 - 0.3 * gMeltWet;
  m.spec = mix(m.spec, 0.18 + 0.3 * k.y, w * k.y);
  m.gloss = mix(m.gloss, 60.0, w * k.y);
  // A film of water on the ground draws lamps and flashes out into long streaks toward the eye.
  float film = w * k.y;
  if (top && film > 0.05) {
    gStreakX = mix(0.24, 0.13, film);
    gStreakY = mix(0.1, 0.035, film);
  }
  if (!top || (uWeather2.y <= 0.0 && gStampWet <= 0.0)) return;
  float pd = puddleAt(pos.xy, 1.0 - m.ao, k.z) * ex.x + ex.y * uWeather2.y * 0.7;
  // Water poured there stands where it is deep, and in the ground's hollows first where it thins toward its rim
  // (none without a stamp: the hollows alone stay under the threshold).
#ifndef NO_STAMPS
  float poured = smoothstep(0.7, 1.15, gStampWet + (puddleBasin(pos.xy) - 0.5) * 0.8);
#else
  float poured = 0.0;
#endif
  pd = clamp(max(pd, poured), 0.0, 1.0);
  if (pd <= 0.001) return;
  // Standing water: flat, dark, glassy, ringed by the rain; poured water still moves — a slow swell across it.
  vec2 rip = uWeather.x > 0.0 ? rainRipples(pos.xy) : vec2(0.0);
  rip += sin(pos.xy * vec2(5.1, 4.7) + pos.yx * vec2(2.3, -1.9) + TIME * vec2(1.3, -1.1)) * (0.03 * poured);
  m.n = normalize(mix(m.n, normalize(vec3(rip, 1.0)), pd));
  // The rain's puddles are dark with what they stand in; poured water is clear and shallow over its ground, sea-green.
  m.albedo = mix(m.albedo, mix(m.albedo * 0.38 + vec3(0.004, 0.006, 0.01), m.albedo * vec3(0.62, 0.9, 1.0) + vec3(0.012, 0.045, 0.06), poured), pd);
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
  // The water's edge: a thin dark line where it meets the wet ground.
  float edge = smoothstep(0.0, 0.25, pd) * (1.0 - smoothstep(0.35, 0.8, pd));
  m.albedo *= (1.0 - 0.35 * pd) * (1.0 - 0.3 * edge);
  m.emissive += sky * (0.32 + 9.0 * horizon) * pd * 0.5;
}
`;
