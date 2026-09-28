/**
 * Blood on the wall behind a body (effects track): pure geometry, no GL.
 * Where the spray out of an exit wound meets what stands behind the body,
 * under the map's one 2.5D line rule (sim/hitscan.ts traceLine), and the
 * shape of what it leaves there. client/systems/effects-wall-blood.ts turns a
 * plan into decal stamps.
 *
 * The spray leaves the far side of the body along the blow, its axis falling a
 * little (SPLASH.droop), in a cone (the look's spread). A fan of probe lines
 * across the cone finds what it meets within SPLASH.reach of the body's back:
 *  - a wall face — a wall or a tall block, a low block only where the line is
 *    below its top: the face's plane takes a spatter centred where the cone's
 *    axis meets it, stretched along the incidence, cut off below where a
 *    nearer low block shadows it;
 *  - the top of a low block (a line that came down into it): drops on it;
 *  - a thin post (a palm's trunk): it shields what is behind it.
 * The plane that takes most of the spray gets the drips, and the floor at its
 * foot the blood that ran down (client/wall-splash-marks.ts).
 */
import { traceLine, type HeightQuery } from "../sim/hitscan";
import { alongOf, faceSide, facePlane, faceTile, runsAlongY, sideNormal } from "../render/face-layout";

/** How a gun's exit wound sprays (per bullet or pellet). */
export interface SplashLook {
  /** The cone's half-angle (rad), and the pattern's radius at no distance (m): the wound's own spray. */
  spread: number;
  wound: number;
  /** Droplets on a wall right behind the body, and their size (m). */
  count: number;
  size: number;
  /** The fine mist and the thick core (0..1, on a wall right behind). */
  mist: number;
  core: number;
  /** Drips running down the wall (at least, at most) and their length (m). */
  drips: readonly [number, number];
  dripLength: readonly [number, number];
  /** A drip's half width (m). */
  dripWidth: number;
  /** The pool at the wall's foot (radius, m) and the chance a hit leaves one. */
  foot: number;
  footChance: number;
}

export type SplashGun = "carbine" | "sidearm" | "scattergun" | "longshot";

/** Per gun: the Longshot's round tears the most out, a pellet only a spray of fine drops. */
export const SPLASH_LOOK: Readonly<Record<SplashGun, SplashLook>> = {
  carbine: { spread: 0.42, wound: 0.2, count: 120, size: 0.016, mist: 0.8, core: 0.55, drips: [2, 4], dripLength: [0.25, 0.8], dripWidth: 0.008, foot: 0.3, footChance: 1 },
  sidearm: { spread: 0.4, wound: 0.16, count: 90, size: 0.014, mist: 0.7, core: 0.4, drips: [1, 3], dripLength: [0.2, 0.6], dripWidth: 0.007, foot: 0.24, footChance: 1 },
  longshot: { spread: 0.5, wound: 0.3, count: 200, size: 0.02, mist: 1, core: 1, drips: [4, 7], dripLength: [0.45, 1.25], dripWidth: 0.01, foot: 0.45, footChance: 1 },
  scattergun: { spread: 0.3, wound: 0.08, count: 18, size: 0.012, mist: 0.3, core: 0.1, drips: [0, 1], dripLength: [0.1, 0.35], dripWidth: 0.006, foot: 0.12, footChance: 0.4 },
};

export const SPLASH = {
  /** How far behind the body's back (m, along the floor) the spray still marks what it meets. */
  reach: 1.9,
  /** From here on (m behind) fewer drops arrive, none at `reach`. */
  fullUntil: 0.4,
  /** The spray's axis falls this much per metre of floor it crosses. */
  droop: 0.08,
  /** A drop falls this much (m) per m² of its flight. */
  gravity: 0.05,
  /** The probe fan, in units of the look's spread: across (yaw) and up (pitch, top to bottom). */
  yaws: [-1.6, -0.8, 0, 0.8, 1.6],
  pitches: [1.4, 0.7, 0, -0.7, -1.4, -2.1],
  /** Share of the spray (probe weight) a plane must take to be marked. */
  minShare: 0.04,
} as const;

/** A blow into a body. */
export interface SplashHit {
  /** Where it entered, at what height, which way it travelled. */
  x: number;
  y: number;
  z: number;
  angle: number;
  /** The body's centre and radius: the spray leaves where the line leaves it. */
  bodyX?: number;
  bodyY?: number;
  bodyR: number;
}

/** The part of one face (a solid tile's side) a pattern covers. */
export interface FaceSpan {
  tx: number;
  ty: number;
  side: number;
  /** Where this face starts along the run (world m): its u is along − start. */
  start: number;
  /** The part drawn: u across the face (0..1), z up. */
  u0: number;
  u1: number;
  z0: number;
  z1: number;
  /** The face shows from `bottom` (the ground in front of it) to `top` (the tile's). */
  bottom: number;
  top: number;
}

/** The spatter on one plane of faces. Along-run coordinates are world metres (x or y, whichever it runs along). */
export interface SplashPattern {
  side: number;
  /** The plane's world coordinate (x for faces running along y, else y). */
  plane: number;
  /** Where the cone's axis meets it, and the foot of the spray's source on it. */
  cu: number;
  cz: number;
  fu: number;
  fz: number;
  /** The source's distance to the plane (m), the pattern's radius across (m). */
  dist: number;
  radius: number;
  /** Floor distance from the body's back to the pattern (m) along the axis. */
  behind: number;
  /** Share of the spray it takes (0..1). */
  share: number;
  /** Drops that would land below this height are shadowed by something nearer (−1: none). */
  zMin: number;
  faces: FaceSpan[];
}

/** A drop of the spray that came down onto the top of a low block. */
export interface TopDrop {
  x: number;
  y: number;
  z: number;
  /** Share of the spray (0..1). */
  share: number;
}

export interface SplashPlan {
  /** Where the spray left the body, and its height. */
  exitX: number;
  exitY: number;
  z: number;
  /** The planes it marks, the one taking most of it first. */
  patterns: SplashPattern[];
  tops: TopDrop[];
}

type Probe =
  | { kind: "none" | "post" }
  | { kind: "top"; x: number; y: number; z: number }
  | { kind: "face"; side: number; plane: number; along: number; z: number; t: number };

/** Where the blow leaves a body: the far side of its circle along the line (≤ 2 radii from the entry). */
export function exitPoint(hit: SplashHit): { x: number; y: number } {
  const dx = Math.cos(hit.angle);
  const dy = Math.sin(hit.angle);
  let chord = 2 * hit.bodyR;
  if (hit.bodyX !== undefined && hit.bodyY !== undefined) chord = Math.min(chord, Math.max(0, 2 * ((hit.bodyX - hit.x) * dx + (hit.bodyY - hit.y) * dy)));
  // A hair short of the circle: a body pressed to a wall must not start the spray inside it.
  const t = Math.max(0, chord - 1e-3);
  return { x: hit.x + dx * t, y: hit.y + dy * t };
}

/** One probe line of the spray from (x, y, z), `reach` m along the floor at most, never below the floor. */
function probe(map: HeightQuery, x: number, y: number, z: number, yaw: number, pitch: number, reach: number): Probe {
  const dx = Math.cos(yaw);
  const dy = Math.sin(yaw);
  const rise = Math.tan(pitch);
  const max = Math.min(reach, rise < 0 ? z / -rise : Infinity);
  const hit = traceLine(map, x, y, z, dx, dy, rise, max);
  if (!hit) return { kind: "none" };
  if (hit.post) return { kind: "post" };
  if (hit.nz > 0.5) return { kind: "top", x: hit.x, y: hit.y, z: hit.z };
  const side = faceSide(hit.nx, hit.ny);
  if (side < 0) return { kind: "none" };
  return { kind: "face", side, plane: facePlane(side, hit.tx, hit.ty), along: alongOf(side, hit.x, hit.y), z: hit.z, t: hit.t };
}

/** Where a line from (x, y, z) along yaw, climbing tan(pitch) per metre, crosses a plane of faces (height), or null. */
function crossHeight(side: number, plane: number, x: number, y: number, z: number, yaw: number, pitch: number): number | null {
  const d = runsAlongY(side) ? Math.cos(yaw) : Math.sin(yaw);
  if (Math.abs(d) < 1e-6) return null;
  const s = (plane - (runsAlongY(side) ? x : y)) / d;
  return s >= 0 ? z + Math.tan(pitch) * s : null;
}

/**
 * Where the spray of a blow `hit` meets what stands behind the body, within
 * `reach` m of its back, or null when it meets nothing. Pure: the same hit
 * gives the same plan.
 */
export function planSplash(map: HeightQuery, hit: SplashHit, look: SplashLook, reach: number = SPLASH.reach): SplashPlan | null {
  const exit = exitPoint(hit);
  const z = hit.z;
  const axisPitch = -Math.atan(SPLASH.droop);
  const cols = SPLASH.yaws.length;
  const probes: Probe[] = [];
  const weights: number[] = [];
  let total = 0;
  for (const p of SPLASH.pitches) {
    for (const y of SPLASH.yaws) {
      probes.push(probe(map, exit.x, exit.y, z, hit.angle + y * look.spread, axisPitch + p * look.spread, reach));
      const w = Math.exp(-(y * y + p * p) / 2);
      weights.push(w);
      total += w;
    }
  }
  // Group what the probes met on faces by plane.
  const planes = new Map<string, { side: number; plane: number; weight: number; hits: number[] }>();
  const tops: TopDrop[] = [];
  probes.forEach((pr, i) => {
    if (pr.kind === "top") tops.push({ x: pr.x, y: pr.y, z: pr.z, share: weights[i]! / total });
    if (pr.kind !== "face") return;
    const key = `${pr.side}:${pr.plane}`;
    let g = planes.get(key);
    if (!g) planes.set(key, (g = { side: pr.side, plane: pr.plane, weight: 0, hits: [] }));
    g.weight += weights[i]!;
    g.hits.push(i);
  });
  const patterns: SplashPattern[] = [];
  for (const g of planes.values()) {
    const share = g.weight / total;
    if (share < SPLASH.minShare) continue;
    const pattern = patternOn(map, hit, exit, g.side, g.plane, share, g.hits, probes, look, cols);
    if (pattern) patterns.push(pattern);
  }
  if (patterns.length === 0 && tops.length === 0) return null;
  patterns.sort((a, b) => b.share - a.share);
  return { exitX: exit.x, exitY: exit.y, z, patterns, tops };
}

/** The spatter the cone leaves on one plane of faces (null when no face of it shows there). */
function patternOn(
  map: HeightQuery,
  hit: SplashHit,
  exit: { x: number; y: number },
  side: number,
  plane: number,
  share: number,
  hits: readonly number[],
  probes: readonly Probe[],
  look: SplashLook,
  cols: number,
): SplashPattern | null {
  const alongY = runsAlongY(side);
  const [nx, ny] = sideNormal(side);
  const dx = Math.cos(hit.angle);
  const dy = Math.sin(hit.angle);
  const ex = alongY ? exit.x : exit.y;
  const dist = Math.abs(plane - ex);
  const fu = alongOf(side, exit.x, exit.y);
  let cu: number;
  let cz: number;
  let behind: number;
  // Into the face (against its normal): the axis crosses the plane; a glancing one stands in the probes' middle.
  if (dx * nx + dy * ny < -0.12) {
    const s = (plane - ex) / (alongY ? dx : dy);
    cu = alongOf(side, exit.x + dx * s, exit.y + dy * s);
    cz = hit.z - SPLASH.droop * s;
    behind = s;
  } else {
    let su = 0;
    let sz = 0;
    let st = 0;
    for (const i of hits) {
      const p = probes[i] as Extract<Probe, { kind: "face" }>;
      su += p.along;
      sz += p.z;
      st += p.t;
    }
    cu = su / hits.length;
    cz = sz / hits.length;
    behind = st / hits.length;
  }
  const travel = Math.hypot(dist, cu - fu, cz - hit.z);
  const radius = look.wound + travel * Math.tan(look.spread);
  const zMin = shadowLine(side, plane, hit, exit, hits, probes, look, cols);
  // The pattern's extent: droplets spread ~1.6 radii, stretched along the slant, falling on the way.
  const stretch = Math.min(3, travel / Math.max(dist, 0.05));
  const ext = 1.7 * radius * stretch + 0.08;
  const fall = SPLASH.gravity * 1.6 * (travel + ext) ** 2;
  const lo = cu - ext;
  const hi = cu + ext;
  const faces: FaceSpan[] = [];
  for (let i = Math.floor(lo); i <= Math.floor(hi); i++) {
    const [tx, ty] = faceTile(side, plane, i);
    if (map.inBounds && (!map.inBounds(tx, ty) || !map.inBounds(tx + nx, ty + ny))) continue;
    const top = map.heightAt(tx, ty);
    const bottom = map.heightAt(tx + nx, ty + ny);
    if (top <= 0 || bottom >= top - 1e-3) continue;
    const u0 = Math.max(0, lo - i);
    const u1 = Math.min(1, hi - i);
    const z0 = Math.max(bottom, cz - ext - fall, zMin > 0 ? zMin - 0.04 : 0);
    const z1 = Math.min(top, cz + ext);
    if (u1 > u0 && z1 > z0) faces.push({ tx, ty, side, start: i, u0, u1, z0, z1, bottom, top });
  }
  if (faces.length === 0) return null;
  return { side, plane, cu, cz, fu, fz: hit.z, dist, radius, behind, share, zMin, faces };
}

/**
 * How high a nearer low block shadows this plane: in each column of the fan,
 * the lowest probe that reached the plane and the one under it that met
 * something nearer; the line between them (−1: nothing shadows it).
 */
function shadowLine(
  side: number,
  plane: number,
  hit: SplashHit,
  exit: { x: number; y: number },
  hits: readonly number[],
  probes: readonly Probe[],
  look: SplashLook,
  cols: number,
): number {
  const axisPitch = -Math.atan(SPLASH.droop);
  let zMin = -1;
  for (let c = 0; c < cols; c++) {
    let lowest = -1;
    for (const i of hits) if (i % cols === c && Math.floor(i / cols) > lowest) lowest = Math.floor(i / cols);
    const below = lowest + 1;
    if (lowest < 0 || below >= SPLASH.pitches.length) continue;
    const under = probes[below * cols + c]!;
    if (under.kind !== "top" && under.kind !== "face") continue;
    const reached = probes[lowest * cols + c] as Extract<Probe, { kind: "face" }>;
    const yaw = hit.angle + SPLASH.yaws[c]! * look.spread;
    const z = crossHeight(side, plane, exit.x, exit.y, hit.z, yaw, axisPitch + SPLASH.pitches[below]! * look.spread);
    if (z === null) continue;
    zMin = Math.max(zMin, (reached.z + z) / 2);
  }
  return zMin;
}

/** 1 for a pattern right behind the body, falling to 0 at SPLASH.reach: how much of the spray arrives. */
export function arriving(behind: number): number {
  const k = 1 - (behind - SPLASH.fullUntil) / (SPLASH.reach - SPLASH.fullUntil);
  return Math.pow(Math.min(1, Math.max(0, k)), 0.7);
}
