/**
 * Each armour as it lies on the floor (dropped, or where the world puts one: client/renderers/pickup.ts draws it at
 * the soldiers' scale, on its lowest point, its soft contact shadow under it, as a dropped gun is): a well-made thing
 * set down as a soldier would leave it — the cloth ones folded or laid open (pickups-soft.ts), the hard ones stacked
 * with their helmets on top (pickups-hard.ts). Lying, a piece is nobody's: no side's colour, the ghillie's jute in its
 * own colours, its lamps dark. They take a weapon's cool rim at night, as everything dropped does.
 *
 * Never held (worn from its slot): a page of the atlas at most, not an item's 32 parts.
 */
import type { ModelDef } from "../model-types";
import { HARD_PICKUPS } from "./pickups-hard";
import { SOFT_PICKUPS } from "./pickups-soft";

export const PICKUP_MODELS: readonly ModelDef[] = [...SOFT_PICKUPS, ...HARD_PICKUPS];
