/**
 * The units' events (sim/units/; the base-war mode), part of the sim's event map (sim/events.ts: `SimEventMap` extends
 * this). A unit's blows are the ordinary `shot`, `bullet`, `hit` (`targetKind` "unit") and `heal`; its end is its own.
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface UnitEvents {
  /**
   * Unit `unitId` (UNITS id `def`, of team `team`, squad `squad`) is down at (x, y), struck along `angle` by
   * `source`: credited to soldier `killerId` (-1: nobody), dealt by entity `byId` (a unit's gun, a rocket; -1: hands),
   * for side `killerTeam` (-1: the world). It has left the world.
   */
  unitDown: { unitId: number; def: string; team: number; squad: number; killerId: number; byId: number; killerTeam: number; source: string; x: number; y: number; angle: number };
}
