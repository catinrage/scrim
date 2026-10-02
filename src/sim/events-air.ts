/**
 * The events of what is shot out of the air (Buildings, batch 2: sim/projectiles/intercept.ts), part of the sim's
 * event map (sim/events.ts: `SimEventMap` extends this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface AirEvents {
  /**
   * Projectile `projectileId` (of `def`, launched from `item` by `ownerId`) was struck in the air at (x, y, z) by a
   * round of `source` — `attackerId`'s (the soldier credited), from mount `mountId` when it came from one. `how`: what
   * became of it, as its definition says — "detonate" (it went off there: its payload's own event follows, an
   * `explode` up in the air) or "destroy" (it is gone, spent).
   */
  intercepted: { projectileId: number; def: string; item: string; ownerId: number; attackerId: number; source: string; x: number; y: number; z: number; how: string; mountId?: number };
}
