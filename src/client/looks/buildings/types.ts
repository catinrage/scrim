/**
 * How a building is drawn (client/renderers/building.ts), by its definition's id (BUILDINGS, sim/content/buildings/).
 * A batch's looks file fills these (client/looks/buildings/); code never names a building.
 */
import type { IconId } from "../types";

export interface BuildingLook {
  /** The building it dresses (a BUILDINGS id). */
  readonly id: string;
  /** Its icon in the build menu, and in the kill feed for what it does to someone. */
  readonly icon: IconId;
}
