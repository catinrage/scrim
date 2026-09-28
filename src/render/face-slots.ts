/**
 * Which wall faces own a slot of the face atlas (effects track; pure, no GL:
 * render/face-decals.ts uploads `lookup` and clears the slots it is told to).
 * A face gets a slot the first time something marks it and keeps it while it
 * is marked again; when every slot is taken, the face marked least recently
 * gives its slot up (its marks vanish) — bounded memory, oldest first.
 *
 * `lookup` is the scene's lookup texture: RGBA8, a texel per tile, one channel
 * per side (render/face-layout.ts FACE_SIDE), holding slot + 1 (0: no marks).
 */
import { FACE_SLOTS } from "./face-layout";

/** A face's slot, and whether it held another face's marks (the caller clears it before drawing). */
export interface SlotGrant {
  slot: number;
  reused: boolean;
}

export class FaceSlots {
  /** Face key → slot. */
  private readonly slotOf = new Map<number, number>();
  /** Slot → face key (−1: free). */
  private readonly keyOf: Int32Array;
  /** Slot → when it was last marked (a counter). */
  private readonly usedAt: Float64Array;
  private clock = 0;
  /** Slots never handed out since the last clear (they are clean). */
  private fresh = 0;
  mapW = 1;
  mapH = 1;
  lookup = new Uint8Array(4);
  /** `lookup` changed since the last upload. */
  dirty = true;

  constructor(readonly capacity = FACE_SLOTS) {
    if (capacity < 1 || capacity > 255) throw new Error(`FaceSlots: ${capacity} slots do not fit the lookup's byte`);
    this.keyOf = new Int32Array(capacity).fill(-1);
    this.usedAt = new Float64Array(capacity);
  }

  /** Size the lookup for a map (forgets every face). */
  resize(mapW: number, mapH: number): void {
    this.mapW = Math.max(1, mapW);
    this.mapH = Math.max(1, mapH);
    this.lookup = new Uint8Array(this.mapW * this.mapH * 4);
    this.clear();
  }

  /** Forget every face (a restart wipes the atlas). */
  clear(): void {
    this.slotOf.clear();
    this.keyOf.fill(-1);
    this.usedAt.fill(0);
    this.clock = 0;
    this.fresh = 0;
    this.lookup.fill(0);
    this.dirty = true;
  }

  /** The key of tile (tx, ty)'s face `side` (its byte in `lookup`), or −1 off the map. */
  key(tx: number, ty: number, side: number): number {
    if (tx < 0 || ty < 0 || tx >= this.mapW || ty >= this.mapH || side < 0 || side > 3) return -1;
    return (ty * this.mapW + tx) * 4 + side;
  }

  /** The slot a face holds, or −1. */
  find(tx: number, ty: number, side: number): number {
    return this.slotOf.get(this.key(tx, ty, side)) ?? -1;
  }

  /** Faces holding a slot. */
  get size(): number {
    return this.slotOf.size;
  }

  /**
   * A slot for a face about to be marked: the one it has, a clean one, or the
   * one marked least recently (taken from its face). Null off the map.
   */
  acquire(tx: number, ty: number, side: number): SlotGrant | null {
    const key = this.key(tx, ty, side);
    if (key < 0) return null;
    const have = this.slotOf.get(key);
    if (have !== undefined) {
      this.usedAt[have] = ++this.clock;
      return { slot: have, reused: false };
    }
    let slot: number;
    let reused = false;
    if (this.fresh < this.capacity) {
      slot = this.fresh++;
    } else {
      slot = 0;
      for (let i = 1; i < this.capacity; i++) if (this.usedAt[i]! < this.usedAt[slot]!) slot = i;
      const old = this.keyOf[slot]!;
      if (old >= 0) {
        this.slotOf.delete(old);
        this.lookup[old] = 0;
      }
      reused = true;
    }
    this.slotOf.set(key, slot);
    this.keyOf[slot] = key;
    this.usedAt[slot] = ++this.clock;
    this.lookup[key] = slot + 1;
    this.dirty = true;
    return { slot, reused };
  }
}
