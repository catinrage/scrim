/**
 * A rocket tearing past the listener (Phase 5: "then a rocket hiss that
 * passes by"): each frame, every projectile in flight whose look has a motor
 * (a rocket: client/looks PROJECTILE_LOOKS) and is coming nearer — its
 * straight flight nearest the listener within the next LEAD seconds, closer
 * than RANGE metres — is heard once as a `flyby` at that nearest point, timed
 * to swell as it gets there (the recipe peaks PEAK s in). Its own shooter hears
 * it leave (the launch), not pass. Pure but for the cue it hands `play`.
 */
import { projectileLookOf } from "../client/looks";
import { PROJECTILE } from "../sim/projectiles/projectile";
import type { WorldRead } from "../sim/context";
import { makeCue, type Cue } from "./cues";

/** How far off (m) a rocket passing is heard as a flyby, how far ahead (s) it is foreseen, and when the recipe peaks (s). */
export const FLYBY = { range: 8, lead: 0.45, peak: 0.14 } as const;
/** Slower than this (m/s) nothing tears past. */
const MIN_SPEED = 12;

export class Flybys {
  /** The projectiles heard (or passed over) already, by id. */
  private readonly done = new Set<number>();

  /** This frame: a flyby for each rocket about to pass (lx, ly), the listener `localId` (none: -1). */
  update(world: WorldRead, lx: number, ly: number, localId: number, play: (cue: Cue) => void): void {
    let alive = 0;
    for (const p of world.all(PROJECTILE)) {
      alive++;
      if (this.done.has(p.id) || p.resting || p.dudAt >= 0 || p.owner === localId) continue;
      if (!projectileLookOf(p.def)?.motor) continue;
      const v2 = p.vx * p.vx + p.vy * p.vy;
      if (v2 < MIN_SPEED * MIN_SPEED) continue;
      const dx = p.x - lx;
      const dy = p.y - ly;
      // When its straight flight comes nearest the listener, and how near.
      const t = -(dx * p.vx + dy * p.vy) / v2;
      if (t < 0) {
        // Going away already: it will not pass now.
        this.done.add(p.id);
        continue;
      }
      if (t > FLYBY.lead) continue;
      this.done.add(p.id);
      const cx = p.x + p.vx * t;
      const cy = p.y + p.vy * t;
      const d = Math.hypot(cx - lx, cy - ly);
      if (d > FLYBY.range) continue;
      play(makeCue("flyby", cx, cy, { z: p.z, weapon: p.item, variant: "rocket", amount: 1 - d / FLYBY.range, delay: Math.max(0, t - FLYBY.peak) }));
    }
    // Forget what has gone (a restart reuses ids).
    if (this.done.size > alive + 32) this.done.clear();
  }

  /** Hear projectile `id` afresh: through a portal (the portal gun) it flies a new way, maybe at the listener. */
  forget(id: number): void {
    this.done.delete(id);
  }

  reset(): void {
    this.done.clear();
  }
}
