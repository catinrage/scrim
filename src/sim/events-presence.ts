/**
 * The events of players coming and going (docs/plan M8.8), part of the sim's event map (sim/events.ts: `SimEventMap`
 * extends this — that file is as long as a module may be).
 *
 * APPEND-ONLY, as the map is: add new event types or new optional fields, never rename or remove.
 */
export interface PresenceEvents {
  /**
   * The player of soldier `soldierId` — `name`, of side `team`, as it was then — is `what`: "away" (its link is down
   * and its seat is held: its body is its mode's to keep meanwhile, `GameModeDef.away`), "back" (it has its body
   * again), or "left" (for good: its body is a bot's from now on, or gone — `GameModeDef.gone`). Said once each
   * (sim/presence.ts): what the feed prints, and everyone's to know.
   */
  presence: { soldierId: number; name: string; team: number; what: "away" | "back" | "left" };
}
