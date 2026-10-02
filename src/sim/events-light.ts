/**
 * The events of light and shadow (Arcana, batch 4), part of the sim's event map (sim/events.ts: `SimEventMap` extends
 * this — that file is as long as a module may be): a searing light burning a darkness (sim/areas/swallow.ts), a veil
 * gathering and breaking (sim/veil.ts), a spirit's orb settling on someone (sim/projectiles/mark.ts).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface LightEvents {
  // darkness and the light that burns it — sim/areas/swallow.ts
  /**
   * A searing light burnt a hole through area `areaId` (of `def`: one that swallows light) at (x, y), `radius` m wide:
   * `item`'s light (a column of sunlight, a spirit's glow), `owner`'s. One every beat it stands in it; the area
   * shrinks as it is worn away, and its end ("burnt") is its `areaEnd`.
   */
  sear: { areaId: number; def: string; item: string; owner: number; x: number; y: number; radius: number };
  // a veil — sim/veil.ts
  /**
   * Soldier `soldierId`'s veil (worn `item`) gathered whole (`on`), or broke (not `on`) where it stands — `why`:
   * "light" (light fell on it), "stand" (it got up), "move" (it went too fast), "shot" (it fired, swung or threw),
   * "gone" (it no longer wears one, sits in something, or is dead).
   */
  veil: { soldierId: number; item: string; on: boolean; why: string; x: number; y: number };
  // a spirit's orb — sim/projectiles/mark.ts
  /**
   * What `owner` launched (`item`; projectile `sourceId` of definition `def`, gone now) settled on soldier `targetId`
   * at (x, y), `z` up: `took` of its statuses took hold, the longest for `hold` s.
   */
  mark: { sourceId: number; targetId: number; owner: number; item: string; def: string; x: number; y: number; z: number; took: number; hold: number };
}
