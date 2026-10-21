/**
 * The build menu's rows (Buildings; pure): every building a kit can put up, as the menu shows it — its name, its
 * line, its icon, how many of it the player has standing against its cap (the rules may have lifted the caps), and
 * its price, for a mode that has an economy.
 */
import { ownedOf } from "../sim/build/place";
import { BUILDINGS } from "../sim/content";
import type { SimView } from "../sim/view";
import { BUILDING_LOOKS } from "../client/looks/buildings";
import { WORLD_ICON } from "../client/looks";
import { allowedBuilding } from "../sim/build/palette";

export interface BuildRow {
  /** Its index in BUILDINGS (`BuildOrder.def`), its id, and the steps of a full turn its plan goes through. */
  readonly def: number;
  readonly id: string;
  readonly turns: number;
  readonly name: string;
  readonly blurb: string;
  readonly icon: string;
  /** How many of it the player has standing, sites counted, and the most it may (0: no limit). */
  readonly standing: number;
  readonly cap: number;
  readonly price: number;
}

/** The rows for soldier `owner`, in the registry's order. */
export function buildRows(sim: Pick<SimView, "world" | "rules" | "state">, owner: number): BuildRow[] {
  return BUILDINGS.all.flatMap((d, def) => !allowedBuilding(sim,d.id)?[]:[{
    def,
    id: d.id,
    turns: d.turns,
    name: d.name,
    blurb: d.blurb,
    icon: BUILDING_LOOKS.find(d.id)?.icon ?? WORLD_ICON,
    standing: ownedOf(sim, owner, d.id),
    cap: sim.rules.buildCaps ? d.cap : 0,
    price: d.price,
  }]);
}

/** The player has as many of it as it may. */
export const atCap = (r: Pick<BuildRow, "standing" | "cap">): boolean => r.cap > 0 && r.standing >= r.cap;

/** A row's count as the menu prints it: "1 / 2" against a cap, the bare count without one. */
export const countText = (r: Pick<BuildRow, "standing" | "cap">): string => (r.cap > 0 ? `${r.standing} / ${r.cap}` : `${r.standing}`);
