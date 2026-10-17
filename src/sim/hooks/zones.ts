/**
 * Zones as trigger points (M10 SC2): **zoneEnter** and **zoneLeave** — a living soldier stepped onto a zone's ground,
 * or off it (or died, or left the match, on it). The zones are the map's regions (sim/map-regions.ts: a buy zone, a
 * site, a callout, a flag's base — "site:A", "buy-zone:0", "callout:Long"; by name where they have one, else by their
 * place among their kind's) and those scripts make ("script:<id>": `state.scripts.zones`). Told as the tick ends,
 * once everything has moved, in roster order, a soldier's leaving before its entering (sim/scripts/zones.ts). Triggers:
 * a hook acts through the sim's functions (teleports, damage, a status …); nothing is asked of it.
 *
 * Who stands where is kept in the state (`state.scripts.inside`) while any zone hook is registered, so a snapshot
 * goes on telling the same crossings.
 */
import type { Notify } from "./list";

/** A soldier crossing a zone's edge. */
export interface ZoneCrossing {
  readonly soldierId: number;
  /** The zone: "<region kind>:<name or index>", or "script:<id>". */
  readonly zone: string;
}

export type ZoneHook = Notify<ZoneCrossing>;
