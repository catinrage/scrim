/** Shared by the construction menu and authority: omitted plans cannot be placed with a forged command. */
import type { SimState } from "../state";
import { modeOf } from "../teams/mode-registry";
import { BUILDINGS } from "../content";
export function allowedBuilding(ctx:{readonly state:Pick<SimState,"mode">},id:string):boolean{
 const palette=modeOf(ctx).buildings;
 return palette===undefined||palette.includes(id);
}
/** What a builder's kit may put up in the mode in play: what it allows, and not what only an order puts up (`BuildingDef.orders`). */
export const kitBuilding = (ctx: { readonly state: Pick<SimState, "mode"> }, id: string): boolean => allowedBuilding(ctx, id) && BUILDINGS.get(id).orders !== true;
