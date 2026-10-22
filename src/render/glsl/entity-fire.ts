/**
 * Fire as a volume (the fire-look track): a burning pool, a body on fire, a burning hull or wreck, a blast's
 * fireball — each one quad at the top of its flames, its fragments marching the view ray down through them, front
 * to back, so the flames take the camera's own perspective (a tall tongue leans out toward the view's edge, as a
 * wall's top does):
 *
 *  - flames: distinct tongues rising off their roots — patches of fuel burning hardest, wandering and flickering,
 *    with gaps between them where the ground (or the hull) shows — through 3-D turbulence climbing faster than it
 *    swirls: each tongue narrows as it rises and its tip breaks off; it leans downwind (and trails a body that runs),
 *    taller and clinging where it licks up a wall; at a pool's rim they lean in toward its heart (the fire draws its air
 *    in), and they sway. Each is a ragged solid shape, the air beside it clear; seen from above, leaning, it shows its
 *    whole length: a yellow-white heart at its root, a saturated orange body, a deep red tip.
 *  - colour: a blackbody's (`fireRamp`, made for the tone curve): saturated orange bodies, deep red tips and torn
 *    flamelets, yellow-white only in the small hearts at the roots;
 *  - smoke: a soft dark crown of soot over the tips, lit by the sky and the sun and, close over the flames, by them;
 *  - what stops the ray: a wall or a block (the tile height field), the body or the hull that burns.
 *
 * Flame is a glowing gas (emission and a little absorption: thin tongues show the ground through them and add up
 * where they overlap, a thick heart reads solid), shaped by buoyant turbulence — two octaves of rising 3-D noise, the
 * second warped by the first, and a fine one tearing the edges. Under a pool's flames its fuel burns (a rippling
 * glow); on a burning hull, embers glow where the ray meets it. Each pixel starts its steps at its own offset
 * (a hash, new each frame), so the fixed steps never cut the flames into terraces.
 *
 * The CPU side (client/fire-volume.ts) places the quad over the volume's projection and fills:
 *   uP[0] = base x, y; its ground (m); seed
 *   uP[1] = mode (FIRE_MODE), flame height H (m), a, b (a pool's radius; a box's half extents; m)
 *   uP[2] = brightness (HDR), heat at the root (0..1), soot (0..1), how much of it shows (0..1)
 *   uP[3] = lean x, y (m per m of height), a box's rotation or a ball's age (0..1), grain (noise per m)
 *   uExtra[0] = a pool's flood window (x0, y0, w, h in tiles; w 0: none) · uExtra[1..4] its rows (row j: lane j % 4
 *   of uExtra[1 + j / 4], tile x0 + i at bit i)
 *   uExtra[5] = a body: its top (m), its back (unit x, y) · a box: the hull's top, the flames' base (m over ground)
 *     · a ball: its centre's height and its radius (m over ground), 1 when a wall stands within its reach (it is cut
 *     at the wall's line at any height, as a blast's fire always is: glsl/wall-cut.ts)
 *   uExtra[6] = the march: its top and bottom (m, absolute), the ambient on its smoke (how lit by the sky and sun)
 *   uExtra[7] = how far its footprint reaches round its base (m: a ray passing further off is skipped), 1 when a
 *   wall or a block stands within reach (each step then tests the tile height field: the ray ends at a face), its
 *   steps (at most FIRE_STEPS: fewer for a small fire)
 */
import { FLOOD_EDGE } from "../../client/smoke-flood";
import { WALLDIST_MAX } from "../level-textures";
import { ENTITY_PRELUDE } from "./entity-common";
import { FIRE_RAMP } from "./particle-fire";
import { WALL_CUT } from "./wall-cut";

/** The volume's modes (client/fire-volume.ts FIRE_MODE mirrors them). */
export const FIRE_MODES = { pool: 0, body: 1, box: 2, ball: 3 } as const;

/** Steps down the ray through the volume at most (a fire's own count is in its uExtra[7].z). */
export const FIRE_STEPS = 32;

export const FIRE_FS = /* glsl */ `${ENTITY_PRELUDE}
${WALL_CUT}
${FIRE_RAMP}
#define FIRE_STEPS ${FIRE_STEPS}
#define F_POOL ${FIRE_MODES.pool}
#define F_BODY ${FIRE_MODES.body}
#define F_BOX ${FIRE_MODES.box}
#define F_BALL ${FIRE_MODES.ball}
#define F_FLOOD_FROM ${FLOOD_EDGE.from.toFixed(4)}
#define F_FLOOD_TO ${FLOOD_EDGE.to.toFixed(4)}
#define F_WALLDIST ${WALLDIST_MAX.toFixed(1)}
// Flame is a glowing gas: what it absorbs per metre at full density (a thin tongue shows the ground through it, a
// thick heart reads solid), and what it gives off (a little over what it absorbs: a deep flame is as bright as its
// colour, and the overlapping thin ones add up). A fireball's is thick.
#define FLAME_ABSORB 7.0
#define FLAME_EMIT 7.6
#define BALL_SIGMA 11.0
// How far into a tongue (in its field) its edge softens to its body.
#define FLAME_EDGE 0.15
#define SOOT_SIGMA 1.8

/** 3-D value noise: 2-D value noise in layers along z, blended (each layer shifted its own way). */
float fnoise3(vec3 p) {
  float i = floor(p.z);
  float f = p.z - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 o0 = fract(vec2(0.1371, 0.3179) * i) * 97.0;
  vec2 o1 = fract(vec2(0.1371, 0.3179) * (i + 1.0)) * 97.0;
  return mix(vnoise(p.xy + o0), vnoise(p.xy + o1), f);
}

/** The pool's flood fills tile t (0 or 1). */
float fireFloodTile(ivec2 t) {
  vec4 W = uExtra[0];
  ivec2 l = t - ivec2(floor(W.xy + 0.5));
  if (l.x < 0 || l.y < 0 || l.x >= int(W.z + 0.5) || l.y >= int(W.w + 0.5)) return 0.0;
  float row = dot(uExtra[1 + (l.y >> 2)], vec4(equal(ivec4(l.y & 3), ivec4(0, 1, 2, 3))));
  return float((uint(row + 0.5) >> uint(l.x)) & 1u);
}

/** How much of the pool's flood is at p: 1 inside, thinning to 0 at the face of a tile it does not fill. */
float fireFlood(vec2 p) {
  if (uExtra[0].z < 0.5) return 1.0;
  vec2 q = p - 0.5;
  ivec2 t = ivec2(floor(q));
  vec2 f = q - vec2(t);
  float a = mix(fireFloodTile(t), fireFloodTile(t + ivec2(1, 0)), f.x);
  float b = mix(fireFloodTile(t + ivec2(0, 1)), fireFloodTile(t + ivec2(1, 1)), f.x);
  return smoothstep(F_FLOOD_FROM, F_FLOOD_TO, mix(a, b, f.y));
}

/** p rotated by -rot (into a box's frame). */
vec2 fireTurn(vec2 p, float rot) {
  float c = cos(rot);
  float s = sin(rot);
  return vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
}

/**
 * What each pixel works out once, before its steps (the noise that need not change along its ray): a slight warp of
 * the turbulence, a footprint's ragged rim and its patches of taller flame, at the ray's middle; where a wall is.
 */
vec2 gWarp = vec2(0.0);
float gRim = 0.5;
float gTall = 0.5;
/** A pool's flames by a wall lean in to it as they climb (they cling to its face): m per m of height, toward it. */
vec2 gToWall = vec2(0.0);
/** How near a wall the ray is (0..1): its flames cling to the wall rather than lean in over the pool. */
float gWallNear = 0.0;
/** The flames' slow sway here (m per m of height): a tongue bends one way, then another. */
vec2 gSway = vec2(0.0);

/**
 * The fire at p (x, y in the world; z over its ground): its tongues' field f (positive inside a tongue, its value
 * how deep), their density (returned), temperature T, the soot's density, how warmly the flames under it light that
 * soot, and whether p is inside what burns (the ray stops). Cheap tests first: a step outside the volume's bounds
 * costs no noise.
 */
float fireAt(vec3 p, int mode, float t, out float f, out float T, out float soot, out float warm, out bool stop) {
  float H = uP[1].y;
  vec2 c = uP[0].xy;
  vec2 lean = uP[3].xy;
  float grain = uP[3].w;
  f = -1.0;
  T = 0.0;
  soot = 0.0;
  warm = 0.0;
  stop = false;
  if (mode == F_BALL) {
    // A ball of fire: swelling and rising, its surface boiling out in tongues and rolling up and out; white-hot at
    // its heart at first, cooling outward and as it ages, its outside turning to a dark rolling cloud.
    float R = uExtra[5].y;
    float age = uP[3].z;
    vec3 v = (p - vec3(c, uExtra[5].x)) / R;
    float d = length(v);
    if (d > 1.45) return 0.0;
    vec3 q = v * grain + vec3(gWarp * 0.5, -t * 1.3);
    float N = fnoise3(q) * 0.6 + vnoise(q.xy * 2.2 + vec2(q.z * 1.7, 4.1)) * 0.4;
    float s = d - (N - 0.5) * 0.9;
    f = 0.86 - s;
    float dens = smoothstep(0.0, 0.12, f);
    float hot = 1.0 - smoothstep(0.0, 0.8, s);
    T = clamp(uP[2].y * (1.06 - 1.15 * age) * (0.45 + 0.65 * hot) + (N - 0.5) * 0.35, 0.0, 1.0);
    float smoke = smoothstep(0.3, 0.85, age * 1.1 + (s - 0.5) * 0.9 + (0.5 - N) * 0.6);
    soot = dens * smoke * uP[2].z;
    warm = (1.0 - age) * (1.0 - smoothstep(0.4, 1.2, s));
    return dens * (1.0 - smoke);
  }
  // Where its flames rise from (b: the point of the ground a flame at p rose off, leaned), how much of its fuel is
  // there (foot), where it burns hardest this moment (root), and how high p is in its flames (h: 0 at the root, 1 at
  // the tallest tips).
  float foot;
  float root;
  float h;
  // How tall its tongues stand here (a share of its flames' height): its patches of taller flame.
  float tall;
  float z0 = 0.0;
  vec2 b;
  // How much of the pool's flood is under its drifting soot (it never crosses the flood's walls).
  float sfl = 1.0;
  if (mode == F_BODY) {
    // A body on fire: its clothes burning — tongues licking up round it, more over its shoulders and its back,
    // gathering over its head; the body itself hides what burns behind it.
    float top = uExtra[5].x;
    vec2 d = p.xy - c;
    float rr = dot(d, d);
    if ((p.z < top - 0.3 && rr < 0.034) || (p.z < top - 0.02 && rr < 0.013)) {
      stop = true;
      return 0.0;
    }
    z0 = 0.35;
    b = p.xy - (lean + gSway * 0.6) * max(p.z - z0, 0.0);
    vec2 o = b - c;
    float rho = length(o);
    float tip = top + H;
    float env = mix(0.46, 0.16, smoothstep(top - 0.4, tip, p.z));
    if (rho > env || p.z < z0) return 0.0;
    float back = rho > 1e-3 ? dot(o / rho, uExtra[5].yz) : 0.0;
    float shoulders = 1.0 - smoothstep(0.0, 0.45, abs(p.z - (top - 0.32)));
    foot = 1.0 - smoothstep(env * 0.55, env, rho);
    h = (p.z - z0) / max(tip - z0, 0.2);
    if (h > 1.6 || foot <= 0.002) return 0.0;
    // Tongues round it: where round the body (its angle) the clothes burn hardest this moment.
    float ang = atan(o.y, o.x);
    root = vnoise(vec2(ang * 1.9 + t * 0.6, p.z * 1.1 - t * 0.9 + uP[0].w * 9.0)) * 0.7 + 0.22 + 0.15 * back + 0.25 * shoulders;
    tall = 1.0;
  } else if (mode == F_BOX) {
    // A hull burning: big tongues rolling up out of its openings and along its edges (from lower down there: they
    // lick up its sides), the black column beside them; the hull hides what burns inside it.
    vec2 ab = uP[1].zw;
    float rot = uP[3].z;
    vec2 l = fireTurn(p.xy - c, rot);
    if (p.z < uExtra[5].x && abs(l.x) < ab.x && abs(l.y) < ab.y) {
      stop = true;
      return 0.0;
    }
    // Its tongues lean on the wind, sway, and those off its sides lean in over it (the fire draws its air in).
    vec2 inward = vec2(sin(rot), -cos(rot)) * sign(l.y) * 0.3 * smoothstep(0.3, 1.0, abs(l.y) / ab.y);
    b = p.xy - (lean + gSway + inward) * max(p.z - uExtra[5].y, 0.0);
    l = fireTurn(b - c, rot);
    float sd = sdRoundBox(l, ab, min(ab.x, ab.y) * 0.45);
    if (sd > 0.5) return 0.0;
    float edge = 1.0 - smoothstep(0.08, 0.42, abs(sd + 0.12));
    vec2 cab = (l - vec2(ab.x * 0.38, 0.0)) / vec2(0.75, ab.y * 0.75);
    vec2 bed = (l + vec2(ab.x * 0.42, 0.0)) / vec2(0.95, ab.y * 0.8);
    float opening = max(1.0 - smoothstep(0.35, 1.0, length(cab)), 1.0 - smoothstep(0.35, 1.0, length(bed)));
    foot = max(edge, opening) * (1.0 - smoothstep(0.15, 0.5, sd + (gRim - 0.5) * 0.4));
    z0 = uExtra[5].y - 0.4 * edge * (1.0 - opening);
    h = (p.z - z0) / H;
    if (h < 0.0 || h > 1.6 || foot <= 0.002) return 0.0;
    root = vnoise(b * 1.7 + vec2(t * 0.19, -t * 0.16) + uP[0].w * 11.0);
    tall = 0.55 + 0.7 * gTall;
  } else {
    // A pool: its fuel's footprint (its flood: never past a wall), ragged at its rim; patches of taller flame
    // wandering over it, taller still where it licks up a wall.
    // Its tongues lean on the wind and sway; those at its rim lean in toward its heart (the fire draws its air in),
    // those by a wall cling to it instead.
    vec2 toC = c - p.xy;
    float dc = length(toC);
    vec2 inward = dc > 1e-3 ? toC / dc * 0.5 * smoothstep(0.3, 0.95, dc / uP[1].z) * (1.0 - gWallNear) : vec2(0.0);
    b = p.xy - (lean + gToWall + gSway + inward) * p.z;
    float rim = length(b - c) / uP[1].z + (gRim - 0.5) * 0.6;
    if (rim > 1.0) return 0.0;
    foot = (1.0 - smoothstep(0.62, 1.0, rim)) * fireFlood(b);
    float wall = 1.0 - smoothstep(0.08, 0.85, wallDistAt(b).g * F_WALLDIST);
    h = p.z / (H * (1.0 + 1.0 * wall));
    if (h > 1.6 || foot <= 0.002) return 0.0;
    tall = 0.5 + 0.75 * gTall;
    root = vnoise(b * 2.3 + vec2(t * 0.23, -t * 0.19) + uP[0].w * 17.0);
    sfl = fireFlood(b - lean * p.z * 1.5);
  }
  if (foot <= 0.002 || h > 1.6) return 0.0;
  // Buoyant turbulence climbing through the flames: its features rise faster than they swirl (stretched upward:
  // tongues, not lumps), a second octave warped by the first (the eddies a rising flame rolls up), a fine one
  // tearing their edges into flamelets.
  float zr = p.z - z0;
  vec3 q = vec3(b * grain + gWarp, zr * grain * 0.55 - t * grain * 0.95);
  float n1 = fnoise3(q);
  vec3 q2 = q * vec3(2.07, 2.07, 1.6) + vec3(n1 * 1.4, -n1 * 1.1, -t * 1.7);
  float n2 = fnoise3(q2);
  float n3 = vnoise(q2.xy * 3.3 + vec2(q2.z * 0.45, 7.1));
  float N = n1 * 0.52 + n2 * 0.3 + n3 * 0.18;
  N = clamp((N - 0.5) * 1.9 + 0.5, 0.0, 1.0);
  // Each root raises a tongue as tall as it burns hard; over all of its fuel a low sheet of flame (a pool's surface
  // burns everywhere); the turbulence tears the tongue's edges, more so the higher it is, and lifts flamelets off.
  float hr = smoothstep(0.22, 0.78, root) * tall;
  float sheet = (1.0 - smoothstep(0.0, 0.16, h)) * 0.22;
  f = max(hr - h, sheet - h * 0.6) + (N - 0.5) * (0.26 + 0.7 * h) - (1.0 - foot) * 0.9;
  // Soft: a flame is a glowing gas, its edge a thinning glow; its thick heart is what reads solid.
  float dens = smoothstep(-0.02, FLAME_EDGE, f) * (0.3 + 0.7 * smoothstep(0.0, 0.3, f)) * (0.3 + 1.3 * n3 * n3);
  // Hottest deep in a tongue and low: a yellow-white heart, a saturated orange body, a deep red at the tips and in
  // the torn flamelets; streaked by the turbulence.
  float core = smoothstep(0.0, 0.42, f);
  T = uP[2].y * (0.3 + 0.72 * core) * (1.0 - 0.55 * clamp(h, 0.0, 1.0)) + (n1 - 0.5) * 0.16 + (n2 - 0.5) * 0.2 + (n3 - 0.5) * 0.12;
  // The soot off its tips: a billowing dark shell over and round the upper flames, warm close over them.
  soot = uP[2].z * foot * sfl * smoothstep(0.3, 0.8, h) * smoothstep(-0.6, -0.12, f) * (1.0 - smoothstep(-0.12, 0.05, f)) * (0.35 + 1.3 * n2);
  // And soot torn into the cooler upper flames: dark wisps through their tips (a fuel fire burns dirty).
  soot += uP[2].z * dens * smoothstep(0.3, 0.7, h) * (1.0 - smoothstep(0.3, 0.5, T)) * 1.4;
  warm = 1.0 - smoothstep(0.6, 1.6, h);
  return dens;
}

/** A pool's fuel at ground point xy (0..1): where its surface burns, under the flames. */
float fireBed(vec2 xy) {
  float rim = length(xy - uP[0].xy) / uP[1].z + (gRim - 0.5) * 0.6;
  return (1.0 - smoothstep(0.5, 0.95, rim)) * fireFlood(xy);
}

void main() {
  float ground = uP[0].z;
  float zTop = uExtra[6].x;
  float zBot = uExtra[6].y;
  float I = uP[2].x;
  float shows = uP[2].w;
  int mode = int(uP[1].x + 0.5);
  float t = TIME + uP[0].w * 61.0;
  // The view ray through this fragment: at height z it is over cam + rel · (CAM_H − z).
  vec2 rel = (vWorld - uCam.xy) / (CAM_H - uEnt.z);
  // A ball by a wall: not past the wall's line, at any height (judged where the ray passes its heart's height).
  if (mode == F_BALL && uExtra[5].z > 0.5 && wallBetween(uP[0].xy, uCam.xy + rel * (CAM_H - ground - uExtra[5].x))) discard;
  // A ray that passes wide of the footprint (as its flames lean: with the wind, and a pool's in to a wall) draws
  // nothing: skip it before any noise or step.
  vec2 lean = uP[3].xy;
  bool walls = uExtra[7].y > 0.5;
  vec2 b0 = uCam.xy + rel * (CAM_H - zTop) - lean * (zTop - ground);
  vec2 b1 = uCam.xy + rel * (CAM_H - zBot) - lean * (zBot - ground);
  vec2 seg = b1 - b0;
  float along = clamp(dot(uP[0].xy - b0, seg) / max(dot(seg, seg), 1e-6), 0.0, 1.0);
  float clings = mode == F_POOL && walls ? 0.4 * (zTop - ground) : 0.0;
  if (length(b0 + seg * along - uP[0].xy) > uExtra[7].x + clings) discard;
  // A hull's: nowhere near its box along the way (its flames lean in over it, and sway a little).
  if (mode == F_BOX) {
    vec2 ab = uP[1].zw;
    float rot = uP[3].z;
    float near = min(sdBox(fireTurn(b0 - uP[0].xy, rot), ab), min(sdBox(fireTurn(b1 - uP[0].xy, rot), ab), sdBox(fireTurn(b0 + seg * 0.5 - uP[0].xy, rot), ab)));
    if (near > 0.6 + 0.15 * (zTop - ground)) discard;
  }
  // Once a pixel: the turbulence's slight warp, a footprint's ragged rim and its taller patches, where the ray is midway.
  vec2 mid = uCam.xy + rel * (CAM_H - 0.5 * (zTop + zBot)) - lean * (0.5 * (zTop + zBot) - ground);
  vec2 wq = mid * uP[3].w * 0.43;
  gWarp = (vec2(vnoise(wq + vec2(t * 0.31, 3.1)), vnoise(wq + vec2(7.7, -t * 0.27))) - 0.5) * 0.7;
  if (mode == F_BOX || mode == F_POOL) {
    float k = mode == F_BOX ? 1.3 : 1.9;
    gRim = vnoise(mid * k + uP[0].w * 23.0);
    gTall = vnoise(mid * k * 0.47 + vec2(t * 0.25, -t * 0.2));
  }
  if (mode == F_POOL && walls) {
    // Where the wall is (down the wall distance's slope) and how near: its flames lean in to it.
    float w0 = wallDistAt(mid).g;
    vec2 slope = vec2(wallDistAt(mid + vec2(0.2, 0.0)).g - w0, wallDistAt(mid + vec2(0.0, 0.2)).g - w0);
    float near = 1.0 - smoothstep(0.1, 0.9, w0 * F_WALLDIST);
    if (dot(slope, slope) > 1e-8) gToWall = -normalize(slope) * near * 0.4;
    gWallNear = near;
  }
  gSway = (vec2(vnoise(mid * 0.6 + vec2(t * 0.7, 1.3)), vnoise(mid * 0.6 + vec2(4.7, -t * 0.6))) - 0.5) * 0.3;
  int steps = int(uExtra[7].z + 0.5);
  // The steps crowd toward the bottom of the march, where the flames are (its top is mostly their crown of soot); a
  // ball's are even.
  float span = zTop - zBot;
  float crowd = mode == F_BALL ? 1.0 : 1.6;
  // Each pixel's steps start at its own offset in the first stretch (a hash, new each frame): the steps' fixed heights
  // would cut a flame into terraces; offset, they leave only a fine grain that the eye (and the film grain over it)
  // averages away.
  int frame = int(TIME * 60.0) & 1023;
  float jit = 0.5 + 0.5 * (hash1(ivec2(gl_FragCoord.xy) + ivec2(frame * 131, frame * 71)) - 0.5);
  // Soot is lit by the sky and the sun, and close over the flames by them (a fire's smoke glows over it at night).
  vec3 amb = vec3(uExtra[6].z) * (uSky.rgb + uSunCol.rgb * max(uSunDir.z, 0.0) * 0.55);
  vec3 glowOn = fireRamp(0.55) * I * 0.3;
  float absorb = mode == F_BALL ? BALL_SIGMA : FLAME_ABSORB;
  float emit = mode == F_BALL ? BALL_SIGMA : FLAME_EMIT;
  vec3 col = vec3(0.0);
  float tr = 1.0;
  float zLast = zTop;
  bool ended = false;
  bool onHull = false;
  for (int i = 0; i < FIRE_STEPS + LOOP_ZERO; i++) {
    if (i >= steps) break;
    float u = 1.0 - (float(i) + jit) / float(steps);
    float z = zBot + span * pow(max(u, 0.0), crowd);
    float dz = span * crowd * pow(max(u, 1e-3), crowd - 1.0) / float(steps);
    vec2 xy = uCam.xy + rel * (CAM_H - z);
    zLast = z;
    // A wall's face or top, a block: the ray ends there.
    if (walls && heightAt(ivec2(floor(xy))) > z + 0.01) {
      ended = true;
      break;
    }
    float f;
    float T;
    float soot;
    float warm;
    bool stop;
    float dens = fireAt(vec3(xy, z - ground), mode, t, f, T, soot, warm, stop);
    if (stop) {
      ended = true;
      onHull = mode == F_BOX;
      break;
    }
    // Emission and absorption through the stretch: flame gives off its blackbody colour and absorbs a little, soot
    // absorbs and is lit by what lights it.
    float sa = dens * shows * absorb;
    float ss = soot * shows * SOOT_SIGMA;
    float s = sa + ss;
    if (s < 1e-4) continue;
    float a = 1.0 - exp(-s * dz);
    vec3 E = fireRamp(T) * I * dens * shows * emit + vec3(0.07, 0.064, 0.058) * (amb + glowOn * warm) * ss;
    col += tr * a * E / s;
    tr *= 1.0 - a;
    if (tr < 0.01) break;
  }
  // What the ray ends on, under the flames: a pool's burning fuel (a molten, rippling glow, brightest where its
  // flames root), a burning hull's glowing embers and blistering paint.
  if (tr > 0.01 && (onHull || (!ended && mode == F_POOL))) {
    vec2 xy = uCam.xy + rel * (CAM_H - (onHull ? zLast : ground));
    float bed;
    float hot;
    if (onHull) {
      float n = vnoise(xy * 3.1 + uP[0].w * 13.0) * 0.6 + vnoise(xy * 7.3 - vec2(t * 0.3, 0.0)) * 0.4;
      bed = smoothstep(0.55, 0.85, n) * 0.8;
      hot = 0.45 + 0.25 * vnoise(xy * 5.0 + vec2(0.0, t * 1.7));
    } else {
      float n = vnoise(xy * 4.3 + vec2(t * 0.6, -t * 0.45)) * 0.55 + vnoise(xy * 9.7 - vec2(t * 1.3, t * 0.9)) * 0.45;
      bed = fireBed(xy) * (0.55 + 0.45 * n);
      hot = uP[2].y * (0.55 + 0.35 * n);
    }
    float a = clamp(bed * shows, 0.0, 1.0) * 0.85;
    col += tr * a * fireRamp(hot) * I * 0.75;
    tr *= 1.0 - a;
  }
  float alpha = 1.0 - tr;
  if (alpha < 0.004 && dot(col, vec3(1.0)) < 0.004) discard;
  // The weather's mist over it, as over the lit fire.
  vec3 c = applyMist(col / max(alpha, 0.004), vec3(uCam.xy + rel * (CAM_H - zLast), zLast));
  outColor = vec4(c * max(alpha, 0.004), alpha);
}
`;
