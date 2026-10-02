/**
 * Item types of light and shadow (Arcana, batch 4), in a file of their own beside items/types.ts — which is long
 * enough — and re-exported there: an action that holds an area up.
 */
import type { AreaId, TriggerDef } from "./types";

/**
 * An area held up while its button is held (appended, light and shadow — sim/items/sustain.ts: a column of sunlight
 * called down). Every tick its trigger lets through — a `hold` trigger at a round a tick: it spends a unit of the
 * magazine and heats the item, as a beam does — the wielder's own area of `area` is kept from fading; with none
 * standing, one starts at its aim point (no further off than the area's own `follow` reaches: sim/areas/follow.ts,
 * which is also how it goes after the aim from then on). Let go — or out of charge, overheated, dead — the area fades
 * out by itself over its definition's `fade`.
 */
export interface SustainAction {
  readonly kind: "sustain";
  readonly trigger: TriggerDef;
  readonly area: AreaId;
}
