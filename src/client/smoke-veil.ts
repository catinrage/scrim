/**
 * The smoke veil (smoke track, docs/tracks/smoke.md): how much of a thing
 * inside a smoke cloud the camera sees. The camera looks (almost) straight
 * down, so what hides a point is the smoke on the view ray from it up out of
 * the cloud's top. A cloud is a volume:
 *
 *  - across it, the sim's own density (`smokeExtent`: radius and density by
 *    age; `carveOpenAt`: the holes bullets and blasts carved, their rims soft
 *    over CARVE.edge) with a soft rim: full out to VEIL.inner of its radius,
 *    thinning to nothing at VEIL.outer;
 *  - up it, full from the ground it stands on to VEIL.full, thinning
 *    (smoothstep) to nothing at VEIL.top;
 *  - only where it floods (sim/areas/flood.ts): never past a wall or on its
 *    top, thinning to nothing at its face (client/smoke-flood.ts).
 *
 * The transmittance is T = exp(−VEIL.extinction · optical depth), the depth
 * taken along the view ray (its tilt toward the camera included), with the
 * density across the cloud read where the ray is half way up the column.
 * Deep in a cloud T is ~0 (the body is gone), at its fuzzy rim partial (a
 * ghost), in a fresh bullet tunnel ~1 (CS2: you see down it).
 *
 * Round the local player's eye the smoke thins (VEIL.bubble): you see
 * yourself and what is right by you, as the sim's line of sight sees
 * SMOKE_SEE_DEPTH (0.75 m) into a cloud. The cloud's puffs thin the same way
 * (glsl/particles.ts), and the local player's body never fades below
 * VEIL.localMin.
 *
 * This is the CPU reference of the GLSL in render/glsl/smoke-veil.ts (the
 * entity and particle shaders); the HUD reads it for what it pins over the
 * world (name tags, health bars, radar blips), so a tag fades with its body.
 * Pure: no allocation, sim data in.
 */
import { smokeExtent, type SmokeExtent } from "../sim/smoke";
import { floodSoft } from "./smoke-flood";
import { CARVE, carveRadius } from "../sim/smoke-carve";
import type { SmokeCarve, SmokeCloud } from "../sim/state";
import { EYE_HEIGHT } from "../sim/types";

export const VEIL = {
  /** Extinction of the cloud's smoke at full density (per metre of the view ray). */
  extinction: 7,
  /** Across the cloud (share of its radius): full density out to `inner`, none from `outer`. */
  inner: 0.5,
  outer: 1.0,
  /** Up the cloud (m over the ground it stands on): full density to `full`, none from `top`. */
  full: 1.9,
  top: 2.8,
  /** A carved hole's soft rim (m), half open at its open radius (the sim's CARVE.edge). */
  carveEdge: CARVE.edge,
  /**
   * A bullet's tunnel dug from inside its cloud (the sim carves from the shooter's centre) stays shut
   * round its root, opening from `in` to `out` m along it: whoever fires from inside a cloud is not
   * shown by his own tunnel (his flashes and tracers still are). A tunnel dug from outside opens at the rim.
   */
  root: { in: 0.45, out: 0.95 },
  /** The local player never fades below this: you always know where you are. */
  localMin: 0.55,
  /** Round the local eye the smoke thins by `thin`, fully within `inner` m, not at all from `outer` m. */
  bubble: { inner: 0.5, outer: 1.3, thin: 0.6 },
  /** Bodies whose veil lets less than this through stop writing their depth (the cloud's puffs cover them). */
  depthCut: 0.85,
} as const;

/** Name tags: hidden below `hide` (the body a mere ghost), fully shown from `full`. */
export const TAG_VEIL = { hide: 0.15, full: 0.6 } as const;

/** Where the camera is (the view ray tilts toward it); omit for a ray straight up. */
export interface VeilCamera {
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

/** Heights of the ground under a point (GameMap.groundAt); omit for flat ground at 0. */
export interface VeilGround {
  groundAt(x: number, y: number): number;
}

/** How the veil is looked at; every field optional. */
export interface VeilView {
  /** The camera: the view ray tilts toward it (omitted: straight up). */
  readonly cam?: VeilCamera;
  /** The ground each cloud stands on (omitted: 0). */
  readonly ground?: VeilGround;
  /** The local player's eye on the floor: the smoke thins round it (omitted: no bubble). */
  readonly eye?: { readonly x: number; readonly y: number };
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How many metres of full-density smoke a vertical column holds from `zr`
 * (m over the cloud's ground) up to its top: the profile up the cloud,
 * integrated (the smoothstep's integral in closed form).
 */
export function veilColumn(zr: number): number {
  const z = Math.max(zr, 0);
  const fade = VEIL.top - VEIL.full;
  const t = Math.min(1, Math.max(0, (z - VEIL.full) / fade));
  return Math.max(0, VEIL.full - z) + fade * (0.5 - t + t * t * t - (t * t * t * t) / 2);
}

/** A cloud's density across it at a point `r` (share of its radius) from its centre, before holes. */
export function veilProfile(r: number): number {
  return 1 - smoothstep(VEIL.inner, VEIL.outer, r);
}

/** What is left of the smoke `d` m from the local eye (VEIL.bubble): 1 − thin close by, 1 from `outer`. */
export function veilBubble(d: number): number {
  const b = VEIL.bubble;
  return 1 - b.thin * (1 - smoothstep(b.inner, b.outer, d));
}

/**
 * How much of a hole's opening shows at (x, y) for its root (VEIL.root): 1, or less within a metre
 * of where a tunnel dug from inside the cloud (current radius `radius`) starts.
 */
export function carveRoot(c: Readonly<{ x: number; y: number }>, radius: number, k: Readonly<SmokeCarve>, x: number, y: number): number {
  const wx = k.bx - k.ax;
  const wy = k.by - k.ay;
  const l = Math.hypot(wx, wy);
  if (l < 1e-3 || Math.hypot(k.ax - c.x, k.ay - c.y) > radius - 0.3) return 1;
  return smoothstep(VEIL.root.in, VEIL.root.out, ((x - k.ax) * wx + (y - k.ay) * wy) / l);
}

/** How open a cloud's holes leave it at (x, y): the sim's carveOpenAt, with VEIL.carveEdge and the roots shut. */
function holesAt(c: Readonly<SmokeCloud>, radius: number, x: number, y: number): number {
  let open = 0;
  for (const k of c.carves) {
    const r = carveRadius(c, k);
    if (r <= 0) continue;
    const wx = k.bx - k.ax;
    const wy = k.by - k.ay;
    const l2 = wx * wx + wy * wy;
    const t = l2 > 1e-18 ? Math.min(1, Math.max(0, ((x - k.ax) * wx + (y - k.ay) * wy) / l2)) : 0;
    const d = Math.hypot(x - (k.ax + wx * t), y - (k.ay + wy * t));
    open = Math.max(open, Math.min(1, Math.max(0, (r - d) / VEIL.carveEdge + 0.5)) * carveRoot(c, radius, k, x, y));
  }
  return open;
}

const ext: SmokeExtent = { radius: 0, density: 0 };

/**
 * The veil over the point (x, y) at height z: 1 in the clear, 0 hidden deep
 * in smoke, looked at as `view` says (the camera's tilt, the ground, the
 * local eye's bubble; the GPU draws with all three).
 */
export function smokeVeil(clouds: readonly Readonly<SmokeCloud>[], x: number, y: number, z: number, view: VeilView = {}): number {
  const { cam, ground, eye } = view;
  let depth = 0;
  // The view ray drifts this far across the floor per metre it climbs.
  const lift = cam ? Math.max(cam.height - z, 1) : 1;
  const dx = cam ? (cam.x - x) / lift : 0;
  const dy = cam ? (cam.y - y) / lift : 0;
  for (const c of clouds) {
    smokeExtent(c, ext);
    if (ext.radius <= 0 || ext.density <= 0) continue;
    const base = ground ? ground.groundAt(c.x, c.y) : 0;
    const zr = z - base;
    if (zr >= VEIL.top) continue;
    // Half way up the column the ray crosses, its density across the cloud.
    const half = (VEIL.top - Math.max(zr, 0)) / 2 + Math.max(-zr, 0);
    const qx = x + dx * half;
    const qy = y + dy * half;
    const r = Math.hypot(qx - c.x, qy - c.y) / ext.radius;
    if (r >= VEIL.outer) continue;
    // Only where the cloud floods: never past a wall, thinning to nothing at its face (client/smoke-flood.ts).
    let rho = ext.density * veilProfile(r) * floodSoft(c.flood, qx, qy);
    if (rho <= 0) continue;
    rho *= 1 - holesAt(c, ext.radius, qx, qy);
    if (eye) rho *= veilBubble(Math.hypot(qx - eye.x, qy - eye.y));
    depth += rho * veilColumn(zr);
  }
  return depth > 0 ? Math.exp(-VEIL.extinction * depth * Math.sqrt(1 + dx * dx + dy * dy)) : 1;
}

/** The veil over a standing soldier, read at eye height (the head and shoulders are what shows last). */
export function soldierVeil(clouds: readonly Readonly<SmokeCloud>[], x: number, y: number, view: VeilView = {}): number {
  return smokeVeil(clouds, x, y, (view.ground ? view.ground.groundAt(x, y) : 0) + EYE_HEIGHT, view);
}

/** A name tag's opacity for a body under veil `t`: gone once the body is a ghost, whole once it is plain. */
export function tagOpacity(t: number): number {
  return smoothstep(TAG_VEIL.hide, TAG_VEIL.full, t);
}

/**
 * A soldier's name tag and radar blip seen through smoke: a friend's (`friend`: the viewer's teammate or ally, sim/
 * teams/teams.ts `friendly`) always whole — you know where your side is —, anyone else's fading with its body
 * (tagOpacity of its veil).
 */
export function tagVeil(clouds: readonly Readonly<SmokeCloud>[], friend: boolean, x: number, y: number, view: VeilView = {}): number {
  if (friend || clouds.length === 0) return 1;
  return tagOpacity(soldierVeil(clouds, x, y, view));
}

/** The local player's veil: never below VEIL.localMin. */
export const localVeil = (t: number): number => Math.max(t, VEIL.localMin);
