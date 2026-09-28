/**
 * The effects track's side of the decal map (render/decals.ts): a bounded
 * queue of new stamps handed to the renderer once (stamps only when new),
 * footprints that fade (a ring of live prints re-sent under a `FadeLayer`
 * control stamp while they fade), and marks made where the local eye cannot
 * see, held back until it does (so a blood pool in the fog of war does not
 * give a kill away).
 */
import type { RGB } from "../../core/math";
import type { DecalStamp } from "../../render/frame";
import { DECAL_KIND, MAX_STAMPS } from "../../render/decals";
import type { VisibilityQuery } from "../visibility";

/** New stamps waiting for a frame (the oldest are dropped past this). */
export const MAX_PENDING = 1024;
/** Footprints alive at once (the oldest goes first). */
export const MAX_PRINTS = 240;
/** Marks waiting to be seen (the oldest are dropped past this), and how many are checked per frame. */
export const MAX_HIDDEN = 256;
const HIDDEN_CHECKS = 24;
/** A footprint holds, then fades out (s). */
export const PRINT_HOLD = 5;
export const PRINT_FADE = 14;
/** How often (s, game time) fading prints are redrawn. */
export const REFADE_EVERY = 0.5;

interface Print {
  strength: number;
  born: number;
  /** How much longer than a print on bare ground it holds and fades (snow keeps them: weather round). */
  life: number;
  /** Its stamp, made once and re-sent (its alpha updated) at every rebuild. */
  stamp: DecalStamp;
}

/** A footprint's strength (0..1 of its own) at `age` seconds; `life` stretches its hold and fade (snow). */
export function printFade(age: number, life = 1): number {
  const a = age / Math.max(life, 1e-3);
  if (a <= PRINT_HOLD) return 1;
  return Math.max(0, 1 - (a - PRINT_HOLD) / PRINT_FADE);
}

const FADE_STAMP: DecalStamp = { x: 0, y: 0, radius: 1, rot: 0, kind: DECAL_KIND.FadeLayer, color: [0, 0, 0], alpha: 0, seed: 0 };

export class DecalQueue {
  private pending: DecalStamp[] = [];
  private readonly prints: Print[] = [];
  private readonly newPrints: Print[] = [];
  private hidden: DecalStamp[] = [];
  private hiddenCursor = 0;
  /** Scratch for update(): hidden marks seen this frame. */
  private readonly seen = new Set<number>();
  private time = 0;
  private refadeAt = 0;
  /** A print was dropped or ran out: the layer must be rebuilt without it. */
  private dirty = false;
  /** Stamps handed to the renderer so far (debug). */
  sent = 0;
  dropped = 0;

  /** A mark that stays (blood, pool, scorch, hole). Hidden ones wait until the eye sees the spot. */
  add(stamp: DecalStamp, hidden = false): void {
    if (hidden) {
      this.hidden.push(stamp);
      if (this.hidden.length > MAX_HIDDEN) {
        this.hidden.splice(0, this.hidden.length - MAX_HIDDEN);
        this.dropped++;
      }
      return;
    }
    this.pending.push(stamp);
    if (this.pending.length > MAX_PENDING) {
      this.pending.splice(0, this.pending.length - MAX_PENDING);
      this.dropped++;
    }
  }

  /** A footprint (toe along `rot`), `strength` 0..1 by surface; `life` stretches how long it lasts (snow). */
  addPrint(x: number, y: number, rot: number, strength: number, color: RGB, seed: number, life = 1): void {
    const stamp: DecalStamp = { x, y, z: 0, radius: 0.17, rot, kind: DECAL_KIND.Footprint, color, alpha: strength, seed };
    const p: Print = { strength, born: this.time, life, stamp };
    this.prints.push(p);
    this.newPrints.push(p);
    if (this.prints.length > MAX_PRINTS) {
      this.prints.shift();
      this.dirty = true;
    }
  }

  /** Advance the clock (game seconds) and let marks the eye can now see through. */
  update(dt: number, visibility: VisibilityQuery | null): void {
    this.time += dt;
    const before = this.prints.length;
    while (this.prints.length > 0 && printFade(this.time - this.prints[0]!.born, this.prints[0]!.life) <= 0) this.prints.shift();
    if (this.prints.length !== before) this.dirty = true;
    const n = this.hidden.length;
    if (!visibility || n === 0) return;
    // A few each frame, round robin: a mark appears once the eye sees its spot.
    const checks = Math.min(HIDDEN_CHECKS, n);
    const seen = this.seen;
    seen.clear();
    for (let k = 0; k < checks; k++) {
      const i = (this.hiddenCursor + k) % n;
      const s = this.hidden[i]!;
      if (visibility.canSee(s.x, s.y, Math.max(0, s.z ?? 0))) seen.add(i);
    }
    if (seen.size > 0) {
      for (const i of seen) this.add(this.hidden[i]!);
      this.hidden = this.hidden.filter((_, i) => !seen.has(i));
    }
    this.hiddenCursor = (this.hiddenCursor + checks) % Math.max(1, this.hidden.length);
  }

  /** Hand the new stamps to this frame (DrawLists.decals), each exactly once. */
  flush(out: DecalStamp[]): void {
    // Prints are in birth order: the oldest is the first to fade. A print dropped or run out
    // waits for the next rebuild too (at most REFADE_EVERY): each one is a full-map copy.
    const fading = this.prints.length > 0 && this.time - this.prints[0]!.born > PRINT_HOLD * this.prints[0]!.life;
    const refade = (this.dirty || fading) && this.time >= this.refadeAt;
    const room = MAX_STAMPS - (refade ? this.prints.length + 1 : this.newPrints.length);
    const n = Math.min(this.pending.length, Math.max(0, room));
    for (let i = 0; i < n; i++) out.push(this.pending[i]!);
    if (n > 0) this.pending.splice(0, n);
    this.sent += n;
    if (refade) {
      out.push(FADE_STAMP);
      for (const p of this.prints) out.push(this.printStamp(p));
      this.sent += this.prints.length;
      this.refadeAt = this.time + REFADE_EVERY;
      this.dirty = false;
    } else {
      for (const p of this.newPrints) out.push(this.printStamp(p));
      this.sent += this.newPrints.length;
    }
    this.newPrints.length = 0;
  }

  /** Forget everything (sandbox restart: the map is wiped). */
  reset(): void {
    this.pending = [];
    this.prints.length = 0;
    this.newPrints.length = 0;
    this.hidden = [];
    this.dirty = false;
  }

  get counts(): { pending: number; prints: number; hidden: number; sent: number; dropped: number } {
    return { pending: this.pending.length, prints: this.prints.length, hidden: this.hidden.length, sent: this.sent, dropped: this.dropped };
  }

  /** The print's own stamp at its current strength (the renderer packs it this frame). */
  private printStamp(p: Print): DecalStamp {
    p.stamp.alpha = p.strength * printFade(this.time - p.born, p.life);
    return p.stamp;
  }
}
