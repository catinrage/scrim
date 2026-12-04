/**
 * Decal stamps (effects track): instanced quads splatted into the world decal
 * map (render/decals.ts), premultiplied RGBA blended over what is there. The
 * scene reads the map in applyDecals() (glsl/materials.ts): albedo × (1 − a) + rgb.
 *
 * Per instance: aA = x, y, drawn radius, rotation · aB = rgb, alpha ·
 * aC = kind, seed, true radius, surface height (−1: any) · aD = the shape's
 * parameters (the burn marks, glsl/burn-mark.ts). A stamp with a
 * height marks only the tiles whose ground is at that height (the tile
 * texture), so a scorch by a wall stays off the wall's top — and off the floor behind the wall (the
 * scorch is cut where a wall stands between it and its centre: wall-cut.ts). Shapes are built in metres, x along the
 * rotation (the direction a shot or a step went), edges softened by a texel
 * so small marks still land on the grid.
 */
import { BURN_SIZE, DECAL_KIND, DECAL_RES } from "../decal-layout";
import { FLOOR, WALL } from "../../sim/map-types";
import { BURN_LINE, FUEL_SPLASH } from "./burn-mark";
import { HEADER, NOISE, WORLD } from "./common";
import { POOL_SHAPE } from "./pool";
import { WALL_CUT } from "./wall-cut";

export const DECAL_VS = /* glsl */ `${HEADER}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aA;
layout(location = 2) in vec4 aB;
layout(location = 3) in vec4 aC;
layout(location = 4) in vec4 aD;
out vec2 vQ;
out vec2 vW;
flat out vec4 vCol;
flat out vec4 vP;
flat out int vKind;
flat out float vSeed;
flat out float vR;
flat out float vZ;
flat out vec2 vC;
void main() {
  float c = cos(aA.w);
  float s = sin(aA.w);
  vec2 local = aCorner * aA.z;
  vec2 w = aA.xy + vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  vQ = local;
  vW = w;
  vZ = aC.w;
  vC = aA.xy;
  vCol = aB;
  vP = aD;
  vKind = int(aC.x + 0.5);
  vSeed = aC.y;
  vR = aC.z;
  gl_Position = vec4(w / MAP_SIZE * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const DECAL_FS = /* glsl */ `${HEADER}
${NOISE}
${WORLD}
#define K_BLOOD ${DECAL_KIND.Blood}
#define K_SCORCH ${DECAL_KIND.Scorch}
#define K_HOLE ${DECAL_KIND.BulletHole}
#define K_PRINT ${DECAL_KIND.Footprint}
#define K_POOL ${DECAL_KIND.BloodPool}
#define K_FOOT ${DECAL_KIND.BloodFoot}
#define K_SMEAR ${DECAL_KIND.BloodSmear}
#define K_TYRE ${DECAL_KIND.TyreMark}
#define K_BURN ${DECAL_KIND.BurnLine}
#define K_FUEL ${DECAL_KIND.FuelSplash}
#define K_CRATER ${DECAL_KIND.Crater}
#define K_MPRINT ${DECAL_KIND.MudPrint}
#define K_RUT ${DECAL_KIND.MudRut}
uniform float uTexel;
#define TEXEL (max(uTexel, ${(1 / DECAL_RES).toFixed(5)}))
${WALL_CUT}
${BURN_LINE}
${FUEL_SPLASH}
in vec2 vQ;
in vec2 vW;
flat in vec4 vCol;
flat in vec4 vP;
flat in int vKind;
flat in float vSeed;
flat in float vR;
flat in float vZ;
flat in vec2 vC;
out vec4 outColor;
${POOL_SHAPE}

float h1(float n) { return fract(sin(n * 91.345 + vSeed * 311.7) * 43758.5453); }

/** 1 inside a shape whose signed distance is d (m), softened by a texel. */
float fill(float d) { return 1.0 - smoothstep(-TEXEL * 0.5, TEXEL * 0.7, d); }

/** Mud pushed up out of a print or a rut: a shade paler than the mud it came from, broken up (world space: seamless). */
const vec3 MUD_LIP = vec3(0.33, 0.24, 0.145);
float mudLip(float d, float reach) {
  float broken = smoothstep(0.28, 0.62, vnoise(vW * 21.0 + 3.7) * 0.7 + vnoise(vW * 7.0) * 0.3);
  return (1.0 - smoothstep(0.0, reach, d)) * step(0.0, d) * broken;
}

/** 1 on hard mineral / metal ground or tops; 0 on sand, earth, turf, mud and wood. */
float mineralAt(vec2 w) {
  Tile t = tileAt(ivec2(floor(w)));
  if (t.height > 0.0) return t.wallMat == ${WALL.crate} || t.wallMat == ${WALL.sandbag} || t.wallMat == ${WALL.hedge} ? 0.0 : 1.0;
  return t.floorMat == ${FLOOR.sand} || t.floorMat == ${FLOOR.earth} || t.floorMat == ${FLOOR.planks} || t.floorMat == ${FLOOR.grass} || t.floorMat == ${FLOOR.mud} ? 0.0 : 1.0;
}

void main() {
  // Only the surface it was made on: a mark at the floor stays off a wall's top, and one on a crate top
  // stays on that crate.
  if (vZ >= 0.0 && abs(groundAt(vW) - vZ) > 0.12) discard;
  // A blast's scorch stays on its side of a wall: not on the floor behind it. A splash of fuel too.
  if (vKind == K_SCORCH && wallBetween(vC, vW)) discard;
  if (vKind == K_FUEL && wallBetween(vC, vW)) discard;
  if (vKind == K_CRATER && wallBetween(vC, vW)) discard;
  vec2 q = vQ;
  if (vKind == K_BURN) {
    // A segment of a laser's burn (burn-mark.ts), the union with the one before it: one line, no beads.
    vec3 size = vec3(${BURN_SIZE.floor.map((v) => v.toFixed(3)).join(", ")});
    vec2 a0 = vec2(-vP.x, 0.0);
    float spot = vP.x < 1e-4 ? 1.0 : 0.0;
    float mineral = mineralAt(vW);
    vec4 now = burnLook(burnDepth(q, a0, vec2(vP.x, 0.0), vCol.a, vW, vSeed, size, TEXEL, spot), mineral);
    vec4 was = vP.w > 0.0 ? burnLook(burnDepth(q, vP.yz, a0, vP.w, vW, vSeed, size, TEXEL, 0.0), mineral) : vec4(0.0);
    outColor = burnOver(now, was);
    if (outColor.a < 0.002) discard;
    return;
  }
  if (vKind == K_FUEL) {
    // Burnt fuel where a flamethrower's blob came down (burn-mark.ts), long the way it flew.
    outColor = fuelSplash(q, max(vR, 1e-3), max(vP.x, 1.0), vP.y, vW, vSeed, TEXEL) * vCol.a;
    if (outColor.a < 0.002) discard;
    return;
  }
  float R = max(vR, 1e-3);
  float r = length(q);
  float ang = atan(q.y, q.x);
  float a = 0.0;
  vec3 col = vCol.rgb;
  if (vKind == K_BLOOD) {
    // A splat: a ragged blob, and droplets flung ahead along the shot.
    float edge = R * (0.5 + 0.14 * sin(ang * 3.0 + vSeed * 20.0) + 0.1 * sin(ang * 7.0 + vSeed * 7.0));
    a = fill(r - edge) * (0.75 + 0.25 * vnoise(q * 30.0 + vSeed * 50.0));
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float d = R * (0.55 + 0.5 * h1(fi));
      float side = (h1(fi + 7.0) - 0.5) * 0.9;
      vec2 c = vec2(cos(side), sin(side)) * d;
      float rr = R * (0.05 + 0.1 * h1(fi + 3.0)) * (1.0 - 0.4 * d / R);
      a = max(a, fill(length(q - c) - rr) * 0.9);
    }
    col *= mix(0.7, 1.15, smoothstep(0.0, R * 0.6, r));
  } else if (vKind == K_POOL) {
    // A pool (glsl/pool.ts): what the spreading pool's entity drew, baked once it stops spreading.
    vec2 pool = poolShape(q, R, vSeed, TEXEL);
    a = pool.x;
    col *= pool.y;
  } else if (vKind == K_SMEAR) {
    // Blood smeared by a body dragged along x: a band as wide as a body, streaked along the drag and worn
    // through in places (the stamp's alpha fades it along the whole path).
    float band = 0.13 * (0.75 + 0.5 * vnoise(vec2(q.x * 3.0, vSeed * 20.0)));
    float streak = vnoise(vec2(q.y * 45.0 + vSeed * 30.0, q.x * 2.5));
    a = fill(abs(q.y) - band) * fill(abs(q.x) - R) * smoothstep(0.2, 0.6, streak + 0.25) * (0.7 + 0.3 * streak);
    col *= 0.85 + 0.3 * streak;
  } else if (vKind == K_FOOT) {
    // Blood run down a wall, gathered at its foot: a pool stretched along the wall (x), thin away from it,
    // with a few drops beside it. Stamped on the face's plane: the half inside the wall stands on another
    // height and is dropped, leaving a straight edge at the foot.
    vec2 e = vec2(q.x, q.y / 0.5);
    float r = length(e);
    float ang = atan(e.y, e.x);
    float edge = R * (0.78 + 0.12 * sin(ang * 3.0 + vSeed * 17.0) + 0.08 * sin(ang * 7.0 + vSeed * 5.0));
    a = fill((r - edge) * 0.5);
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      vec2 c = vec2((h1(fi) - 0.5) * 1.8 * R, (0.5 + 0.35 * h1(fi + 5.0)) * R * (h1(fi + 9.0) > 0.5 ? 1.0 : -1.0));
      a = max(a, fill(length(q - c) - R * (0.05 + 0.06 * h1(fi + 2.0))) * 0.85);
    }
    col *= mix(0.7, 1.05, smoothstep(0.0, edge, r));
  } else if (vKind == K_SCORCH) {
    // Soot: a black heart, streaks raying out, a brown fringe.
    float streak = vnoise(vec2(ang * 5.0 + vSeed * 40.0, r * 1.5)) * 0.6 + vnoise(vec2(ang * 13.0, r * 3.0 + vSeed * 9.0)) * 0.4;
    float k = r / R + (streak - 0.5) * 0.45 + (vnoise(q * 3.0 + vSeed * 20.0) - 0.5) * 0.25;
    a = (1.0 - smoothstep(0.25, 1.0, k)) * 0.95;
    col = mix(col, col * 3.5 + vec3(0.1, 0.06, 0.02), smoothstep(0.35, 0.95, k));
  } else if (vKind == K_CRATER) {
    // A crater from above: a bowl of radius vP.x, its wall dark, its heart charred and cracked, a ragged rim of the
    // ground's own earth thrown up round it, rays of that earth and of soot flung out past it to R.
    float B = max(vP.x, 1e-3);
    float k = r / B;
    float ragged = vnoise(vec2(ang * 6.0 + vSeed * 30.0, 1.7)) - 0.5;
    float kr = k + ragged * 0.12;
    float ray = vnoise(vec2(ang * 9.0 + vSeed * 40.0, r * 0.7)) * 0.6 + vnoise(vec2(ang * 23.0 + vSeed * 11.0, r * 1.6)) * 0.4;
    float grit = vnoise(q * 9.0 + vSeed * 20.0);
    // The bowl: its floor burnt earth under ash, cracks running out of its heart, its wall dark all round.
    float bowl = 1.0 - smoothstep(0.82, 0.98, kr);
    float wall = smoothstep(0.38, 0.74, kr);
    float crack = smoothstep(0.42, 0.5, vnoise(vec2(ang * 15.0 + vSeed * 7.0, r * 2.2 / B)) * (1.0 - 0.6 * grit)) * (1.0 - smoothstep(0.15, 0.85, kr));
    vec3 burnt = mix(col * 0.26 + vec3(0.03, 0.026, 0.022), vec3(0.014, 0.011, 0.009), wall) * (0.75 + 0.5 * grit) * (1.0 - 0.7 * crack);
    // The rim: the ground's earth thrown up, brightest at its crest, broken where the rays leave it.
    float rim = smoothstep(0.84, 0.99, kr) * (1.0 - smoothstep(1.06, 1.34, kr + (ray - 0.5) * 0.3));
    vec3 earth = col * (0.9 + 0.5 * grit);
    // The rays: soot and earth by turns out to R, thinning as they go.
    float out1 = 1.0 - smoothstep(B * 1.15, R, r + (ray - 0.5) * (R - B) * 0.9);
    float soot = out1 * smoothstep(0.38, 0.75, ray) * 0.8;
    float flung = out1 * smoothstep(0.55, 0.9, vnoise(vec2(ang * 17.0 + vSeed * 3.0, r * 1.1))) * 0.55;
    a = max(max(bowl * 0.97, rim * 0.9), max(soot, flung));
    col = bowl > 0.5 ? burnt : mix(mix(vec3(0.02, 0.017, 0.014), earth * 0.8, step(soot, flung)), earth, rim);
  } else if (vKind == K_HOLE) {
    // A bullet hole in the floor: a dark pit and a faint scuff round it.
    a = max(fill(r - R * 0.5), (1.0 - smoothstep(0.0, R * 1.4 + TEXEL, r)) * 0.35);
  } else if (vKind == K_TYRE) {
    // A tyre's track (the vehicles): a strip along x, a tyre wide (the seed's fraction: 0.2..0.36 m), its lugs pressed
    // across it, its edges ploughed up a little darker; the stamp's alpha fades it (a skid's rubber is darker).
    float w = 0.1 + 0.08 * vSeed;
    float lug = 0.5 + 0.5 * sin((q.x + abs(q.y) * 0.8) * 62.0);
    float edge = smoothstep(w * 0.55, w, abs(q.y));
    a = fill(abs(q.y) - w) * fill(abs(q.x) - R) * (0.55 + 0.3 * lug + 0.25 * edge) * (0.85 + 0.3 * vnoise(q * 14.0 + vSeed * 40.0));
  } else if (vKind == K_MPRINT) {
    // A boot pressed into wet mud (toe along +x): a dark wet hollow, deepest under the ball and the heel, and the mud
    // squeezed out round its edge in a pale, broken lip. vCol is the hollow's colour.
    float sole = length(max(abs(q - vec2(0.05, 0.0)) - vec2(0.085, 0.036), 0.0)) - 0.04;
    float heel = length(max(abs(q - vec2(-0.13, 0.0)) - vec2(0.024, 0.028), 0.0)) - 0.036;
    float d = min(sole, heel);
    float hollow = fill(d);
    float deep = smoothstep(0.0, -0.035, d);
    float lip = mudLip(d, 0.07);
    a = max(hollow * mix(0.72, 0.95, deep), lip * 0.6);
    col = mix(MUD_LIP, col * mix(1.2, 0.72, deep), hollow);
  } else if (vKind == K_RUT) {
    // One segment of a wheel's rut in wet mud, along x: vP.x its half length (the ends cut square, half open, so the
    // segments of one path abut without a seam), vP.y how far along the path its middle is (the lugs run on). A tyre
    // wide (the seed); the trough dark and wet, darkest down its middle, the lugs pressed across its floor; the mud it
    // pushed aside heaped in pale broken ridges either side. Everything but the lugs is in world space: seamless.
    float L = vP.x;
    float along = q.x >= -L && q.x < L ? 1.0 : 0.0;
    float y = abs(q.y);
    float w = (0.11 + 0.1 * vSeed) * (0.9 + 0.2 * vnoise(vW * 5.0 + 11.0));
    float trough = fill(y - w);
    float lug = smoothstep(0.3, 0.7, 0.5 + 0.5 * sin((q.x + vP.y + y * 0.9) * 37.0));
    float floorTone = mix(1.25, 0.62, lug * (1.0 - smoothstep(w * 0.55, w, y))) * mix(0.85, 1.05, smoothstep(0.0, w, y));
    float lip = mudLip(y - w, 0.12);
    a = max(trough * mix(0.74, 0.92, smoothstep(w * 0.5, w, y)), lip * 0.7) * along;
    col = mix(MUD_LIP, col * floorTone * (0.88 + 0.24 * vnoise(vW * 13.0)), trough);
  } else if (vKind == K_PRINT) {
    // A boot print, toe along +x: a sole and a heel.
    float sole = length(max(abs(q - vec2(0.045, 0.0)) - vec2(0.075, 0.02), 0.0)) - 0.028;
    float heel = length(max(abs(q - vec2(-0.1, 0.0)) - vec2(0.022, 0.012), 0.0)) - 0.026;
    a = fill(min(sole, heel));
  }
  a *= vCol.a;
  if (a < 0.002) discard;
  outColor = vec4(col * a, a);
}
`;
