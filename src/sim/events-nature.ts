/**
 * The events of what is raised (Arcana, batch 3: nature and death), part of the sim's event map (sim/events.ts:
 * `SimEventMap` extends this — that file is as long as a module may be): a body stood back up as its raiser's own
 * (sim/items/raise.ts, sim/summons/).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface NatureEvents {
  // what is raised — sim/items/raise.ts, sim/summons/
  /**
   * Soldier `soldierId` raised with `item` the body soldier `bodyId` left (its life `life`: what a client knows that
   * body by): `summonId` — its `spawn` came just before — stands where it fell, at (x, y), the body having lain along
   * `angle` from there, and takes `rise` s to stand up. A call refused is a `callRefused` (reasons "body", "range",
   * "unseen", "blocked").
   */
  raise: { soldierId: number; item: string; summonId: number; bodyId: number; life: number; x: number; y: number; angle: number; rise: number };
}
