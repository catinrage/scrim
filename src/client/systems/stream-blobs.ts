/**
 * A flamethrower's stream, blob by blob (client/systems/stream-fx.ts draws it): each blob of burning fuel leaves
 * the nozzle along the wand, flies the sim's arc (sim/items/stream-arc.ts: bowed up, coming down where the sim's
 * last pulse said) at the look's speed — cast through the world as it leaves, so it stops where the sim's stream
 * would: a wall's face, a post, the floor, a body —, and then splashes: spreading over what it met and climbing a
 * wall's face, cooling, for the look's `linger`. The stream is the blobs born over the last second: aimed as the
 * wand was when each left it, so a sweep bends it like a hose's.
 *
 * Where a blob is at an age is a function of what it was born with (no state steps): the frame places them all
 * afresh, turbulent by their seeds and the clock. Pure: no GL, no particles.
 */
import { hash2 } from "../../core/rng";
import type { GameMap } from "../../sim/game-map";
import { streamZ, streamWidth, type StreamEnd } from "../../sim/items/stream-arc";
import type { StreamAction } from "../../sim/items/types";
import { alongOf, facePlane, faceSide } from "../../render/face-layout";
import type { SootMark } from "../face-marks";
import { spansOn } from "../face-marks";
import type { StreamLook } from "../looks";

/** One blob of burning fuel: born where and when, along what arc, ending where on what. */
export interface Blob {
  born: number;
  x0: number;
  y0: number;
  z0: number;
  /** Its heading (unit), and its arc: where it comes down (m out) and how high it bows. */
  c: number;
  s: number;
  land: number;
  arc: number;
  /** How far it flies (m, along the floor) before it ends, where, on what, and that surface's normal. */
  end: number;
  ex: number;
  ey: number;
  ez: number;
  nx: number;
  ny: number;
  nz: number;
  what: StreamEnd;
  seed: number;
  /** Its splash has left its marks (scorch, sparks). */
  splashed: boolean;
}

/** Where a blob is this frame, how big and how hot. */
export interface BlobAt {
  x: number;
  y: number;
  z: number;
  size: number;
  /** 0..1: how hot it burns (white-hot out of the nozzle, cooling to orange and a sooty red as it flies and splashes). */
  heat: number;
  /** 0..1: how much of its cool rim is black smoke (more as it flies, most as its splash dies). */
  soot: number;
  /** 0..1: how opaque it is (fading as its splash dies). */
  alpha: number;
  /** Its direction on the floor (unit: along its flight; its splash's spread) and how far it is drawn out along it. */
  dirX: number;
  dirY: number;
  stretch: number;
  /** 0..1: how far along the stream (its flight, then 1). */
  along: number;
  /** It has splashed. */
  splash: boolean;
}

/** The share of blobs whose splash rolls on up as black smoke (those whose seed is below it). */
export const SMOKE_SHARE = 0.32;

/** How long blob `b`'s smoke rolls (s; 0: it makes none): its look's smoke life, by its seed. */
function smokeLife(b: Blob, look: StreamLook): number {
  if (b.seed >= SMOKE_SHARE) return 0;
  const [lo, hi] = look.smoke.life;
  return lo + (hi - lo) * (b.seed / SMOKE_SHARE);
}

/** A blob's whole life (s): its flight, its splash, and — one in so many — the smoke it rolls up as. */
export const lifeOf = (b: Blob, look: StreamLook): number => b.end / look.speed + look.linger * 0.5 + Math.max(look.linger * 0.5, smokeLife(b, look));

/** Where a blob's smoke is: the puff's middle, its size (m) and how thick it is. */
export interface SmokeAt {
  x: number;
  y: number;
  z: number;
  size: number;
  alpha: number;
}

/**
 * Blob `b`'s smoke `age` s after it left the nozzle (into `out`; false: it makes none, or not now): once its splash
 * is half done it rolls up off where it ended as black smoke — rising, swelling, leaning downwind (`wx`, `wy`: the
 * wind, m/s), thinning away.
 */
export function smokeAt(b: Blob, age: number, look: StreamLook, wx: number, wy: number, out: SmokeAt): boolean {
  const life = smokeLife(b, look);
  const t = age - b.end / look.speed - look.linger * 0.5;
  if (life <= 0 || t <= 0 || t >= life) return false;
  const k = t / life;
  const a = b.seed * 97.3;
  const S = look.smoke;
  out.x = b.ex + (wx * 0.3 + Math.cos(a) * 0.25) * t;
  out.y = b.ey + (wy * 0.3 + Math.sin(a) * 0.25) * t;
  out.z = b.ez + 0.5 + S.rise * t;
  out.size = S.size[0] + (S.size[1] - S.size[0]) * Math.sqrt(k);
  out.alpha = S.alpha * Math.min(1, k * 6) * Math.pow(1 - k, 1.4);
  return true;
}

/** Seeded turbulence in −1..1 for blob `seed` at time t (a sum of slow and fast swirls). */
function swirl(seed: number, t: number, k: number): number {
  const p = seed * 6.2832;
  return 0.55 * Math.sin(t * (4.1 + k) + p * 3.1) + 0.3 * Math.sin(t * (9.3 + 2 * k) + p * 7.7) + 0.15 * Math.sin(t * 17.9 + p * 13.3);
}

/** Where blob `b` is `age` s after it left the nozzle (into `out`): flying its arc, or splashed where it ended. */
export function blobAt(b: Blob, age: number, action: StreamAction, look: StreamLook, t: number, out: BlobAt): BlobAt {
  const flight = b.end / look.speed;
  const [s0, s1] = look.size;
  if (age < flight) {
    const d = age * look.speed;
    const u = Math.min(1, d / action.range);
    // Turbulent across its line and up: the stream widens and rolls as it burns.
    const w = streamWidth(action, d) * 0.9;
    const side = swirl(b.seed, t, 0) * w;
    const lift = swirl(b.seed + 0.37, t, 1) * w * 0.5 + 0.28 * u * u;
    out.x = b.x0 + b.c * d - b.s * side;
    out.y = b.y0 + b.s * d + b.c * side;
    out.z = Math.max(0.03, streamZ(b.z0, d, b.land, b.arc) + lift);
    out.size = (s0 + (s1 - s0) * Math.sqrt(u)) * (0.8 + 0.4 * hash2(Math.floor(b.seed * 1e6), 3, 7));
    // Yellow-white out of the nozzle, orange as it spreads, a deep red at its far end, its rim ever sootier.
    out.heat = 0.86 - 0.56 * u;
    out.soot = 0.25 + 0.75 * u;
    out.alpha = 1;
    out.dirX = b.c;
    out.dirY = b.s;
    // Drawn out along its flight near the nozzle (a jet), rounder as it slows and spreads.
    out.stretch = 1.1 * (1 - u) + 0.25;
    out.along = d / Math.max(b.end, 1e-6);
    out.splash = false;
    return out;
  }
  // Splashed: spreading over what it met, climbing a wall's face, cooling.
  const k = Math.min(1, (age - flight) / look.linger);
  const spread = 0.25 + 0.55 * k;
  const a = b.seed * 6.2832 * 3;
  const size = s1 * (0.75 + 0.6 * k) * (0.8 + 0.4 * hash2(Math.floor(b.seed * 1e6), 5, 9));
  if (b.what === "wall" || b.what === "post") {
    const n = Math.hypot(b.nx, b.ny) || 1;
    const nx = b.nx / n;
    const ny = b.ny / n;
    const along = Math.cos(a) * spread;
    out.x = b.ex + nx * size * 0.45 - ny * along;
    out.y = b.ey + ny * size * 0.45 + nx * along;
    out.z = b.ez + k * 1.1 * (0.6 + 0.4 * Math.sin(a * 1.7));
  } else {
    out.x = b.ex + Math.cos(a) * spread * 0.8;
    out.y = b.ey + Math.sin(a) * spread * 0.8;
    out.z = b.ez + 0.12 + k * 0.5;
  }
  out.size = size;
  out.heat = (0.62 - 0.12 * (b.end / action.range)) * (1 - 0.75 * k);
  out.soot = 0.55 + 0.45 * k;
  out.alpha = 1 - k * k;
  out.dirX = Math.cos(a);
  out.dirY = Math.sin(a);
  out.stretch = 0.15;
  out.along = 1;
  out.splash = true;
  return out;
}

/**
 * The soot a blob splashing on a wall's face at (x, y, z) leaves there — its outward normal (nx, ny) —, `radius` m
 * across, `strength` dark: the faces of that plane it covers that show, or null when it met no tile's face (a palm).
 */
export function wallSoot(map: GameMap, x: number, y: number, z: number, nx: number, ny: number, radius: number, strength: number): SootMark | null {
  const side = faceSide(nx, ny);
  if (side < 0) return null;
  const tx = Math.floor(x - nx * 0.05);
  const ty = Math.floor(y - ny * 0.05);
  if (!(map.heightAt(tx, ty) > 0)) return null;
  const along = alongOf(side, x, y);
  const cz = Math.max(0.2, z);
  const spans = spansOn(map, side, facePlane(side, tx, ty), along, radius, cz - radius * 0.5, cz + radius * 1.7);
  return spans.length > 0 ? { side, along, z: cz, radius, strength, spans } : null;
}
