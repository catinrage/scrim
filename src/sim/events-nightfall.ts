/**
 * Nightfall's events (sim/nightfall/, sim/teams/mode-nightfall.ts), part of the sim's event map (sim/events.ts:
 * `SimEventMap` extends this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface NightfallEvents {
  /**
   * The night moved on (its state, `state.mode.state`, holds the same: the HUD reads that, the audio stings). `what`:
   * - "turned": soldier `soldierId` is Hollow now — `note` how (sim/nightfall/types.ts TURN_HOW: "wake", one of the
   *   first; "risen", a survivor who fell; "joined", one who came into a night under way), `by` the Hollow whose blow
   *   felled it (-1: nobody's);
   * - "wake": the Hollow wake — `value` of the survivors turned (their "turned" came first);
   * - "dawn": dawn came with `value` survivors alive: the survivors win; "fallen": no survivor is left (`value` 0): the
   *   Hollow win. A `mode` "end" follows either;
   * - "night": night `value` begins (everyone a survivor again, at the spawns, as the hour is dusk).
   * Everyone's to know — who turned is announced to all — and nothing of where.
   */
  nightfall: { what: string; soldierId: number; by: number; value: number; note: string };
  /**
   * A body stands up Hollow at (x, y), facing `angle`: soldier `soldierId`, turned where it stood or risen where it
   * fell (`how`: TURN_HOW). Seen with the body or the place, heard round it: the client's rise — its dust, its stagger
   * up, its shriek.
   */
  rise: { soldierId: number; x: number; y: number; angle: number; how: string };
}
