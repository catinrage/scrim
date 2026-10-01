/**
 * A launcher's high arc as a crew reads it (the emplacements: the mortar's targeting view and its bots): how near and
 * how far its solved high arc can put a round down (`arcRange`: its steepest arc, PITCH.max, comes down past nearer
 * points — the least range —; its farthest arc is the most), and how long a round flies to a point (`flightTime`).
 * The same flight the sim solves a launch with (sim/projectiles/launch.ts `solvePitch`, `reachAt`) over flat ground.
 * Pure; a solve is costly (a few thousand integration steps), so callers that ask every frame keep what they got.
 */
import * as smath from "../../core/smath";
import { TICK_DT } from "../types";
import { farthestPitch, integratorOf, PITCH, reachAt, solvePitch } from "./launch";
import type { FlightBody } from "./flight";
import type { ProjectileDef } from "./types";

/** The least and the most (m, along the ground) a high arc of `def` at `speed` from `z` m up puts a round down at height `tz`. */
export function arcRange(def: ProjectileDef, speed: number, z: number, tz = 0): { min: number; max: number } {
  return { min: reachAt(def, speed, PITCH.max, z, tz), max: reachAt(def, speed, farthestPitch(def, speed, z, tz), z, tz) };
}

/**
 * How long (s) a round of `def` at `speed` from `z` m up flies on the high arc to come down through height `tz` `dist` m
 * off (beyond its reach: its farthest arc's flight; nearer than its least range: its steepest arc's); -1 if it never comes
 * down within PITCH.maxFlight.
 */
export function flightTime(def: ProjectileDef, speed: number, z: number, dist: number, tz = 0): number {
  const pitch = solvePitch(def, speed, z, dist, tz, "high");
  const integrate = integratorOf(def);
  const b: FlightBody = { x: 0, y: 0, z, vx: speed * smath.cos(pitch), vy: 0, vz: speed * smath.sin(pitch), bounces: 0, travelled: 0 };
  const ticks = Math.round(PITCH.maxFlight / TICK_DT);
  for (let i = 0; i < ticks; i++) {
    const z0 = b.z;
    integrate(def, b, i * TICK_DT, TICK_DT, 0);
    if (z0 >= tz && b.z < tz) return (i + (z0 - tz) / (z0 - b.z)) * TICK_DT;
  }
  return -1;
}

/**
 * A launcher's high arc tabulated once (its pitches from its farthest arc to its steepest, where each comes down and
 * after how long): what a targeting view asks every frame — the pitch and flight time for a range — answered by a
 * lookup between the table's rows instead of a solve.
 */
export interface ArcTable {
  readonly min: number;
  readonly max: number;
  /** By range, ascending: the pitch (rad) and the flight time (s) that put a round down there. */
  readonly ranges: readonly number[];
  readonly pitches: readonly number[];
  readonly times: readonly number[];
}

/** The rows an arc table has. */
const ARC_ROWS = 96;

/** How far a round launched at `pitch` goes and how long it flies (s), down through `tz`; null if it never comes down. */
function flight(def: ProjectileDef, speed: number, pitch: number, z: number, tz: number): { dist: number; t: number } | null {
  const integrate = integratorOf(def);
  const b: FlightBody = { x: 0, y: 0, z, vx: speed * smath.cos(pitch), vy: 0, vz: speed * smath.sin(pitch), bounces: 0, travelled: 0 };
  const ticks = Math.round(PITCH.maxFlight / TICK_DT);
  for (let i = 0; i < ticks; i++) {
    const x0 = b.x;
    const z0 = b.z;
    integrate(def, b, i * TICK_DT, TICK_DT, 0);
    if (z0 >= tz && b.z < tz) {
      const k = (z0 - tz) / (z0 - b.z);
      return { dist: x0 + (b.x - x0) * k, t: (i + k) * TICK_DT };
    }
  }
  return null;
}

/** The high arc of `def` at `speed` from `z` m up, down to the ground at `tz`: `ARC_ROWS` pitches from its farthest to its steepest. */
export function arcTable(def: ProjectileDef, speed: number, z: number, tz = 0): ArcTable {
  const top = farthestPitch(def, speed, z, tz);
  const ranges: number[] = [];
  const pitches: number[] = [];
  const times: number[] = [];
  for (let i = ARC_ROWS; i >= 0; i--) {
    const pitch = top + ((PITCH.max - top) * i) / ARC_ROWS;
    const f = flight(def, speed, pitch, z, tz);
    if (!f) continue;
    ranges.push(f.dist);
    pitches.push(pitch);
    times.push(f.t);
  }
  return { min: ranges[0] ?? 0, max: ranges[ranges.length - 1] ?? 0, ranges, pitches, times };
}

/** A range's row in an arc table, blended between its two nearest (clamped to the table's ends): its pitch and flight time. */
export function arcAt(table: ArcTable, range: number): { pitch: number; time: number } {
  const r = table.ranges;
  const n = r.length;
  if (n === 0) return { pitch: PITCH.max, time: 0 };
  if (range <= r[0]!) return { pitch: table.pitches[0]!, time: table.times[0]! };
  if (range >= r[n - 1]!) return { pitch: table.pitches[n - 1]!, time: table.times[n - 1]! };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (r[mid]! <= range) lo = mid;
    else hi = mid;
  }
  const k = (range - r[lo]!) / Math.max(1e-9, r[hi]! - r[lo]!);
  return { pitch: table.pitches[lo]! + (table.pitches[hi]! - table.pitches[lo]!) * k, time: table.times[lo]! + (table.times[hi]! - table.times[lo]!) * k };
}
