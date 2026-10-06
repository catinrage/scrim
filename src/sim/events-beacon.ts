/**
 * Beacon's events (sim/beacon/), part of the sim's event map (sim/events.ts: `SimEventMap` extends this — that file is
 * as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface BeaconEvents {
  /**
   * The light moved on, or the ring changed hands (sim/beacon/: its state, `state.mode.state`, holds the same — the
   * HUD reads that, the audio stings, the banners say it). Everyone's news (objective information, like a planted
   * bomb). In match `match`, about beacon spot `spot` (an index into the map's spots; -1: none), the next spot `next`
   * (-1: not announced), team `team` (an index into `state.teams`; -1: none), a number `value` and a place (x, y) (m;
   * -1: none):
   * - "lit": the beacon lights on `spot` at (x, y); `value` the seconds it burns there;
   * - "warn": the next spot is announced — `next`, at (x, y); `value` the seconds until the light moves;
   * - "out": the beacon goes out on `spot` at (x, y); `value` the seconds until it lights on `next`;
   * - "taken": team `team` alone is in the ring now (`value`: how many of it);
   * - "contested": more than one team is in it (`value`: how many teams), and nobody scores;
   * - "empty": nobody is in it any more;
   * - "sudden": the clock ran out level: the next point wins (`value`: the most seconds it lasts; 0: no end).
   * The match's end and the next match are the `mode` event's ("end", "start").
   */
  beacon: { what: string; match: number; spot: number; next: number; team: number; value: number; x: number; y: number };
}
