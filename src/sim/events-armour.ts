/**
 * Body armour's events (sim/armour/), part of the sim's event map (sim/events.ts: `SimEventMap` extends this — that
 * file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface ArmourEvents {
  /**
   * Soldier `soldierId` put on (`on`) or took off a piece of body armour, `item`, at (x, y): given, picked up, taken
   * off by the drop-gear key, or let go of for another that took its place (the new one's `on` follows).
   */
  armour: { soldierId: number; item: string; on: boolean; x: number; y: number };
  /**
   * Soldier `soldierId`'s blast vest (`item`) at (x, y), `what`: "arming" — the Detonate key went down: it beeps, and
   * goes off `time` s later if the key is held all along —; "cancel" — let go first, taken off, or its wearer fell
   * (`why`: "released", "off", "died"; nothing goes off) —; "detonate" — it goes off now (its blast's `explode`
   * follows, then its wearer's death).
   */
  vest: { soldierId: number; item: string; what: string; why: string; time: number; x: number; y: number };
  /**
   * Soldier `soldierId`'s thorns (`item`, its piece) dealt `damage` of `damageType` back to `targetId`, who struck it
   * — at (x, y), where that one stands. Its `hit` comes first.
   */
  thorns: { soldierId: number; targetId: number; item: string; damage: number; damageType: string; x: number; y: number };
}
