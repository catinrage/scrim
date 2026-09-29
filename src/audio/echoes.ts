/**
 * Wall echoes, ported from Sonic Sense's `echoTaps` (audio/director.ts):
 * probe the tile map in a ring of rays around a sound and turn each wall the
 * rays meet into a delayed, darkened copy of the sound — nearer walls answer
 * sooner and louder. A shot in the tunnel comes back as a dense, quick slap
 * from both sides and the roof; one in the open yard as soft, late returns
 * off the far walls, left and right.
 *
 * Echo Strike adds: physical delays (the extra path out and back at 343 m/s,
 * plus a small offset that keeps close walls out of comb-filter range), low
 * blocks (crates, sandbags) that reflect only a little, the covered roof of an
 * arcade or tunnel as a reflector of its own, and an `enclosure` measure that
 * drives the reverb send.
 *
 * Reflections off different stretches of wall are incoherent, so rays that
 * merge into one tap add by power (√Σg²), each ray carries 1/√RAYS of the
 * room, and only rays on the same side (left / right of the source) merge:
 * a symmetric corridor answers from both sides instead of collapsing into one
 * mono copy. An odd ray count keeps mirror walls from answering in lockstep.
 * No tap is ever louder than MAX_TAP_GAIN (a second shot, not an echo).
 * Pure: tested on test maps in tests/audio-echoes.test.ts.
 */
import { traceTiles, type TileQuery } from "../sim/hitscan";
import { SPEED_OF_SOUND } from "./spatial";

export interface EchoTap {
  /** Seconds after the sound. */
  delay: number;
  gain: number;
  /** -1 (left) .. 1 (right): which side of the source the wall is. */
  pan: number;
  /** Low-pass cutoff (Hz): far echoes are darker. */
  cutoff: number;
}

export interface RoomEcho {
  /** Strongest taps, in delay order. */
  taps: EchoTap[];
  /** 0 (open field) .. 1 (walls close all round): scales the reverb send. */
  enclosure: number;
  /** The sound is under a covered roof (arcade, tunnel). */
  roofed: boolean;
}

/** What the probe needs from the map (GameMap satisfies it). */
export interface EchoMap extends TileQuery {
  heightAt(tx: number, ty: number): number;
  isCovered(tx: number, ty: number): boolean;
}

export const ECHO_RAYS = 17;
export const MAX_TAPS = 6;
/** How far the probe looks (m). */
export const ECHO_RADIUS = 28;
/** Taps from the same side closer together than this (s) merge into one (a few metres of wall). */
const MERGE_GAP = 0.008;
/** The loudest a single echo tap may be, relative to the sound itself. */
export const MAX_TAP_GAIN = 0.5;
/** Keeps the first reflection out of comb-filter range (s). */
const BASE_DELAY = 0.02;
/** A wall this tall or taller reflects fully; lower blocks proportionally less. */
const FULL_HEIGHT = 1.8;
/** Reflection strength (all rays together, by power) and how fast it falls with distance. */
const REFLECT = 1.2;
const RAY_GAIN = REFLECT / Math.sqrt(ECHO_RAYS);
const REFLECT_FALLOFF = 0.22;
/** A covered roof (2.2 m) answers almost at once and strongly. */
const ROOF_TAP: Omit<EchoTap, "pan"> = { delay: BASE_DELAY + (2 * 2.2) / SPEED_OF_SOUND, gain: 0.28, cutoff: 5200 };
const ROOF_ENCLOSURE = 0.35;

/** Echo pattern around (x, y), probing `radius` metres. */
export function probeRoom(map: EchoMap, x: number, y: number, radius = ECHO_RADIUS): RoomEcho {
  // A sound on top of a block (a grenade resting on a crate) is above the walls round it: no close slap.
  if (map.isSolid(Math.floor(x), Math.floor(y))) return { taps: [], enclosure: 0, roofed: false };
  const raw: EchoTap[] = [];
  let enclosure = 0;
  for (let i = 0; i < ECHO_RAYS; i++) {
    const a = ((i + 0.5) / ECHO_RAYS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const hit = traceTiles(map, x, y, dx, dy, radius);
    if (!hit) continue;
    const d = Math.max(0.3, hit.t);
    const strength = Math.min(1, map.heightAt(hit.tx, hit.ty) / FULL_HEIGHT);
    enclosure += (1 - d / radius) * strength;
    raw.push({
      delay: BASE_DELAY + (2 * d) / SPEED_OF_SOUND,
      gain: (RAY_GAIN * strength) / (1 + d * REFLECT_FALLOFF),
      pan: dx * 0.8,
      cutoff: 7500 / (1 + d * 0.18),
    });
  }
  const roofed = map.isCovered(Math.floor(x), Math.floor(y));
  if (roofed) raw.push({ ...ROOF_TAP, pan: 0 });
  const taps = strongest(merge(raw));
  for (const t of taps) t.gain = Math.min(MAX_TAP_GAIN, t.gain);
  const open = Math.min(1, enclosure / ECHO_RAYS);
  return { taps, enclosure: Math.min(1, roofed ? open + ROOF_ENCLOSURE : open), roofed };
}

/** Which side of the source a tap answers from: -1 left, 1 right, 0 overhead (the roof). */
const side = (t: EchoTap): number => Math.sign(t.pan);

/**
 * Merge same-side taps closer than MERGE_GAP: gains add by power, delay, pan
 * and cutoff are power-weighted.
 */
function merge(raw: EchoTap[]): EchoTap[] {
  raw.sort((a, b) => a.delay - b.delay);
  const out: EchoTap[] = [];
  const open: (EchoTap | undefined)[] = [undefined, undefined, undefined];
  for (const tap of raw) {
    const k = side(tap) + 1;
    const last = open[k];
    if (last && tap.delay - last.delay < MERGE_GAP) {
      const a = last.gain * last.gain;
      const b = tap.gain * tap.gain;
      const w = a + b;
      last.delay = (last.delay * a + tap.delay * b) / w;
      last.pan = (last.pan * a + tap.pan * b) / w;
      last.cutoff = (last.cutoff * a + tap.cutoff * b) / w;
      last.gain = Math.sqrt(w);
    } else {
      const t = { ...tap };
      out.push(t);
      open[k] = t;
    }
  }
  return out;
}

/** The combined level of a room's echoes (incoherent: √Σg²), relative to the sound. */
export function echoEnergy(room: RoomEcho): number {
  let sum = 0;
  for (const t of room.taps) sum += t.gain * t.gain;
  return Math.sqrt(sum);
}

/** The MAX_TAPS loudest, back in delay order. */
function strongest(taps: EchoTap[]): EchoTap[] {
  return taps
    .sort((a, b) => b.gain - a.gain)
    .slice(0, MAX_TAPS)
    .sort((a, b) => a.delay - b.delay);
}

/**
 * Echo patterns memoised per tile: every sound from the same tile hears the
 * same room (probed from the tile's centre). No allocation after the first
 * sound on a tile. A map whose tiles changed (a wall broke: its `version`
 * moved, sim/game-map.ts) has its rooms probed afresh.
 */
export class RoomCache {
  private readonly rooms = new Map<number, RoomEcho>();
  private version: number;

  constructor(
    private readonly map: EchoMap & { readonly w: number; readonly version?: number },
    private readonly radius = ECHO_RADIUS,
  ) {
    this.version = map.version ?? 0;
  }

  at(x: number, y: number): RoomEcho {
    if ((this.map.version ?? 0) !== this.version) {
      this.version = this.map.version ?? 0;
      this.rooms.clear();
    }
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const key = ty * this.map.w + tx;
    let room = this.rooms.get(key);
    if (!room) {
      room = probeRoom(this.map, tx + 0.5, ty + 0.5, this.radius);
      this.rooms.set(key, room);
    }
    return room;
  }

  get size(): number {
    return this.rooms.size;
  }
}
