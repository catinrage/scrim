/**
 * Fire as a volume (the fire-look track): a burning pool, a body on fire, a burning hull or wreck, a blast's
 * fireball — each one quad at the top of its flames, its fragments marching the view ray down through them, front
 * to back, so the flames take the camera's own perspective (a tall tongue leans out toward the view's edge, as a
 * wall's top does):
 *
 *  - flames: turbulent tongues — 3-D noise climbing through them (a tongue's tip breaks off and rises), domain
 *    warped, thinning with height: dense and yellow-white low and inside, orange, a deep red at the tips (a
 *    blackbody's colours, `fireRamp`); leaning downwind (and trailing a body that runs), taller where they lick up a
 *    wall; nearly opaque where they are thick, so they hold their colour on sunlit sand;
 *  - smoke: a dark crown of soot over the tips, lit by the sky and the sun and, close over the flames, by them;
 *  - what stops the ray: a wall or a block (the tile height field), the body or the hull that burns.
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
import { WALL_CUT } from "./wall-cut";

/** The volume's modes (client/fire-volume.ts FIRE_MODE mirrors them). */
export const FIRE_MODES = { pool: 0, body: 1, box: 2, ball: 3 } as const;

/** Steps down the ray through the volume (more for its first few: a jittered start hides the steps). */
export const FIRE_STEPS = 18;

export const FIRE_FS = /* glsl */ `${ENTITY_PRELUDE}
${WALL_CUT}
#define FIRE_STEPS ${FIRE_STEPS}
#define F_BODY ${FIRE_MODES.body}
#define F_BOX ${FIRE_MODES.box}
#define F_BALL ${FIRE_MODES.ball}
#define F_FLOOD_FROM ${FLOOD_EDGE.from.toFixed(4)}
#define F_FLOOD_TO ${FLOOD_EDGE.to.toFixed(4)}
#define F_WALLDIST ${WALLDIST_MAX.toFixed(1)}
// Opacity of flame and of soot per metre at full density.
#define FLAME_SIGMA 4.5
#define SOOT_SIGMA 1.7

/** 3-D value noise: 2-D value noise in layers along z, blended (each layer shifted its own way). */
float fnoise3(vec3 p) {
  float i = floor(p.z);
  float f = p.z - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 o0 = fract(vec2(0.1371, 0.3179) * i) * 97.0;
  vec2 o1 = fract(vec2(0.1371, 0.3179) * (i + 1.0)) * 97.0;
  return mix(vnoise(p.xy + o0), vnoise(p.xy + o1), f);
}

/** A blackbody's colour at T (0 a dull red .. 1 white-hot), its brightness rising steeply with it. */
vec3 fireRamp(float T) {
  vec3 c = mix(vec3(0.55, 0.045, 0.012), vec3(1.0, 0.2, 0.03), smoothstep(0.05, 0.35, T));
  c = mix(c, vec3(1.0, 0.46, 0.085), smoothstep(0.3, 0.6, T));
  c = mix(c, vec3(1.0, 0.74, 0.3), smoothstep(0.55, 0.85, T));
  c = mix(c, vec3(1.0, 0.92, 0.72), smoothstep(0.85, 1.0, T));
  return c * (0.1 + 1.5 * T * T);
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
 * What each pixel works out once, before its steps (the noise that need not change along its ray): the warp of the
 * turbulence, a footprint's ragged rim and its patches of taller flame, at the ray's middle.
 */
vec2 gWarp = vec2(0.0);
float gRim = 0.5;
float gTall = 0.5;
/** A pool's flames by a wall lean in to it as they climb (they cling to its face): m per m of height, toward it. */
vec2 gToWall = vec2(0.0);

/**
 * The fire at p (x, y in the world; z over its ground): its flames' density (returned), their temperature T, the
 * soot's density, how warmly the flames under it light that soot, and whether p is inside what burns (the ray stops).
 * Cheap tests first: a step outside the volume's bounds costs no noise.
 */
float fireAt(vec3 p, int mode, float t, out float T, out float soot, out float warm, out bool stop) {
  float H = uP[1].y;
  vec2 c = uP[0].xy;
  vec2 lean = uP[3].xy;
  float grain = uP[3].w;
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
    float s = d - (N - 0.5) * 0.85;
    float dens = 1.0 - smoothstep(0.72, 1.0, s);
    float hot = 1.0 - smoothstep(0.0, 0.8, s);
    T = clamp(uP[2].y * (1.08 - 1.1 * age) * (0.4 + 0.75 * hot) + (N - 0.5) * 0.4, 0.0, 1.0);
    float smoke = smoothstep(0.3, 0.85, age * 1.1 + (s - 0.5) * 0.9 + (0.5 - N) * 0.6);
    soot = dens * smoke * uP[2].z;
    warm = (1.0 - age) * (1.0 - smoothstep(0.4, 1.2, s));
    return dens * (1.0 - smoke);
  }
  float foot;
  float h;
  float z0 = 0.0;
  // How dense its flames are at most (a body's sheath is thinner: the body shows through it).
  float thin = 1.0;
  vec2 b;
  // How much of the pool's flood is under its drifting soot (it never crosses the flood's walls).
  float sfl = 1.0;
  if (mode == F_BODY) {
    // A body on fire: its clothes burning — a sheath of flame round it, more over its shoulders and its back,
    // gathering into tongues over its head; the body itself hides what burns behind it.
    float top = uExtra[5].x;
    vec2 d = p.xy - c;
    float rr = dot(d, d);
    if ((p.z < top - 0.3 && rr < 0.034) || (p.z < top - 0.02 && rr < 0.013)) {
      stop = true;
      return 0.0;
    }
    z0 = 0.3;
    b = p.xy - lean * max(p.z - z0, 0.0);
    vec2 o = b - c;
    float rho = length(o);
    float tip = top + H;
    float env = mix(0.4, 0.1, smoothstep(top - 0.4, tip, p.z));
    if (rho > env || p.z < z0) return 0.0;
    float back = rho > 1e-3 ? dot(o / rho, uExtra[5].yz) : 0.0;
    float shoulders = 1.0 - smoothstep(0.0, 0.4, abs(p.z - (top - 0.32)));
    foot = (1.0 - smoothstep(env * 0.55, env, rho)) * smoothstep(z0, z0 + 0.3, p.z) * (0.62 + 0.25 * back + 0.25 * shoulders);
    h = (p.z - z0) / max(tip - z0, 0.2);
    thin = 0.6;
  } else if (mode == F_BOX) {
    // A hull burning: flames rolling up out of it, wide and slow; the hull hides what burns inside it.
    vec2 ab = uP[1].zw;
    float rot = uP[3].z;
    z0 = uExtra[5].y;
    vec2 l = fireTurn(p.xy - c, rot);
    if (p.z < uExtra[5].x && abs(l.x) < ab.x && abs(l.y) < ab.y) {
      stop = true;
      return 0.0;
    }
    b = p.xy - lean * max(p.z - z0, 0.0);
    l = fireTurn(b - c, rot);
    float box = sdRoundBox(l, ab, min(ab.x, ab.y) * 0.7);
    if (box > 0.45 || p.z < z0) return 0.0;
    foot = 1.0 - smoothstep(-0.25, 0.12, box + (gRim - 0.5) * 0.6);
    h = (p.z - z0) / (H * (0.5 + 0.85 * gTall));
  } else {
    // A pool: its fuel's footprint (its flood: never past a wall), ragged at its rim; patches of taller flame
    // wandering over it, taller still where it licks up a wall.
    b = p.xy - (lean + gToWall) * p.z;
    float rim = length(b - c) / uP[1].z + (gRim - 0.5) * 0.45;
    if (rim > 1.0) return 0.0;
    foot = (1.0 - smoothstep(0.7, 1.0, rim)) * fireFlood(b);
    float wall = 1.0 - smoothstep(0.08, 0.85, wallDistAt(b).g * F_WALLDIST);
    h = p.z / (H * (0.45 + 0.85 * gTall) * (1.0 + 1.1 * wall));
    // Its soot drifts off downwind faster than the flames lean.
    sfl = fireFlood(b - lean * p.z * 1.5);
  }
  if (foot <= 0.002 || h > 1.5) return 0.0;
  // Turbulence climbing through the flames: warped, its features rising faster than they swirl.
  vec3 q = vec3(b * grain + gWarp, (p.z - z0) * grain * 0.85 - t * grain * 1.1);
  float N = fnoise3(q) * 0.62 + vnoise(q.xy * 2.13 + vec2(q.z * 1.7, 5.3)) * 0.38;
  N = clamp((N - 0.5) * 1.8 + 0.5, 0.0, 1.0);
  float f = N * (1.2 - h) - 0.28;
  // Thin at a tongue's edge and its tip (they veil little), thick in its heart.
  float dens = smoothstep(0.0, 0.22, f) * foot * thin;
  // Hot deep inside a tongue and low down; its edges and its tips a deep red.
  T = uP[2].y * (0.3 + 0.7 * smoothstep(0.0, 0.42, f)) * (1.0 - 0.6 * clamp(h, 0.0, 1.0));
  // The soot off its tips: a ragged dark crown where a tongue would climb on, warm close over the flames.
  soot = uP[2].z * foot * sfl * smoothstep(0.62, 0.95, h) * (1.0 - smoothstep(1.1, 1.5, h)) * smoothstep(0.4, 0.75, N);
  warm = 1.0 - smoothstep(0.7, 1.8, h);
  return dens;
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
  float clings = mode == 0 && walls ? 0.4 * (zTop - ground) : 0.0;
  if (length(b0 + seg * along - uP[0].xy) > uExtra[7].x + clings) discard;
  // Once a pixel: the turbulence's warp, a footprint's ragged rim and its taller patches, where the ray is midway.
  vec2 mid = uCam.xy + rel * (CAM_H - 0.5 * (zTop + zBot)) - uP[3].xy * (0.5 * (zTop + zBot) - ground);
  vec2 wq = mid * uP[3].w * 0.43;
  gWarp = (vec2(vnoise(wq + vec2(t * 0.37, 3.1)), vnoise(wq + vec2(7.7, -t * 0.31))) - 0.5) * 1.9;
  if (mode == F_BOX || mode == 0) {
    float k = mode == F_BOX ? 1.3 : 1.9;
    gRim = vnoise(mid * k + uP[0].w * 23.0);
    gTall = vnoise(mid * k * 0.47 + vec2(t * 0.25, -t * 0.2));
  }
  if (mode == 0 && walls) {
    // Where the wall is (down the wall distance's slope) and how near: its flames lean in to it.
    float w0 = wallDistAt(mid).g;
    vec2 slope = vec2(wallDistAt(mid + vec2(0.2, 0.0)).g - w0, wallDistAt(mid + vec2(0.0, 0.2)).g - w0);
    float near = 1.0 - smoothstep(0.1, 0.9, w0 * F_WALLDIST);
    if (dot(slope, slope) > 1e-8) gToWall = -normalize(slope) * near * 0.4;
  }
  int steps = int(uExtra[7].z + 0.5);
  float dz = (zTop - zBot) / float(steps);
  // Where each pixel starts its steps: interleaved gradient noise (a fine, even dither, not a grain).
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  // Soot is lit by the sky and the sun, and close over the flames by them (a fire's smoke glows over it at night).
  vec3 amb = vec3(uExtra[6].z) * (uSky.rgb + uSunCol.rgb * max(uSunDir.z, 0.0) * 0.55);
  vec3 glowOn = fireRamp(0.5) * I * 0.3;
  vec3 col = vec3(0.0);
  float tr = 1.0;
  float zLast = zTop;
  for (int i = 0; i < FIRE_STEPS + LOOP_ZERO; i++) {
    if (i >= steps) break;
    float z = zTop - (float(i) + jit) * dz;
    vec2 xy = uCam.xy + rel * (CAM_H - z);
    zLast = z;
    // A wall's face or top, a block: the ray ends there.
    if (walls && heightAt(ivec2(floor(xy))) > z + 0.01) break;
    float T;
    float soot;
    float warm;
    bool stop;
    float dens = fireAt(vec3(xy, z - ground), mode, t, T, soot, warm, stop);
    if (stop) break;
    float sf = dens * shows * FLAME_SIGMA;
    float ss = soot * shows * SOOT_SIGMA;
    float s = sf + ss;
    if (s < 1e-3) continue;
    float a = 1.0 - exp(-s * dz);
    vec3 S = (fireRamp(T) * I * sf + vec3(0.075, 0.068, 0.062) * (amb + glowOn * warm) * ss) / s;
    col += tr * a * S;
    tr *= 1.0 - a;
    if (tr < 0.01) break;
  }
  float alpha = 1.0 - tr;
  if (alpha < 0.004) discard;
  // The weather's mist over it, as over the lit fire.
  vec3 c = applyMist(col / alpha, vec3(uCam.xy + rel * (CAM_H - zLast), zLast));
  outColor = vec4(c * alpha, alpha);
}
`;
