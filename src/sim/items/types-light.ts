/**
 * Item types of light and shadow (Arcana, batch 4), in a file of their own beside items/types.ts — which is long
 * enough — and re-exported there: an action that holds an area up, and a veil.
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

/**
 * A veil (sim/veil.ts; the sight rule's stealth modifier, sim/perception/sight.ts). While its wearer is down at least
 * `crouch` of a crouch, in the dark — an exposure of `exposure` or less (sim/dark-sight.ts: outdoors at night away
 * from lights, or in a darkness that swallows light), or under a roof with no light on it at all —, moving no faster
 * than `speed` m/s, and `quiet` s past its last shot, swing or throw, its veil gathers over `settle` s
 * (`Soldier.veil`, 0..1). A veiled body is made out only within `within` / veil m: at a whole veil, `within`. Anything
 * that breaks one of those ends it at once.
 */
export interface VeilDef {
  readonly within: number;
  readonly crouch: number;
  readonly exposure: number;
  readonly speed: number;
  readonly quiet: number;
  readonly settle: number;
}
