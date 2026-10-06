/**
 * The Buildings' events (sim/build/), part of the sim's event map (sim/events.ts: `SimEventMap` extends this — that
 * file is as long as a module may be). Moved here whole from it, unchanged.
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface BuildEvents {
  /**
   * Building `entityId` (of definition `def`, its centre at x, y, facing `angle`) did something, soldier `by` behind
   * it (-1: nobody) — `what`: "site" (its first planks are down: a site, from this moment a thing in the world),
   * "built" (it stands whole, and works from now on), "repaired" (a wrench has made it whole again, its head too),
   * "dismantled" (a wrench took it down, or cancelled its site: it is gone, no wreck), "on" and "off" (its switch
   * was thrown), "lit" (its lamp has warmed up to full), "dark" (its lamp has gone out: switched off, shot out or
   * without power), "head" (its head broke: a lamp shot out — the mast stands). `value`: how far it is built, 0..1.
   */
  building: { entityId: number; def: string; what: string; by: number; x: number; y: number; angle: number; value: number };
  /**
   * A blow landed on building `entityId` at (x, y, z), travelling along `angle`: what it took (after its armour:
   * `damage`, 0 for a friend's without friendly fire) and what it has left (`hpLeft`); `head`: it struck its head (a
   * lamp: `hpLeft` is the head's then). The client's sparks, splinters and clangs.
   */
  buildingHit: { entityId: number; def: string; attackerId: number; source: string; damage: number; hpLeft: number; x: number; y: number; z: number; angle: number; damageType: string; head: boolean };
  /**
   * Building `entityId` came down where it stood (`progress`: how far it was built — a site's wreck is a smaller
   * heap), brought down by `by` with `source` (-1, "": nobody's). Its `entityEnd` ("wrecked"), its explosion's
   * `explode` when it has one, and its ruin's `entity` follow.
   */
  buildingWrecked: { entityId: number; def: string; x: number; y: number; angle: number; by: number; source: string; progress: number };
  /**
   * Soldier `soldierId` pressed Fire to put building `def` up at (x, y) and could not: `reason` — "off" (the match
   * does not allow building), "cap" (it has as many standing as it may), "ground" (not on this ground: a roof over
   * it, the wrong floor), "no-room" (a wall, a prop, a body or a hull in the way), "too-close" (to another building).
   */
  buildRefused: { soldierId: number; def: string; reason: string; x: number; y: number };
}
