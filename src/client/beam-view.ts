/**
 * The beams as shown (Phase 4: the laser rifle): each soldier's beam from the sim's `beam` events — the stretches of
 * its last tick (the muzzle's, then one out of each portal it went through), where the last one ended the tick
 * before (the drawn end eases between the two by the frame's blend, as the soldiers do), how long it has been on
 * (the charge's flare) and since it went off (it collapses over OFF_FADE). A beam is on while its last stretch came
 * in the latest tick or the one before; its look is its item's.
 *
 * Pure (no GL, no audio): the beams system draws it (client/systems/beams.ts), the audio director's loops follow it
 * (audio/beam-loops.ts), tests drive it with events.
 */
import type { SimEventMap } from "../sim/events";
import type { Surface } from "../sim/map-types";
import { lookOf, type BeamLook } from "./looks";

/** Seconds a beam that went off takes to collapse. */
export const OFF_FADE = 0.07;
/** Most stretches a beam shows (the muzzle's and one out of each portal: sim/portals/rounds.ts MAX_HOPS + 1). */
export const MAX_STRETCHES = 4;

export type BeamEnd = SimEventMap["beam"]["end"];

/** One stretch of a beam, as the sim fired it. */
export interface BeamStretch {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  hop: number;
  end: BeamEnd;
  targetId: number;
  nx: number;
  ny: number;
  nz: number;
  surface: Surface;
}

/** A soldier's beam as shown. */
export interface ShownBeam {
  readonly soldierId: number;
  /** What fires it, in which of its modes (its look: a laser's colour; -1 an item without modes). */
  item: string;
  mode: number;
  look: BeamLook | null;
  /** The sim tick of its last stretches. */
  tick: number;
  /** Its last tick's stretches (the first `count`). */
  readonly stretches: BeamStretch[];
  count: number;
  /** Where its last stretch ended the tick before (null: it was not on). */
  prev: { x: number; y: number; z: number } | null;
  /** Seconds it has been on, and since it went off (0 while on). */
  on: number;
  off: number;
  /** It set its target burning in its last tick; what it was on took a pulse. */
  burning: boolean;
  pulse: boolean;
}

const stretch = (): BeamStretch => ({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, hop: 0, end: "range", targetId: -1, nx: 0, ny: 0, nz: 0, surface: "stone" });

export class BeamViews {
  private readonly beams = new Map<number, ShownBeam>();

  /** A `beam` event of sim tick `tick`. */
  onBeam(e: SimEventMap["beam"], tick: number): void {
    let b = this.beams.get(e.soldierId);
    if (!b) {
      b = { soldierId: e.soldierId, item: e.item, mode: -1, look: null, tick: -1, stretches: [], count: 0, prev: null, on: 0, off: 0, burning: false, pulse: false };
      this.beams.set(e.soldierId, b);
    }
    if (b.tick !== tick) {
      // A new tick: the last one's end is where the drawn end eases from; a beam off since starts afresh.
      const last = b.count > 0 ? b.stretches[b.count - 1]! : null;
      b.prev = last && b.tick === tick - 1 ? { x: last.x1, y: last.y1, z: last.z1 } : null;
      if (b.tick < tick - 1 || b.off > 0) {
        b.on = 0;
        b.off = 0;
      }
      b.tick = tick;
      b.count = 0;
      b.burning = false;
      b.pulse = false;
    }
    const mode = e.mode ?? -1;
    if (b.item !== e.item || b.mode !== mode || !b.look) {
      b.item = e.item;
      b.mode = mode;
      b.look = lookOf(e.item, e.mode)?.beam ?? null;
    }
    if (b.count >= MAX_STRETCHES) return;
    if (b.stretches.length <= b.count) b.stretches.push(stretch());
    const s = b.stretches[b.count++]!;
    s.x0 = e.x0;
    s.y0 = e.y0;
    s.z0 = e.z0;
    s.x1 = e.x1;
    s.y1 = e.y1;
    s.z1 = e.z1;
    s.hop = e.hop;
    s.end = e.end;
    s.targetId = e.targetId;
    s.nx = e.nx;
    s.ny = e.ny;
    s.nz = e.nz;
    s.surface = e.surface;
    b.burning ||= e.burning;
    b.pulse ||= e.pulse;
  }

  /** One frame at sim tick `tick` (`dt` s of game time): the on and off clocks run; long-gone beams are dropped. */
  update(tick: number, dt: number): void {
    for (const [id, b] of this.beams) {
      if (isOn(b, tick)) {
        b.on += dt;
        b.off = 0;
      } else {
        b.off += dt;
        if (b.off > OFF_FADE + 1) this.beams.delete(id);
      }
    }
  }

  /** Every beam shown, on or collapsing. */
  all(): IterableIterator<ShownBeam> {
    return this.beams.values();
  }

  /** Soldier `id`'s beam (undefined: none lately). */
  of(id: number): ShownBeam | undefined {
    return this.beams.get(id);
  }

  forget(id: number): void {
    this.beams.delete(id);
  }

  clear(): void {
    this.beams.clear();
  }

  get size(): number {
    return this.beams.size;
  }
}

/** On at sim tick `tick`: its last stretches came this tick or the one before. */
export const isOn = (b: Pick<ShownBeam, "tick">, tick: number): boolean => b.tick >= tick - 1;

/** How much of it shows (0..1): all while on, collapsing over OFF_FADE once off. */
export const shownShare = (b: Pick<ShownBeam, "off">): number => (b.off <= 0 ? 1 : Math.max(0, 1 - b.off / OFF_FADE));

/** The drawn end of its last stretch: from the tick before's to this tick's by the frame's blend `alpha`. */
export function drawnEnd(b: ShownBeam, alpha: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const s = b.stretches[b.count - 1]!;
  const p = b.prev;
  const k = p && b.off <= 0 ? Math.min(1, Math.max(0, alpha)) : 1;
  out.x = p ? p.x + (s.x1 - p.x) * k : s.x1;
  out.y = p ? p.y + (s.y1 - p.y) * k : s.y1;
  out.z = p ? p.z + (s.z1 - p.z) * k : s.z1;
  return out;
}
