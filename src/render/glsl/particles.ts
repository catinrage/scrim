/**
 * Instanced particles, 12 floats each (see ParticleBatch):
 *   aPos = x, y, z, size · aColor = rgb, alpha · aVel = vx, vy, stretch, kind + seed × 0.9
 *
 * Two kinds of batch (client/particles.ts has the kind ids):
 *  - glow (additive, unlit): sparks, tracers, muzzle flashes, embers.
 *      0 soft glow · 1 hard-cored spark · 2 thin ring · 3 streak · 4 star (muzzle
 *      flash: spikes, the long one along the velocity) · 5 tracer (a segment
 *      from its head back `stretch` metres) · 6 flame (a noisy fireball lick) ·
 *      7 sound front (a ping: Sonic Sense's wavefront, faint — a thin chromatic
 *      line at 0.9 of the size with a soft halo and a short trail inside;
 *      `stretch` is the line's width in metres) · 8 beam (a stretch of a laser's
 *      glow: from its head back `stretch` metres, round caps, energy running
 *      along it)
 *  - lit (premultiplied alpha, lit by LIGHTING): smoke, dust, blood, debris.
 *      0 soft puff · 1 dust mote · 2 hard chunk · 3 droplet · 4 casing (brass
 *      cylinder along its direction, glints) · 5 slab (a flat chip) · 6 wall
 *      mark (a bullet hole standing on a wall face; its direction is the face
 *      normal) · 7 smoke (billowing, lit per vertex, never fogged) · 8 brick (a
 *      rounded box: a dropped magazine, a block of debris) · 9 flare (the muzzle
 *      flash's star, emissive, covering what is under it so it holds its colour
 *      against sunlit sand) · 10 tracer core (the emissive streak of a tracer,
 *      placed like the glow tracer; the glow one adds its halo) · 11 fire (a
 *      boiling ball of flame, emissive, cooling as it fades) · 12 carved smoke
 *      (a smoke cloud's puff: the smoke look, cut where bullets and blasts
 *      carved holes through the cloud, glsl/smoke-carve.ts) · 13 gas (a toxic
 *      cloud's wisp: a low, flat, wispy haze flowing on the wind, lit per
 *      vertex as smoke, never fogged) · 14 flames and 15 fuel (a pool's old
 *      slices and fuel: drawn as 11; the pools are volumes now,
 *      entity-fire.ts) · 16 core (a flare's burning core, its own
 *      colour, sputtering; emissive) · 17 beam core (a laser's white-hot
 *      core, placed as the glow beam; emissive) · 18 molten spot (upright on a
 *      wall face as a wall mark; emissive, its heat's colour) · 19 stream (a
 *      blob of a flamethrower's burning fuel along its flight, cooling to black
 *      smoke at its rim; emissive: particle-fire.ts) · 20 wire (a taser's: a
 *      thin lit cylinder, placed as the beam core) · 21 shade (a soft disc
 *      lying on the floor — a shadow, a warning's glow —: drawn as 0, flat)
 * Velocity-stretched quads let tracers and sparks streak; oriented particles
 * pass a unit direction instead of a velocity. Puffs, motes and smoke are lit
 * per vertex (cheap for big overlapping smoke); small solid bits per pixel.
 *
 * Volumes (particle-volume.ts): smoke, dust, gas and fire are depth-tested at
 * their top, not their centre, so they veil the bodies standing in them (a
 * soldier in a rocket's trail is under the smoke, not on it); flat and solid
 * kinds at their own height.
 *
 * Inside a smoke cloud (smoke-veil.ts, per vertex): lit things fade with the
 * smoke above them (brass, blood, chips, a muzzle flash's star, dust — not
 * the cloud's own puffs, blast smoke or fire), and glows are scattered into
 * a soft, dimmer glow of their own size (a muzzle flash in smoke lights it
 * up from inside instead of showing its star).
 *
 * At a wall (wall-cut.ts): soft things drawn as big quads — puffs, blast
 * smoke, fire, glows, rings and flames — do not show inside a wall below its
 * top, nor past it: a vertex near a wall asks its fragments to test the wall
 * between them and the particle's centre (vCut). Fire (a blast's balls of
 * fire, flames) is cut so at any height: above a wall's top too.
 */
import { HEADER, NOISE, WORLD } from "./common";
import { LIGHTING } from "./lighting";
import { PARTICLE_FIRE } from "./particle-fire";
import { PARTICLE_VOLUME } from "./particle-volume";
import { SMOKE_CARVE_LOOK } from "./smoke-carve";
import { SMOKE_LOOK_FS, SMOKE_LOOK_VS } from "./smoke-look";
import { SMOKE_VEIL } from "./smoke-veil";
import { WALL_CUT, WALL_CUT_NEAR } from "./wall-cut";

const ATTRIBUTES = /* glsl */ `
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPos;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec4 aVel;
out vec2 vLocal;
out vec4 vColor;
out vec3 vWorld;
out vec3 vSun;
out vec3 vAmb;
flat out int vKind;
flat out float vSeed;
flat out float vStretch;
flat out vec2 vDir;
`;

/** Places the corner of a particle quad in the world (shared by both batches). */
const PLACE = /* glsl */ `
// How far under the camera a particle may be and still be drawn (m): closer, it would fill the view or flip over it.
#define LENS_GAP 1.0
#define K_TRACER 5
#define K_MARK 6
#define K_LTRACER 10
#define K_FRONT 7
#define K_BEAM 8
#define K_LBEAM 17
#define K_MOLTEN 18
#define K_WIRE 20
/** World position of this corner; lit: the batch is the lit one (wall marks stand on faces). */
vec3 placeCorner(bool lit) {
  float code = aVel.w + 0.001;
  vKind = int(floor(code));
  vSeed = clamp(fract(code) / 0.9, 0.0, 1.0);
  vColor = aColor;
  vLocal = aCorner;
  vec2 vel = aVel.xy;
  float speed = length(vel);
  vec2 dir = speed > 1e-4 ? vel / speed : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  vDir = dir;
  float size = aPos.w;
  if ((!lit && vKind == K_TRACER) || (lit && vKind == K_LTRACER)) {
    // From the head back along the path (stretch = length), a little past the head for its rounded
    // end. vLocal and vStretch in half widths (size), so the shape keeps its proportions.
    float len = aVel.z;
    float along = mix(-len, size * 2.0, aCorner.x * 0.5 + 0.5);
    vLocal = vec2(along / size, aCorner.y);
    vStretch = len / size;
    return vec3(aPos.xy + dir * along + perp * aCorner.y * size, aPos.z);
  }
  if ((!lit && vKind == K_BEAM) || (lit && (vKind == K_LBEAM || vKind == K_WIRE))) {
    // A stretch of a beam: from its head back \`stretch\` metres, a round cap a half width past each end.
    // vLocal and vStretch in half widths (size): x from the head (negative behind it).
    float len = aVel.z;
    float along = mix(-len - size, size, aCorner.x * 0.5 + 0.5);
    vLocal = vec2(along / size, aCorner.y);
    vStretch = len / size;
    return vec3(aPos.xy + dir * along + perp * aCorner.y * size, aPos.z);
  }
  if (lit && (vKind == K_MARK || vKind == K_MOLTEN)) {
    // Upright on the wall face: across along the face, up the wall; a hair off the face.
    vStretch = 1.0;
    return vec3(aPos.xy + dir * (vKind == K_MOLTEN ? 0.006 : 0.012) + perp * aCorner.x * size, aPos.z + aCorner.y * size);
  }
  if (!lit && vKind == K_FRONT) {
    // A sound front: vStretch is its line width as a share of the size, so it stays thin as it grows.
    vStretch = aVel.z / max(size, 1e-3);
    return vec3(aPos.xy + (dir * aCorner.x + perp * aCorner.y) * size, aPos.z);
  }
  float stretch = 1.0 + speed * aVel.z;
  vStretch = stretch;
  return vec3(aPos.xy + (dir * aCorner.x * stretch + perp * aCorner.y) * size, aPos.z);
}
`;

/** The muzzle flash's shape (both batches): a hot core and flame tongues fanning forward. */
const STAR = /* glsl */ `
/** A spike from the centre along u, len long, tapering from width w. */
float spike(vec2 q, vec2 u, float len, float w) {
  float a = dot(q, u);
  if (a <= 0.0) return 0.0;
  float p = abs(q.x * u.y - q.y * u.x);
  float t = a / len;
  float width = w * max(1.0 - t * 0.75, 0.0) + 0.02;
  return exp(-(p * p) / (width * width)) * (1.0 - smoothstep(0.7, 1.0, t));
}

/** q in units of the size, x forward; L = its length (the stretch). */
float starShape(vec2 q, float L, float seed) {
  float d2 = dot(q, q);
  float j = seed * 6.2832;
  float a = exp(-d2 * 14.0) * 1.5 + exp(-d2 * 2.0) * 0.12;
  a += spike(q, vec2(cos(0.05 * sin(j)), sin(0.05 * sin(j))), L, 0.34) * 1.05;
  float f1 = 0.5 + 0.1 * sin(j * 2.0);
  float f2 = 1.15 + 0.15 * cos(j * 3.0);
  a += spike(q, vec2(cos(f1), sin(f1)), L * (0.68 + 0.12 * fract(seed * 7.0)), 0.26) * 0.95;
  a += spike(q, vec2(cos(f1), -sin(f1)), L * (0.68 + 0.12 * fract(seed * 13.0)), 0.26) * 0.95;
  a += spike(q, vec2(cos(f2), sin(f2)), L * 0.42, 0.18) * 0.8;
  a += spike(q, vec2(cos(f2), -sin(f2)), L * 0.42, 0.18) * 0.8;
  a += spike(q, vec2(cos(2.5), sin(2.5)), L * 0.22, 0.12) * 0.45;
  a += spike(q, vec2(cos(2.5), -sin(2.5)), L * 0.22, 0.12) * 0.45;
  return a;
}
`;

export const PARTICLE_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
${SMOKE_VEIL}
${WALL_CUT}
${WALL_CUT_NEAR}
${PARTICLE_VOLUME}
${ATTRIBUTES}
flat out float vVeil;
flat out vec4 vCut;
${PLACE}
void main() {
  // At the lens or over it nothing can be drawn (it would project mirrored): what flies high is laid under it
  // (client/altitude.ts); anything else that far up is hidden.
  if (aPos.z > CAM_H - LENS_GAP) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 w = placeCorner(false);
  // A glow, a ring or a flame by a wall is not drawn inside it or past it (its fragments test the wall: wall-cut.ts);
  // a flame is fire, cut so at any height (over a wall's top only a thin lip of it shows).
  float reach = aPos.w * 1.42 * max(vStretch, 1.0);
  bool cut = vKind == 6 ? fireCutNear(aPos.xy, reach, aPos.z) : (vKind == 0 || vKind == 2) && wallCutNear(aPos.xy, reach, aPos.z);
  vCut = vec4(aPos.xyz, cut ? 1.0 : 0.0);
  // Sparks, flashes and glows seen through smoke (not tracers in their own tunnel, rings, flames, pings).
  vVeil = vKind == 0 || vKind == 1 || vKind == 3 || vKind == 4 || vKind == K_BEAM ? smokeVeil(aPos.xyz) : 1.0;
  // ...and through the weather's mist and haze where they are (weather-mist.ts): glows, sparks, rings and
  // flashes scatter into a soft, dimmer glow as it thickens; tracers' halos and flames dim. Not the sound pings.
  if (vKind != 7) {
    float m = mistTransmit(aPos.xyz);
    if (vKind == 5 || vKind == 6) vColor.a *= mix(0.45, 1.0, m);
    else vVeil *= m;
  }
  vWorld = w;
  vSun = vec3(0.0);
  vAmb = vec3(1.0);
  gl_Position = projectWorld(w.xy, w.z);
  // A lick of flame is a volume: depth-tested at its top, over what stands in it (particle-volume.ts).
  if (glowVolume(vKind)) gl_Position.z = depthOf(volumeTopZ(aPos.z, aPos.w)) * 2.0 - 1.0;
}
`;

/** The lit batch's vertex shader: puffs, motes and smoke take their light here, once per corner. */
export const LIT_PARTICLE_VS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
${SMOKE_VEIL}
${SMOKE_CARVE_LOOK}
${SMOKE_LOOK_VS}
${WALL_CUT}
${WALL_CUT_NEAR}
${PARTICLE_VOLUME}
${ATTRIBUTES}
flat out vec4 vCut;
flat out uint vCarves;
flat out uint vRoots;
flat out float vCore;
flat out uint vLamps;
flat out uint vFlood;
${PLACE}
#define K_FIRE 11
#define K_CARVED 12
#define K_GAS 13
#define K_FLAMES 14
#define K_FUEL 15
#define K_CORE 16
#define K_STREAM 19
#define K_SHADE 21
void main() {
  // At the lens or over it nothing can be drawn (it would project mirrored): hidden (client/altitude.ts).
  if (aPos.z > CAM_H - LENS_GAP) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 w = placeCorner(true);
  // A puff, blast smoke, gas or fire by a wall is not drawn inside it or past it (its fragments test the wall: wall-cut.ts);
  // a blast's ball of fire not even above the wall's top (over it only a thin lip of it shows).
  bool soft = vKind == 0 || vKind == K_SHADE || vKind == 7 || vKind == K_GAS || vKind == K_FLAMES || vKind == K_FUEL || vKind == K_CORE || vKind == K_STREAM;
  float reach = aPos.w * 1.42 * max(vStretch, 1.0);
  bool cut = vKind == K_FIRE ? fireCutNear(aPos.xy, reach, aPos.z) : soft && wallCutNear(aPos.xy, reach, aPos.z);
  vCut = vec4(aPos.xyz, cut ? 1.0 : 0.0);
  // Inside a smoke cloud it fades with the smoke above it (not the cloud's own puffs, blast smoke, fire).
  if (vKind != 7 && vKind != K_CARVED && vKind != 11 && vKind != K_FLAMES && vKind != K_FUEL && vKind != K_CORE && vKind != K_STREAM) vColor.a *= smokeVeil(w);
  vWorld = w;
  vSun = vec3(0.0);
  vAmb = vec3(1.0);
  // A cloud's puff: which carved holes can reach its quad (the fragments test only those), and how
  // deep in its cloud it sits (a puff at the heart is dense and firm, one at the rim soft and thin).
  vCarves = vKind == K_CARVED ? carveMask(aPos.xy, aPos.w * 1.42) : 0u;
  vRoots = vCarves != 0u ? carveRootMask(vCarves, aPos.xy, aPos.w * 1.42) : 0u;
  vCore = vKind == K_CARVED ? smokeCore(aPos.xy, 0.62) : 0.0;
  // A cloud's puff: the flooded clouds it may belong to (its fragments are cut where none floods: a wall's face).
  vFlood = vKind == K_CARVED ? floodClouds(aPos.xy, aPos.w * 1.42) : 0u;
  // A cloud's puff: which of the lights crossing smoke can reach its quad (its fragments are lit by those).
#ifdef NO_SMOKE_LIGHT
  vLamps = 0u;
#else
  vLamps = vKind == K_CARVED && SMOKE_LIT > 0 ? smokeLampMask(aPos.xy, aPos.z, aPos.w * 1.42) : 0u;
#endif
  if (vKind == 0 || vKind == K_SHADE || vKind == 1 || vKind == 7 || vKind == K_CARVED || vKind == K_GAS) {
    // Soft stuff is lit per corner: the sun reaching it (the fragment shader turns it by the puff's
    // own round normal) and the sky, bounce and lamps round it (a corner's normal leans out of the puff).
    vec2 out2 = vDir * aCorner.x + vec2(-vDir.y, vDir.x) * aCorner.y;
    vec3 n = normalize(vec3(out2 * 0.6, 0.8));
    // A corner inside a wall or a block, or past a wall (a puff pressed against it: its quad reaches in and over,
    // and is cut there), is lit where the puff is, at its heart: inside the wall it would be black, past it in
    // another light (the sunny side of the wall), and either would light the whole puff so.
    vec3 lw = heightAt(ivec2(floor(w.xy))) > w.z || wallBetween(aPos.xy, w.xy) ? vec3(aPos.xy, w.z) : w;
    vSun = uSunCol.rgb * sunShadow(lw, vec3(0.0, 0.0, 1.0));
    vec3 diff = ambientLight(lw, n);
    vec3 spec = vec3(0.0);
    // A cloud's puff scatters lamps' light from any side (smoke-look.ts).
    if (vKind == K_CARVED) diff += smokeLamps(lw);
    else pointLights(lw, n, 8.0, diff, spec);
    vAmb = diff;
    // Smoke is shaded by the cloud it is in (smoke-look.ts).
    if (vKind == 7 || vKind == K_CARVED) smokeSelfShadow(lw + vec3(0.0, 0.0, aPos.w * 0.3), vSun, vAmb);
  }
  gl_Position = projectWorld(w.xy, w.z);
  // Smoke, dust, gas and fire are volumes: depth-tested at their top, they veil whoever stands in them (particle-volume.ts).
  if (litVolume(vKind)) gl_Position.z = depthOf(volumeTopZ(aPos.z, aPos.w)) * 2.0 - 1.0;
}
`;

export const PARTICLE_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${WALL_CUT}
${STAR}
in vec2 vLocal;
in vec4 vColor;
in vec3 vWorld;
in vec3 vSun;
in vec3 vAmb;
flat in int vKind;
flat in float vSeed;
flat in float vStretch;
flat in vec2 vDir;
flat in float vVeil;
flat in vec4 vCut;
out vec4 outColor;

/** A glow seen through smoke (vVeil < 1): its shape scattered into a soft glow over its quad, dimmer. */
float scattered(float a, float r) {
  if (vVeil >= 0.999) return a;
  return mix(exp(-r * r * 3.0) * 0.45, a, vVeil * vVeil);
}

void main() {
  float r = length(vLocal);
  // A ring is empty but for its rim (below; unscattered): a blast's is metres wide, so its hollow skips the wall test.
  if (vKind == 2 && vVeil >= 0.999 && abs(r - 0.8) > 0.26) discard;
  if (vCut.w > 0.5 && wallBetween(vCut.xy, vWorld.xy)) discard;
  float a;
  vec3 col = vColor.rgb;
  if (vKind == 1) {
    a = exp(-r * r * 9.0) + exp(-r * r * 2.5) * 0.25;
  } else if (vKind == 2) {
    a = exp(-pow((r - 0.8) / 0.08, 2.0));
  } else if (vKind == 3) {
    // Streak: bright core along the length, thin across.
    a = exp(-vLocal.y * vLocal.y * 14.0) * (1.0 - smoothstep(0.6, 1.0, abs(vLocal.x)));
  } else if (vKind == 4) {
    // Star: a hot core and tongues of flame fanning forward (the longest along the shot), short ones back.
    vec2 q = vec2(vLocal.x * vStretch, vLocal.y);
    float d2 = dot(q, q);
    a = starShape(q, vStretch, vSeed);
    // White-hot where it is brightest, the flame colour toward the tips.
    col = mix(col, vec3(max(max(col.r, col.g), col.b)) * vec3(1.0, 0.95, 0.85), clamp(exp(-d2 * 12.0), 0.0, 1.0) * 0.6);
    outColor = vec4(col * scattered(a, r) * vColor.a, 0.0);
    return;
  } else if (vKind == 5) {
    // Tracer halo (the lit batch draws the hot core): vLocal in half widths, x from the head (negative
    // behind it). A soft glow along the streak, strongest at the head, for the bloom.
    float len = max(vStretch, 1e-3);
    float t = clamp(1.0 + vLocal.x / len, 0.0, 1.0);
    float yy = vLocal.y * vLocal.y;
    float body = pow(t, 2.2) * exp(-yy * 5.0) * step(vLocal.x, 0.0);
    float hx = vLocal.x / 1.1;
    float head = exp(-(hx * hx + yy) * 2.2);
    a = body * 0.55 + head * 0.9;
    outColor = vec4(col * a * vColor.a, 0.0);
    return;
  } else if (vKind == 6) {
    // Flame: a noisy blob, white-hot inside.
    vec2 q = vLocal * 2.4 + vec2(vSeed * 37.0, vSeed * 11.0);
    float n = vnoise(q + vec2(0.0, -TIME * 2.0)) * 0.65 + vnoise(q * 2.3 + TIME) * 0.35;
    float body = 1.0 - smoothstep(0.35, 1.0, r + (n - 0.5) * 0.7);
    a = body * (0.55 + n * 0.6);
    // Hotter inside, at the lick's own brightness (a fixed white here turned a few licks into a white cloud).
    col = mix(col, vec3(max(col.r, col.g)) * vec3(1.0, 0.7, 0.35), pow(body, 3.0) * 0.5);
    outColor = vec4(col * a * vColor.a, 0.0);
    return;
  } else if (vKind == 8) {
    // Beam glow (the laser rifle): vLocal in half widths, x from the head back to -vStretch; round caps past
    // both ends. A soft halo with a brighter middle, energy running along it (bands flowing toward the head,
    // in world metres along it, so its stretches join), a quick shimmer; seen through smoke, scattered.
    float len = max(vStretch, 1e-3);
    float past = vLocal.x > 0.0 ? vLocal.x : max(-len - vLocal.x, 0.0);
    float d2 = past * past + vLocal.y * vLocal.y;
    float across = exp(-d2 * 3.4) * 0.75 + exp(-d2 * 16.0) * 0.6;
    float w = dot(vWorld.xy, vDir);
    float flow = 0.8 + 0.2 * sin(w * 7.0 - TIME * 44.0 + vSeed * 6.2832) * (0.6 + 0.4 * sin(w * 1.9 - TIME * 17.0));
    float shimmer = 0.9 + 0.1 * vnoise(vec2(w * 3.0 - TIME * 30.0, vSeed * 13.0 + TIME * 9.0));
    a = across * flow * shimmer;
    outColor = vec4(col * scattered(a, abs(vLocal.y) * 0.6) * vColor.a, 0.0);
    return;
  } else if (vKind == 7) {
    // Sound front (glsl/sonar.ts in Sonic Sense, faint): a thin chromatic core, a soft halo, a trail inside.
    float w = max(vStretch, 0.002);
    float x = r - 0.9;
    float ca = w * 0.7;
    vec3 core = vec3(exp(-pow((x + ca) / w, 2.0)), exp(-pow(x / w, 2.0)), exp(-pow((x - ca) / w, 2.0)));
    float halo = exp(-x * x / (w * w * 16.0));
    float trail = x < 0.0 ? exp(x / (w * 10.0)) : 0.0;
    vec3 white = mix(col, vec3(max(col.r, max(col.g, col.b))), 0.55);
    vec3 front = core * col * 1.1 + white * core.g * 0.5 + col * (halo * 0.16 + trail * 0.12);
    outColor = vec4(front * (1.0 - smoothstep(0.96, 1.0, r)) * vColor.a, 0.0);
    return;
  } else {
    a = exp(-r * r * 4.0);
  }
  a = scattered(a, r) * (1.0 - smoothstep(0.9, 1.0, r));
  outColor = vec4(col * a * vColor.a, 0.0);
}
`;

export const LIT_PARTICLE_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
${LIGHTING}
${STAR}
${PARTICLE_FIRE}
${SMOKE_VEIL}
${SMOKE_CARVE_LOOK}
${SMOKE_LOOK_FS}
${WALL_CUT}
in vec2 vLocal;
in vec4 vColor;
in vec3 vWorld;
in vec3 vSun;
in vec3 vAmb;
flat in int vKind;
flat in float vSeed;
flat in float vStretch;
flat in vec2 vDir;
flat in uint vCarves;
flat in uint vRoots;
flat in float vCore;
flat in uint vLamps;
flat in uint vFlood;
flat in vec4 vCut;
out vec4 outColor;

/** Distance from q to a segment on the x axis from -h to h. */
float sdSegmentLen(vec2 q, float h) { return length(vec2(q.x - clamp(q.x, -h, h), q.y)); }

/**
 * Light on a soft round puff at local point q (its disc, |q| <= 1): the sun
 * (from the vertex) turned by the puff's sphere normal, wrapped so the far
 * side is not black, plus the sky and lamps; \`bump\` tilts it (folds).
 */
vec3 puffLight(vec2 q, float bump) {
  float q2 = min(dot(q, q), 1.0);
  vec2 perp = vec2(-vDir.y, vDir.x);
  vec2 qw = vDir * q.x + perp * q.y;
  vec3 n = normalize(vec3(qw, sqrt(1.0 - q2) + bump));
  float wrap = clamp((dot(n, uSunDir.xyz) + 0.45) / 1.45, 0.0, 1.0);
  return vSun * wrap + vAmb * (0.7 + 0.3 * n.z);
}

/** A local normal (x along the particle's direction, y across) in world axes. */
vec3 worldN(vec3 n) {
  vec2 perp = vec2(-vDir.y, vDir.x);
  return normalize(vec3(vDir * n.x + perp * n.y, n.z));
}

/**
 * Every kind of lit particle, one path out: the kinds lit by the world set the lighting's inputs and shade() is
 * called once below, and every kind leaves through the one fog-and-mist tail (ANGLE's D3D compiler, FXC, inlines each
 * call site: the lighting and the mist were in the program once per kind). The emissive kinds finish as they did —
 * their own alpha (\`own\`), the mist only.
 */
void main() {
  if (vCut.w > 0.5 && wallBetween(vCut.xy, vWorld.xy)) discard;
  float r = length(vLocal);
  float a;
  vec3 col = vec3(0.0);
  bool fog = true;
  vec2 fogAt = vWorld.xy;
  // Lit by the world (shade() below): its normal, albedo, specular and gloss.
  bool lit = false;
  vec3 n = vec3(0.0, 0.0, 1.0);
  vec3 alb = vec3(0.0);
  float spec = 0.0;
  float gloss = 8.0;
  // Its alpha is its own (not faded at the quad's rim nor by vColor.a below).
  bool own = false;
  if (vKind == 0 || vKind == 1 || vKind == 21) {
    // Puff (soft, a little noise so clouds do not look like discs; a shade on the floor too) and dust mote: lit per vertex.
    a = vKind == 1 ? exp(-r * r * 5.0) : exp(-r * r * 2.6) * (0.75 + 0.25 * vnoise(vLocal * 2.5 + vWorld.xy * 1.7));
    col = vColor.rgb * puffLight(vLocal * 0.8, 0.0);
  } else if (vKind == 7 || vKind == 12) {
    // Smoke: a lumpy ball that turns slowly, dense inside, lit as a sphere (bright toward the sun,
    // dark in its folds and on the far side). A cloud's own puffs (12) are cut by the holes carved
    // through it: a clean tunnel along a bullet's line, swirling shut as it refills.
    // Its shape (smoke-look.ts): firm at the cloud's heart (vCore), frayed and drifting at its rim.
    float nz;
    a = smokeBody(vLocal, r, vSeed, vWorld.xy, vKind == 12, vCore, nz);
    if (vKind == 12) a *= (1.0 - carveOpen(vWorld.xy, vCarves, vRoots)) * veilBubble(vWorld.xy) * (vFlood != 0u ? floodPuff(vWorld.xy, vFlood) : 1.0);
    col = vColor.rgb * puffLight(vLocal * 0.85, (nz - 0.5) * 0.6) * (0.8 + 0.3 * nz);
    // The lights that cross smoke light a cloud's puffs per fragment (smoke-look.ts smokePuffLamps).
#ifndef NO_SMOKE_LIGHT
    if (vKind == 12 && a > 0.003) col += vColor.rgb * smokePuffLamps(vWorld, vLamps) * (0.8 + 0.3 * nz);
#endif
    fog = false;
  } else if (vKind == 13) {
    // Gas: a low, wispy haze — its fine lumps flow on the wind and turn slowly, warped into tendrils, thin at
    // its edges and between the wisps; lit per vertex as smoke (the sun, the sky, lamps and fires).
    vec2 w = vWorld.xy * 0.8 - uEnv.xy * TIME * 0.32;
    float t = TIME * 0.21 + vSeed * 6.2832;
    vec2 warp = vec2(vnoise(w + vec2(t, 1.7)), vnoise(w * 1.3 + vec2(4.1, t))) - 0.5;
    float nz = vnoise(w * 1.6 + warp * 2.6) * 0.62 + vnoise(w * 3.7 - warp * 1.4 + 9.3) * 0.38;
    float body = 1.0 - smoothstep(0.25, 1.0, r + (0.5 - nz) * 0.75);
    a = body * (0.18 + 0.95 * smoothstep(0.32, 0.78, nz));
    col = vColor.rgb * puffLight(vLocal * 0.6, (nz - 0.5) * 0.35) * (0.75 + 0.4 * nz);
    fog = false;
  } else if (vKind == 4) {
    // Casing: a brass capsule along its direction; a cylinder normal across it catches the light.
    vec2 q = vec2(vLocal.x * vStretch, vLocal.y);
    float half2 = max(vStretch - 1.0, 0.0);
    float d = sdSegmentLen(q, half2);
    a = 1.0 - smoothstep(0.72, 0.9, d);
    float across = clamp(q.y / 0.8, -1.0, 1.0);
    n = worldN(vec3(0.0, across, sqrt(1.0 - across * across)));
    float mouth = smoothstep(half2 - 0.1, half2 + 0.3, q.x) * (1.0 - smoothstep(0.35, 0.6, abs(q.y)));
    alb = vColor.rgb * (1.0 - mouth * 0.75);
    lit = true;
    spec = 1.4;
    gloss = 48.0;
  } else if (vKind == 5) {
    // Slab: a flat chip with a ragged outline; its facet tilts by the seed.
    vec2 q = vec2(vLocal.x * vStretch, vLocal.y);
    float ang = atan(q.y, q.x);
    float edge = 0.78 + 0.16 * sin(ang * 3.0 + vSeed * 20.0) + 0.08 * sin(ang * 5.0 + vSeed * 9.0);
    float d = length(vec2(vLocal.x, vLocal.y)) - edge;
    a = 1.0 - smoothstep(-0.08, 0.04, d);
    n = worldN(normalize(vec3(sin(vSeed * 40.0) * 0.5, cos(vSeed * 23.0) * 0.5, 1.0)));
    float rim = smoothstep(-0.25, 0.0, d);
    alb = vColor.rgb * (1.0 - rim * 0.35);
    lit = true;
    spec = 0.25;
    gloss = 18.0;
  } else if (vKind == 17) {
    // Beam core (the laser rifle): emissive over the scene, so it holds its colour by day. vLocal as the glow
    // beam's (half widths, x from the head back to -vStretch, round caps). White-hot along its middle (vColor:
    // the core's HDR colour), its colour saturating toward its edges; a fine crackle running along it.
    float len = max(vStretch, 1e-3);
    float past = vLocal.x > 0.0 ? vLocal.x : max(-len - vLocal.x, 0.0);
    float d2 = past * past + vLocal.y * vLocal.y;
    float body = exp(-d2 * 2.4);
    float hot = exp(-d2 * 9.0);
    float w = dot(vWorld.xy, vDir);
    float crackle = 0.88 + 0.12 * vnoise(vec2(w * 16.0 - TIME * 70.0, vSeed * 17.0 + TIME * 23.0));
    a = clamp(body * 1.7, 0.0, 1.0) * vColor.a;
    vec3 c = vColor.rgb;
    vec3 sat = c / max(max(c.r, c.g), max(c.b, 1e-4));
    col = mix(c * sat * sat * 0.8, c * 1.15, smoothstep(0.25, 0.85, hot)) * crackle;
    own = true;
    fog = false;
  } else if (vKind == 20) {
    // Wire (a taser's): a thin lit cylinder, placed as the beam (half widths, x from the head back to -vStretch,
    // round caps); a soft edge a pixel wide, the light across it as a tube's, a sheen along its lacquer.
    float len = max(vStretch, 1e-3);
    float past = vLocal.x > 0.0 ? vLocal.x : max(-len - vLocal.x, 0.0);
    float d = length(vec2(past, vLocal.y));
    a = (1.0 - smoothstep(0.45, 1.0, d)) * vColor.a;
    float across = clamp(vLocal.y, -0.95, 0.95);
    n = worldN(vec3(0.0, across, sqrt(1.0 - across * across)));
    alb = vColor.rgb;
    lit = true;
    spec = 1.1;
    gloss = 36.0;
    own = true;
  } else if (vKind == 18) {
    // Molten spot on a wall face (the laser rifle): emissive; vColor its heat's colour (HDR) and how much of it
    // still glows; hotter toward its heart, a ragged rim of cooling slag, the melt stirring.
    float ang = atan(vLocal.y, vLocal.x);
    float nz = vnoise(vLocal * 3.2 + vec2(vSeed * 31.0, TIME * 0.9));
    float edge = 0.78 + 0.12 * sin(ang * 4.0 + vSeed * 20.0) + 0.07 * sin(ang * 7.0 + vSeed * 9.0) + (nz - 0.5) * 0.22;
    float body = 1.0 - smoothstep(edge * 0.5, edge, r);
    float heart = exp(-r * r * 5.0);
    a = body * vColor.a;
    col = vColor.rgb * (0.45 + heart * 0.95) * (0.85 + 0.3 * nz);
    own = true;
    fog = false;
  } else if (vKind == 10) {
    // Tracer core: an emissive streak over the scene, so it holds its colour on sunlit sand (the glow
    // batch adds the halo that blooms). vLocal in half widths, x from the head (negative behind it):
    // white-hot along the middle and at the head, burning orange at the edges, fading toward the tail.
    float len = max(vStretch, 1e-3);
    float t = clamp(1.0 + vLocal.x / len, 0.0, 1.0);
    float yy = vLocal.y * vLocal.y;
    float hx = max(vLocal.x, 0.0);
    float cap = exp(-hx * hx * 1.6);
    float along = vLocal.x < 0.0 ? pow(t, 1.2) : 1.0;
    float body = exp(-yy * 1.8) * along * cap;
    float heat = exp(-yy * 4.5) * cap * mix(0.3, 1.0, t * t);
    a = clamp(body * 1.45, 0.0, 1.0) * vColor.a;
    // HDR ratios chosen through the tone curve: deep orange edges, orange-yellow flame, a yellow-white core.
    float I = vColor.r;
    col = mix(I * vec3(0.9, 0.16, 0.03), I * vec3(1.0, 0.42, 0.08), smoothstep(0.15, 0.55, heat));
    col = mix(col, I * vec3(1.05, 0.88, 0.55), smoothstep(0.6, 0.95, heat));
    own = true;
    fog = false;
  } else if (vKind == 11 || vKind == 14 || vKind == 15 || vKind == 16 || vKind == 19) {
    // Fire (particle-fire.ts): a small flame (11; 14 and 15, a pool's old slices and fuel, as it: the pools are
    // volumes now, entity-fire.ts), a flare's core (16), a blob of a flamethrower's stream (19) — emissive over the
    // scene, so they hold their colour by day.
    vec4 f = vKind == 19 ? fireStream(vLocal, r, vSeed, vColor)
      : vKind == 16 ? fireCore(vLocal, r, vSeed, vColor)
      : fireBall(vLocal, r, vSeed, vColor);
    a = f.a;
    col = f.rgb;
    own = true;
    fog = false;
  } else if (vKind == 9) {
    // Flare: an emissive muzzle-flash star that covers what is under it (unlit, unfogged).
    vec2 q = vec2(vLocal.x * vStretch, vLocal.y);
    float k = starShape(q, vStretch, vSeed);
    a = clamp(k * 1.5, 0.0, 1.0);
    // HDR ratios chosen through the tone curve: deep orange tips, orange-yellow tongues, and white only
    // in the small hot core (where the tongues overlap they would add up to a white ball).
    float I = vColor.r;
    col = mix(I * vec3(0.85, 0.14, 0.025), I * vec3(1.0, 0.45, 0.08), smoothstep(0.2, 1.1, k));
    col = mix(col, I * vec3(1.1, 0.95, 0.7), clamp(exp(-dot(q, q) * 9.0), 0.0, 1.0));
    fog = false;
  } else if (vKind == 8) {
    // Brick: a rounded box with a bevelled rim (a magazine, a block of debris).
    vec2 q = vec2(vLocal.x * vStretch, vLocal.y);
    vec2 b = vec2(vStretch - 0.12, 0.88);
    vec2 e = abs(q) - b + 0.22;
    float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.22;
    a = 1.0 - smoothstep(-0.06, 0.04, d);
    float bevel = smoothstep(-0.3, 0.0, d);
    vec2 g = normalize(max(e, vec2(0.0)) + vec2(1e-4));
    n = worldN(normalize(vec3(g * bevel * 1.2, 1.0)));
    alb = vColor.rgb * (1.0 - bevel * 0.2);
    lit = true;
    spec = 0.45;
    gloss = 30.0;
  } else if (vKind == 6) {
    // Wall mark (bullet hole): a dark pit, a pale chipped ring, a few cracks; shaded as the wall face.
    float ang = atan(vLocal.y, vLocal.x);
    float jag = 0.06 * sin(ang * 5.0 + vSeed * 30.0) + 0.04 * sin(ang * 9.0 + vSeed * 13.0);
    float pit = 1.0 - smoothstep(0.26, 0.34, r + jag * 0.5);
    float ring = (1.0 - smoothstep(0.5, 0.72, r + jag)) * (1.0 - pit);
    float crack = 0.0;
    for (int i = 0; i < 3; i++) {
      float ca = vSeed * 17.0 + float(i) * 2.1;
      vec2 u = vec2(cos(ca), sin(ca));
      float along = dot(vLocal, u);
      float off = abs(vLocal.x * u.y - vLocal.y * u.x);
      crack = max(crack, (1.0 - smoothstep(0.012, 0.03, off)) * step(0.2, along) * (1.0 - smoothstep(0.55, 0.95, along)));
    }
    a = max(pit, max(ring * 0.75, crack * 0.8)) * (1.0 - smoothstep(0.92, 1.0, r));
    alb = mix(vColor.rgb * 1.35, vColor.rgb * 0.12, max(pit, crack * 0.6));
    n = normalize(vec3(vDir, 0.0));
    lit = true;
    spec = 0.0;
    gloss = 8.0;
    fogAt = vWorld.xy + vDir * 0.1;
  } else {
    // Chunk and droplet: small solid bits with a rounded top; droplets are wet and glint.
    bool drop = vKind == 3;
    a = 1.0 - smoothstep(drop ? 0.5 : 0.7, drop ? 0.9 : 0.85, r);
    n = normalize(vec3(vLocal * (drop ? 0.6 : 0.8), 1.0));
    alb = vColor.rgb;
    lit = true;
    spec = drop ? 0.6 : 0.05;
    gloss = drop ? 40.0 : 8.0;
  }
  if (!own) a *= (1.0 - smoothstep(0.92, 1.0, r)) * vColor.a;
  if (a < 0.003) discard;
  if (lit) col = shade(vWorld, n, alb, spec, gloss, 1.0);
  // The fog of war where it is judged, the weather's mist where it is (smoke and the emissive kinds: the mist only).
  vec3 mistAt = vWorld;
  if (fog) {
    col = warFogAt(col, fogAt, vWorld.z);
    mistAt = vec3(fogAt, vWorld.z);
  }
  col = applyMist(col, mistAt);
  outColor = vec4(col * a, a);
}
`;
