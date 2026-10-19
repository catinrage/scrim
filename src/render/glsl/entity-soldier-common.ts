/**
 * Shared GLSL for the soldier track's bodies (soldiers, dummies, weapons in
 * hand and on the floor), on ENTITY_PRELUDE.
 *
 * A body is drawn on a quad lying on the floor, but every fragment follows
 * the camera ray through it (points at height z are rO + rD·z, rD.z = 1) and
 * meets the body's parts analytically, like the props do: tapered tubes
 * between joints (limbs), oriented ellipsoids (torso, pelvis, pack, helmet)
 * and spheres (hands, shoulders, head), plus flat parts drawn at a height
 * (boots, the gun). So a soldier leans away from the centre of the screen
 * with the walls, the visible surface has a true height (lit there by
 * LIGHTING: sun and its shadows, sky, lamps) and writes its depth.
 *
 * Parts are layered with lay(): a part above what is already there goes
 * over it, one below goes under it (anti-aliased coverage either way), so
 * the draw order only matters where parts overlap at the same height.
 * bodyOut() lights the layered surface once, adds a rim light and fog of
 * war (judged where the body stands) and writes premultiplied colour and depth.
 *
 * Readability (PLAN §10): every part also grows a thin dark edge round the
 * silhouette (gEdge, a few pixels wide whatever the zoom), which bodyOut()
 * lays under the body. It fades in only when the body is small on screen
 * (play zoom), so close-ups keep a clean, un-inked look.
 *
 * Body space (client/rig/space.ts): soldiers and their weapons are drawn
 * DRAW_SCALE larger than life about the world's origin. setupBody() maps the
 * camera ray into body space, where every part and every joint the rig sends
 * keeps its natural size; bodyOut() takes the surface back to the world to
 * light it and write its depth. Dummies stay at life size (no setupBody).
 */
import { DRAW_SCALE } from "../../client/rig/space";
import { ENTITY_PRELUDE } from "./entity-common";

const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/**
 * A cloak as its wearer sees it (gCloakOwn: the player's own body, or the one a spectator follows — client/armour-wear.ts
 * `cloakViewOf`): the optical camouflage its enemies see, a little more of it shown, so the player can tell where it
 * is — `keep` of the body at the least (the CPU's twin: client/rig/armour-draw.ts cloakShown; its outline, its pieces
 * and its shadow as much), `weave` of the suit's own cloth through the ground it shows and `shape` of its true form for
 * the light to find, its edges' glints `glint` times stronger, and a sheen running over it (`sheen`: how much it
 * lights the body where it passes, `sheenShown` how much more of it it shows there). All of it the world's light,
 * nothing given off.
 */
export const CLOAK_OWN = { keep: 0.36, weave: 0.22, shape: 0.35, glint: 0.8, sheen: 0.55, sheenShown: 0.25 } as const;

export const SOLDIER_PRELUDE = /* glsl */ `${ENTITY_PRELUDE}
/** The silhouette edge: how dark (premultiplied colour) and how opaque at play zoom. */
const vec3 EDGE_COL = vec3(0.012, 0.01, 0.008);
const float EDGE_ALPHA = 0.6;
/** client/rig/space.ts DRAW_SCALE: across the floor, and in height. */
const vec2 DRAW_SCALE = vec2(${f(DRAW_SCALE.xy)}, ${f(DRAW_SCALE.z)});
vec3 rO;
vec3 rD;

/** Silhouette edge: coverage of the body grown by gEdgeW (m), and the pixel size it is measured in. */
float gEdge = 0.0;
float gEdgeW = 0.0;
float gEdgePx = 1.0;
/** A pixel's size on the floor in the world (m): how small the body is on screen. */
float gPxWorld = 1.0;
/** The scale of the space the parts are drawn in (1: the world). */
vec2 gScale = vec2(1.0);
/** Instance scale and opacity deltas: unset (0, 0) preserves ordinary draws and shader probes. */
uniform vec2 uVisual;
/** The least of the body smoke may hide (smoke-veil.ts): 0, or VEIL_LOCAL for the local player. */
float gVeilFloor = 0.0;
// A cloak as its wearer sees it (CLOAK_OWN).
#define CLOAK_OWN_KEEP ${f(CLOAK_OWN.keep)}
#define CLOAK_OWN_WEAVE ${f(CLOAK_OWN.weave)}
#define CLOAK_OWN_SHAPE ${f(CLOAK_OWN.shape)}
#define CLOAK_OWN_GLINT ${f(CLOAK_OWN.glint)}
#define CLOAK_OWN_SHEEN ${f(CLOAK_OWN.sheen)}
#define CLOAK_OWN_SHEEN_SHOWN ${f(CLOAK_OWN.sheenShown)}
/** How far down the body is (0 standing .. 1 crouched: uP[2].w, the crouch round); set before any part is drawn. */
float gCrouch = 0.0;
/** The height (m) its fringe and outline write their depth at (bodyOutAt): the floor; a model aloft's own (modelLight). */
float gFringeZ = 0.0;
/**
 * How much of the body a cloak hides (0 none .. 1 all; soldierLight sets it: a stealth suit seen by an enemy, an
 * armour's — client/rig/armour-draw.ts): bodyOutAt paints it the ground's colour (gGround) and leaves of it
 * (1 − this)² to see, and its edges' shimmer (the world's light, nothing given off); its outline thins as much.
 */
float gCloak = 0.0;
/** The cloak is seen by its wearer (1; 0: by an enemy): a little more of the body shows (CLOAK_OWN). */
float gCloakOwn = 0.0;
/** The ground a cloaked body shows (linear albedo: soldierLight sets it with the cloak). */
vec3 gGround = vec3(0.0);

void setupRay() {
  vec2 w = vWorld - uCam.xy;
  rO = vec3(uCam.xy + w * (CAM_H / (CAM_H - uEnt.z)), 0.0);
  rD = vec3(-w / (CAM_H - uEnt.z), 1.0);
  gPxWorld = pxSize();
  gEdgePx = gPxWorld;
  gEdgeW = gEdgePx * 1.1;
}

/** Move the ray into body space (a world height t is body height t / scale.y, still with rD.z = 1). */
void setupBody() {
  gScale = DRAW_SCALE * (1.0 + uVisual.x);
  rO.xy /= gScale.x;
  rD.xy *= gScale.y / gScale.x;
  gEdgePx = gPxWorld / gScale.x;
  gEdgeW = gEdgePx * 1.1;
}

/** A pixel in the space the parts are drawn in (anti-aliasing width). */
float bodyPx() { return gEdgePx; }

/** A part's signed distance (m) feeds the silhouette edge. */
void edge(float d) { gEdge = max(gEdge, cover(d - gEdgeW, gEdgePx)); }

/** How much edge to draw: none in close-ups (a pixel under ~7 mm), all of it at play zoom. */
float edgeStrength() { return smoothstep(0.007, 0.018, gPxWorld); }

vec3 rayAt(float z) { return rO + rD * z; }

/** A part met by the ray: coverage, height of the visible surface, world normal, param along (tubes), local point. */
struct Hit { float a; float z; vec3 n; float s; vec3 q; };

/** A tapered tube (capsule) from A (radius ra) to B (radius rb). */
Hit tube(vec3 A, vec3 B, float ra, float rb, float px) {
  vec3 U = B - A;
  float c = max(dot(U, U), 1e-8);
  vec3 W = rO - A;
  float a = dot(rD, rD);
  float b = dot(rD, U);
  float den = a * c - b * b;
  float s = den > 1e-9 ? clamp((a * dot(U, W) - b * dot(rD, W)) / den, 0.0, 1.0) : 0.5;
  float t = dot(A + U * s - rO, rD) / a;
  s = clamp(dot(rO + rD * t - A, U) / c, 0.0, 1.0);
  vec3 S = A + U * s;
  t = dot(S - rO, rD) / a;
  float dist = length(rO + rD * t - S);
  float r = mix(ra, rb, s);
  Hit h;
  h.a = cover(dist - r, px);
  edge(dist - r);
  h.s = s;
  float k = sqrt(max(r * r - dist * dist, 0.0));
  float la = sqrt(a);
  float sinT = (s <= 0.0 || s >= 1.0) ? 1.0 : length(cross(rD / la, U / sqrt(c)));
  h.z = t + k / (max(sinT, 0.3) * la);
  vec3 H = rO + rD * h.z;
  float sh = clamp(dot(H - A, U) / c, 0.0, 1.0);
  h.n = normalize(H - (A + U * sh) + vec3(0.0, 0.0, 1e-5));
  h.q = H - (A + U * sh);
  return h;
}

/** An ellipsoid at C with unit axes X, Y, Z and radii R. h.q: the hit on the unit sphere (x along X...). */
Hit ellipsoid(vec3 C, vec3 X, vec3 Y, vec3 Z, vec3 R, float px) {
  vec3 w = rO - C;
  vec3 o = vec3(dot(w, X), dot(w, Y), dot(w, Z)) / R;
  vec3 d = vec3(dot(rD, X), dot(rD, Y), dot(rD, Z)) / R;
  float a = dot(d, d);
  float b = dot(o, d);
  float c = dot(o, o) - 1.0;
  float t0 = -b / a;
  vec3 v = o + d * t0;
  float dist = length(v);
  vec3 vw = X * (v.x * R.x) + Y * (v.y * R.y) + Z * (v.z * R.z);
  float unit = dist > 1e-5 ? length(vw) / dist : min(R.x, min(R.y, R.z));
  Hit h;
  h.a = cover((dist - 1.0) * unit, px);
  edge((dist - 1.0) * unit);
  float disc = b * b - a * c;
  float t = disc > 0.0 ? (-b + sqrt(disc)) / a : t0;
  vec3 p = o + d * t;
  h.z = t;
  h.q = p;
  h.s = 0.0;
  h.n = normalize(X * (p.x / R.x) + Y * (p.y / R.y) + Z * (p.z / R.z));
  return h;
}

Hit sphere(vec3 C, float r, float px) {
  vec3 w = rO - C;
  float a = dot(rD, rD);
  float b = dot(w, rD);
  float c = dot(w, w) - r * r;
  float t0 = -b / a;
  float dist = length(w + rD * t0);
  Hit h;
  h.a = cover(dist - r, px);
  edge(dist - r);
  float disc = b * b - a * c;
  float t = disc > 0.0 ? (-b + sqrt(disc)) / a : t0;
  vec3 p = w + rD * t;
  h.z = t;
  h.n = normalize(p);
  h.q = p / r;
  h.s = 0.0;
  return h;
}

/** Axes of a frame that yaws by \`yaw\` about z: forward, right (+y facing +x), up. */
vec3 yawFwd(float yaw) { return vec3(cos(yaw), sin(yaw), 0.0); }
vec3 yawRight(float yaw) { return vec3(-sin(yaw), cos(yaw), 0.0); }

/** Where the ray is at height z, in a frame at o turned by yaw: (forward, right). */
vec2 flatAt(float z, vec2 o, float yaw) {
  vec2 d = rayAt(z).xy - o;
  float c = cos(yaw);
  float s = sin(yaw);
  return vec2(c * d.x + s * d.y, -s * d.x + c * d.y);
}

/** A normal for a flat part from its 2D distance gradient (local frame turned by yaw): domed toward the edge. */
vec3 flatNormal(vec2 grad, float d, float r, float steep, float yaw) {
  vec3 n = domeNormal(grad, d, r, steep);
  float c = cos(yaw);
  float s = sin(yaw);
  return normalize(vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z));
}

/**
 * Layer a part into the surface: over what is below it, under what is above
 * it. a: coverage, z: the part's height there, n: world normal.
 */
void lay(inout Surf s, float a, float z, vec3 n, vec3 alb, vec3 emi, float spec, float gloss) {
  if (a <= 0.002) return;
  float k;
  if (s.a < 0.002 || z >= s.h - 0.004) {
    k = a;
    s.h = s.a < 0.002 ? z : mix(s.h, z, a);
    s.a = s.a + a * (1.0 - s.a);
  } else {
    float w = a * (1.0 - s.a);
    k = w / max(s.a + w, 1e-4);
    s.h = mix(s.h, z, k);
    s.a += w;
  }
  s.alb = mix(s.alb, alb, k);
  s.n = mix(s.n, n, k);
  s.emi = mix(s.emi, emi, k);
  s.spec = mix(s.spec, spec, k);
  s.gloss = mix(s.gloss, gloss, k);
}

void layHit(inout Surf s, Hit h, vec3 alb, vec3 emi, float spec, float gloss) { lay(s, h.a, h.z, h.n, alb, emi, spec, gloss); }

/** The smoke's own colour at p, lit as the cloud's puffs are (glsl/particles.ts puffLight, facing up). */
vec3 smokeLitAt(vec3 p) {
  vec3 up = vec3(0.0, 0.0, 1.0);
  vec3 diff = ambientLight(p, up);
  vec3 spec = vec3(0.0);
  pointLights(p, up, 8.0, diff, spec);
  float wrap = clamp((uSunDir.z + 0.45) / 1.45, 0.0, 1.0);
  return vec3(0.8, 0.79, 0.77) * (uSunCol.rgb * sunShadow(p, up) * wrap + diff);
}

/**
 * Smoke over the body at p (smoke-veil.ts), where it covers \`cover\`: its
 * colour, rim, team glow and edge fade into the cloud, and once mostly hidden
 * it writes the floor's depth, so the cloud's lower puffs (drawn next) cover
 * it as they cover the floor round it. The local player (gVeilFloor > 0)
 * stays a ghost of itself instead: what the smoke hides of it turns into the
 * smoke's own lit colour, and its body is drawn over the cloud's puffs.
 */
void veilBody(vec3 p, float cover) {
  float t = smokeVeil(p);
  if (t >= 0.999) return;
  if (gVeilFloor > 0.0) {
    outColor.rgb = mix(smokeLitAt(p) * outColor.a, outColor.rgb, max(t, gVeilFloor));
    if (cover >= 0.5) gl_FragDepth = depthOf(VEIL_TOP);
    return;
  }
  outColor *= t;
  if (t < VEIL_DEPTH_CUT) gl_FragDepth = depthOf(0.0);
}

/**
 * Light the layered surface where the ray meets it (world normals), add a rim
 * light that keeps the silhouette readable in the dark, apply fog of war as
 * seen at \`base\` (where the body stands), \`fogZ\` above the floor (a
 * soldier: its eyes, seen eye to eye as the systems draw it; a weapon on
 * the floor: 0) and the weather's mist where the fragment is, lay the dark
 * silhouette edge under it, fade by \`alpha\`, write depth.
 */
void bodyOutAt(Surf s, vec2 base, float fogZ, float rim, vec3 rimCol, float alpha) {
  float e = gEdge * edgeStrength() * (1.0 - s.a) * EDGE_ALPHA;
  if (s.a < 0.002 && e < 0.002) discard;
  vec3 col = vec3(0.0);
  float shown = 1.0;
  if (s.a >= 0.002) {
    // Back to the world: normals by the inverse scale, points by the scale.
    vec3 N = normalize(normalize(s.n) / vec3(gScale.x, gScale.x, gScale.y));
    vec3 pos = rayAt(s.h) * vec3(gScale.x, gScale.x, gScale.y);
    // Optical camouflage: under a cloak the skin shows the ground behind it — from overhead, the ground under it
    // (gGround), lit as the ground is (facing up, no gloss) and a shade darker, never lighter —, all but clear; the
    // shock pass's lens bends the ground through it (client/systems/armour-fx.ts). Only its edges, where the surface
    // turns from the eye, shimmer: a flicker running over them. To its wearer (gCloakOwn) a little more of it shows:
    // its edges catch more of the light, and a sheen runs over its weave as the light glances off it (CLOAK_OWN).
    float turn = 1.0 - clamp(N.z, 0.0, 1.0);
    float edge = turn * sqrt(turn);
    vec3 n = gCloak > 0.0 ? normalize(mix(N, vec3(0.0, 0.0, 1.0), gCloak * (1.0 - CLOAK_OWN_SHAPE * gCloakOwn))) : N;
    vec3 alb = mix(s.alb, gGround * 0.92, gCloak * (1.0 - CLOAK_OWN_WEAVE * gCloakOwn));
    col = shade(pos, n, alb, s.spec * (1.0 - gCloak), s.gloss, 1.0) + s.emi;
    col += rimCol * pow(turn, 4.0) * rim * (1.0 - gCloak);
    if (gCloak > 0.0) {
      float glint = edge * (0.5 + 0.5 * sin(TIME * 6.5 + dot(pos, vec3(41.0, 37.0, 53.0)))) * (1.0 + CLOAK_OWN_GLINT * gCloakOwn);
      float sheen = gCloakOwn * smoothstep(0.8, 1.0, sin(dot(pos.xy - base, vec2(4.0, 9.0)) - TIME * 1.7));
      col *= 1.0 + gCloak * (glint * vec3(0.45, 0.6, 0.75) + CLOAK_OWN_SHEEN * sheen);
      float keep = max((1.0 - gCloak) * (1.0 - gCloak), CLOAK_OWN_KEEP * gCloakOwn);
      shown = min(1.0, keep + gCloak * (0.05 + 0.6 * glint + CLOAK_OWN_SHEEN_SHOWN * sheen));
    }
    col = applyMist(warFogAt(col, base, fogZ), pos);
  }
  float a = s.a * alpha * shown;
  // The outline thins in the weather's mist with the body it rings (and under a cloak).
  float ea = e > 0.0 ? e * alpha * max((1.0 - gCloak) * (1.0 - gCloak), CLOAK_OWN_KEEP * gCloakOwn) * mistTransmit(vec3(base, fogZ * 0.5)) : 0.0;
  outColor = vec4(col * a + EDGE_COL * ea, a + ea);
  // Depth (written by soldiers, dummies and dropped weapons: EntityDraw.depth): the body where it is
  // mostly opaque, the floor on its fringe and edge (gFringeZ), so what lies below shows through them.
  gl_FragDepth = depthOf(s.a >= 0.5 ? max(s.h, 0.0) * gScale.y : gFringeZ);
  if (SMOKE_COUNT > 0) veilBody(rayAt(max(s.h, 0.0)) * vec3(gScale.x, gScale.x, gScale.y), s.a);
}

/**
 * bodyOutAt()'s arguments for a body: where its fog of war is judged (\`base\`, \`fogZ\` above the floor), its rim light
 * (strength, colour) and its alpha. A body drawn in passes (render/body-scratch.ts) is lit by the bodies' lighting pass
 * (body-light.ts) with the same ones its own program would have lit it with.
 */
struct BodyLight { vec2 base; float fogZ; float rim; vec3 rimCol; float alpha; };

void bodyLit(Surf s, BodyLight l) { bodyOutAt(s, l.base, l.fogZ, l.rim, l.rimCol, l.alpha); }

/** bodyOutAt() judged on the floor under \`base\` (a thing lying there). */
void bodyOut(Surf s, vec2 base, float rim, vec3 rimCol, float alpha) { bodyOutAt(s, base, 0.0, rim, rimCol, alpha); }

/** How dim a roofed floor counts by day (0 day .. 1 night): the rim and the team colour's glow grow under cover. */
#define SHADE_DIM 0.6

/** Night 0..1 from the sun's strength (the rim light and emissive markers grow in the dark). */
float darkness() { return 1.0 - smoothstep(0.05, 0.6, dot(uSunCol.rgb, vec3(0.3, 0.5, 0.2)) * max(uSunDir.z, 0.0) * 3.0); }
`;
