/**
 * The aim punch as the screen shows it (presentation only: the sim's
 * `Soldier.punch` stays authoritative, sim/punch.ts). A blow is felt when its
 * tracer lands (client/tracer.ts), so each soldier's shown punch replays the
 * sim's spring from the `hit` events' `punch`: a blow joins it when its tracer
 * lands, where the sim's spring has taken it by then (`addPunch` at its age).
 * The spring is linear, so from that moment the shown punch is the sim's:
 * the crosshair shows where the next round goes.
 *
 * The soldier system owns the one table (its tracer clock lands the blows:
 * client/systems/soldiers.ts) and draws each soldier facing its aim plus its
 * punch; the crosshair and the scope read it through `livePunch`
 * (ui/game-ui.ts, client/systems/effects-post.ts). Allocates only when a blow
 * lands on a soldier at rest.
 */
import { addPunch, settlePunch, type PunchSpring } from "../sim/punch";

export class ShownPunch {
  private readonly springs = new Map<number, PunchSpring>();

  /** A blow of `delta` (rad: the hit's `punch`) given `age` seconds ago lands on soldier `id`. */
  land(id: number, delta: number, age: number): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    let p = this.springs.get(id);
    if (!p) {
      p = { punch: 0, punchVel: 0 };
      this.springs.set(id, p);
    }
    addPunch(p, delta, age);
  }

  /** Every spring `dt` seconds on (game time: slow motion slows it, a pause holds it); those at rest are dropped. */
  step(dt: number): void {
    if (dt <= 0) return;
    for (const [id, p] of this.springs) {
      settlePunch(p, dt);
      if (p.punch === 0 && p.punchVel === 0) this.springs.delete(id);
    }
  }

  /** Soldier `id`'s punch as shown (rad; 0 at rest). */
  of(id: number): number {
    return this.springs.get(id)?.punch ?? 0;
  }

  /** Back on its feet or gone: soldier `id` shows no punch. */
  forget(id: number): void {
    this.springs.delete(id);
  }

  clear(): void {
    this.springs.clear();
  }
}

/** The soldier system's table (null: none attached). */
let live: ShownPunch | null = null;

/** Soldier system only: the table the crosshair and the scope read (null: forget it). */
export function publishPunches(p: ShownPunch | null): void {
  live = p;
}

/** Soldier system only, as its match ends: its table is read no more (another match's since is left alone). */
export function retractPunches(p: ShownPunch): void {
  if (live === p) live = null;
}

/** Soldier `id`'s punch as shown this frame (rad; 0 with no soldier system or no punch). */
export const livePunch = (id: number): number => live?.of(id) ?? 0;

/**
 * The point (x, y) turned by `punch` (rad) round (cx, cy), into `out`: where
 * an aim point goes when the aim is punched (the rig's gun, the crosshair, the
 * scope's circle).
 */
export function punchedPoint(cx: number, cy: number, x: number, y: number, punch: number, out: { x: number; y: number }): { x: number; y: number } {
  const c = Math.cos(punch);
  const s = Math.sin(punch);
  const dx = x - cx;
  const dy = y - cy;
  out.x = cx + dx * c - dy * s;
  out.y = cy + dx * s + dy * c;
  return out;
}
